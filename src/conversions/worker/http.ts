import { z } from 'zod';
import type { AppEnv } from './types';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = 'REQUEST_ERROR',
  ) {
    super(message);
  }
}
export const now = () => Math.floor(Date.now() / 1000);
export const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  Response.json(data, { status, headers });

export async function readJson(request: Request | Response, maxBytes = 256_000): Promise<unknown> {
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    throw new HttpError(415, 'Content-Type application/json olmalı.');
  if (Number(request.headers.get('content-length')) > maxBytes) throw new HttpError(413, 'İstek çok büyük.');
  if (!request.body) throw new HttpError(400, 'JSON gövdesi gereklidir.');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0,
    value = '';
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, 'İstek çok büyük.');
    }
    value += decoder.decode(chunk.value, { stream: true });
  }
  value += decoder.decode();
  try {
    return JSON.parse(value);
  } catch {
    throw new HttpError(400, 'Geçersiz JSON.');
  }
}
export async function parseBody<T extends z.ZodTypeAny>(request: Request, schema: T): Promise<z.infer<T>> {
  return schema.parse(await readJson(request));
}
export function checkOrigin(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin)
    throw new HttpError(403, 'Bu kaynaktan işlem yapılamaz.');
  if (request.headers.get('sec-fetch-site') === 'cross-site')
    throw new HttpError(403, 'Bu kaynaktan işlem yapılamaz.');
}
export async function rateLimit(env: AppEnv, key: string, limit: number, seconds: number) {
  const time = now();
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits(key, count, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN expires_at <= ? THEN 1 ELSE count + 1 END,
    expires_at = CASE WHEN expires_at <= ? THEN ? ELSE expires_at END RETURNING count`,
  )
    .bind(key, time + seconds, time, time, time + seconds)
    .first<{ count: number }>();
  if (!row || row.count > limit)
    throw new HttpError(429, 'İstek sınırına ulaşıldı. Lütfen daha sonra tekrar deneyin.', 'RATE_LIMITED');
}
export async function audit(env: AppEnv, actor: string, action: string, target: string | null = null) {
  await env.DB.prepare('INSERT INTO conversion_audit_log(id, actor, action, target_id) VALUES (?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, action, target)
    .run();
}
export function secureResponse(response: Response, request: Request) {
  const result = new Response(response.body, response);
  result.headers.set('X-Content-Type-Options', 'nosniff');
  result.headers.set('X-Frame-Options', 'DENY');
  result.headers.set('Referrer-Policy', 'no-referrer');
  result.headers.set('X-Robots-Tag', 'noindex, nofollow');
  result.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  result.headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  );
  if (new URL(request.url).protocol === 'https:')
    result.headers.set('Strict-Transport-Security', 'max-age=31536000');
  if (new URL(request.url).pathname.startsWith('/api/')) result.headers.set('Cache-Control', 'no-store');
  return result;
}
