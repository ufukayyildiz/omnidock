// Test-only compatibility adapter exercises the conversion engine inside the real OmniDock Worker.
import worker from '../../src/worker/index';
import { deliver, maintenance } from '../../src/conversions/worker/events';
import { authRoute } from '../../src/conversions/worker/auth';
import { audienceRequest } from '../../src/conversions/worker/audience';
import { HttpError } from '../../src/conversions/worker/http';
import { ZodError } from 'zod';
import { conversionEnv } from '../../src/conversions/worker/workspace';
export default {
  ...worker,
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    const runtime = conversionEnv(env as Parameters<typeof conversionEnv>[0]);
    if (url.pathname === '/__test/deliver') { await deliver(runtime, url.searchParams.get('id')!); return Response.json({ ok: true }); }
    if (url.pathname === '/__test/maintenance') { await maintenance(runtime); return Response.json({ ok: true }); }
    if (url.pathname.startsWith('/api/meta/')) return audienceRequest(request, runtime);
    if (url.pathname.startsWith('/api/auth/')) {
      try { return await authRoute(request, { ...runtime, INITIAL_SETUP_ENABLED: 'true' }, url.pathname); }
      catch (error) { return Response.json({ error: error instanceof Error ? error.message : 'Error' }, { status: error instanceof HttpError ? error.status : error instanceof ZodError ? 422 : 500 }); }
    }
    if (url.pathname.startsWith('/api/admin/')) url.pathname = url.pathname.replace('/api/admin/', '/api/conversions/admin/');
    if (request.headers.get('x-test-queue-unavailable')) {
      env = { ...env, DELIVERY_QUEUE: new Proxy(env.DELIVERY_QUEUE, { get(target, prop) {
        if (prop === 'sendBatch') return async () => { throw new Error('Simulated queue outage'); };
        return Reflect.get(target, prop);
      } }) };
    }
    return worker.fetch(new Request(url, request), env, ctx);
  },
};
