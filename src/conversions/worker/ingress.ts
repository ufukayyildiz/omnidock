import { z } from 'zod';
import { batchSchema } from '../shared/contracts';
import { visitSchema } from '../shared/visit';
import { eventPageUrl } from '../shared/event-page';
import { visitStatement } from './visits';
import { ingest } from './events';
import { HttpError } from './http';
import type { AppEnv } from './types';

const metaIngressSchema = z.object({
  version: z.literal(1),
  origin: z.string().url().refine(value => new URL(value).origin === value && value.startsWith('https://')),
  pixel_id: z.string().regex(/^\d{5,30}$/),
  ...batchSchema.shape,
  provider: z.literal('meta').optional(),
}).strict();
const linkedinIngressSchema = z.object({
  ...batchSchema.shape,
  version: z.literal(2),
  provider: z.literal('linkedin'),
  account_id: z.string().regex(/^\d{1,30}$/),
  origin: z.string().url().refine(value => new URL(value).origin === value && value.startsWith('https://')),
}).strict();
const googleIngressSchema = z.object({ ...batchSchema.shape, version: z.literal(3), provider: z.literal('google'), account_id: z.string().regex(/^\d{10}$/),
  origin: z.string().url().refine(value => new URL(value).origin === value && value.startsWith('https://')), validate_only: z.literal(false).optional() }).strict();
const visitIngressSchema = z.object({ version: z.literal(4), consent: z.literal(true),
  origin: z.string().url(), pixel_id: z.string().regex(/^\d{5,30}$/),
  page_url: z.string().refine(value => eventPageUrl(value) !== null), visit: visitSchema,
}).strict().refine(body => new URL(body.page_url).origin === body.origin);
const ingressSchema = z.union([visitIngressSchema, z.discriminatedUnion('version', [metaIngressSchema, linkedinIngressSchema, googleIngressSchema])]);

// Only account-authorized Workers can publish to this queue. No public HTTP
// endpoint accepts its envelope, and no browser receives a credential.
export async function consumeIngress(batch: MessageBatch<unknown>, env: AppEnv) {
  for (const message of batch.messages) {
    try {
      const body = ingressSchema.parse(message.body);
      if (!body.consent) { message.ack(); continue; }
      const provider = body.version === 1 || body.version === 4 ? 'meta' : body.version === 2 ? 'linkedin' : 'google';
      const sources = await env.DB.prepare(`SELECT s.id, c.dataset_id FROM sources s
        JOIN connections c ON c.source_id = s.id AND c.provider = ?
        WHERE s.website_url = ? AND s.active = 1 AND c.active = 1`).bind(provider, body.origin)
        .all<{ id: string; dataset_id: string }>();
      if (sources.results.length !== 1) throw new HttpError(409, 'Kaynak bağlantısı eksik veya belirsiz.', 'INGRESS_SOURCE_UNAVAILABLE');
      const source = sources.results[0];
      if (source.dataset_id !== (body.version === 1 || body.version === 4 ? body.pixel_id : body.account_id))
        throw new HttpError(409, 'Platform hesabı eşleşmiyor.', body.version === 1 ? 'INGRESS_PIXEL_MISMATCH' : 'INGRESS_ACCOUNT_MISMATCH');
      if (body.version === 4) {
        await visitStatement(env, source.id, body.page_url, body.visit).run();
        message.ack(); continue;
      }
      await ingest(new Request('https://omnidock.internal/api/v1/events', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ consent: body.consent, provider, data: body.data }),
      }), env, source.id);
      message.ack();
    } catch (error) {
      // Retry/DLQ keeps transport failures visible; never log the event payload.
      console.error(JSON.stringify({ code: error instanceof HttpError ? error.code : 'INGRESS_REJECTED', messageId: message.id }));
      message.retry({ delaySeconds: 60 });
    }
  }
}
