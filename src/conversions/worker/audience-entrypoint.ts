import { WorkerEntrypoint } from 'cloudflare:workers';
import { audienceRequest } from './audience';
import { json } from './http';
import { conversionEnv } from './workspace';
import type { RuntimeEnv } from '../../worker/http';
// Available only to service bindings; the public HTTP router does not expose this collector.
export class MetaAudience extends WorkerEntrypoint<RuntimeEnv> {
  fetch(request: Request) {
    if (this.env.ENABLE_SERVICE_INTEGRATIONS !== 'true') return json({ error: 'Not found.' }, 404);
    return audienceRequest(request, conversionEnv(this.env));
  }
}
