import { WorkerEntrypoint } from 'cloudflare:workers';
import { audienceRequest } from './audience';
import { conversionEnv } from './workspace';
import type { RuntimeEnv } from '../../worker/http';
// Available only to service bindings; the public HTTP router does not expose this collector.
export class MetaAudience extends WorkerEntrypoint<RuntimeEnv> {
  fetch(request: Request) { return audienceRequest(request, conversionEnv(this.env)); }
}
