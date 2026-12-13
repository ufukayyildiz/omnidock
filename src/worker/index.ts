import { demoApi } from "../demo/worker";
export { WorkspaceAdmin } from "../conversions/worker/admin-entrypoint";
export { MetaAudience } from "../conversions/worker/audience-entrypoint";
import website from "../../website/src/worker";
import { conversionEnv, conversionRequest } from "../conversions/worker/workspace";
import { consume, maintenance } from "../conversions/worker/events";
import { consumeIngress } from "../conversions/worker/ingress";
import { BUCKET_INDEX_SCHEDULED_RUN_MS, handleApi, recordBucketIndexRunFailure, runBucketIndexJobs } from "./api";
import { receiveEmail } from "./email";
import { EXTERNAL_SYNC_SCHEDULED_RUN_MS, runExternalSyncJobs } from "./external-sync";
import { RuntimeEnv, json, withSecurityHeaders } from "./http";

const SCHEDULED_MAINTENANCE_MAX_MS = 18_000;
const SCHEDULED_MAINTENANCE_SAFETY_MS = 1_000;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const runtimeEnv = env as RuntimeEnv;
    const url = new URL(request.url);
    const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (!isLocal && url.protocol !== 'https:') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return json({ ok: false, error: { code: 'https_required', message: 'Connect over HTTPS.' } }, { status: 400 });
      }
      url.protocol = 'https:';
      url.port = '';
      return withSecurityHeaders(Response.redirect(url.toString(), 308));
    }
    if (url.pathname === '/demo' || url.pathname.startsWith('/demo/')) {
      if (url.pathname.startsWith('/demo/api/')) return withSecurityHeaders(demoApi(request));
      if (url.pathname !== '/demo' && url.pathname !== '/demo/') return withSecurityHeaders(new Response('Demo page not found.', { status: 404 }));
      if (!['GET', 'HEAD'].includes(request.method)) return withSecurityHeaders(new Response('Method not allowed.', { status: 405 }));
      const response = withSecurityHeaders(await runtimeEnv.ASSETS.fetch(new Request(new URL('/app', url), { method: request.method })));
      response.headers.set('X-Robots-Tag', 'noindex, nofollow');
      response.headers.set('Cache-Control', 'public, max-age=60');
      return response;
    }
    const websiteHost = runtimeEnv.PUBLIC_SITE_HOST?.trim();
    if (runtimeEnv.LEGACY_HOST_REDIRECTS && !url.pathname.startsWith('/api/')) {
      const redirects = JSON.parse(runtimeEnv.LEGACY_HOST_REDIRECTS) as Record<string, string>;
      const target = redirects[url.hostname];
      if (target) return withSecurityHeaders(Response.redirect(target, 308));
    }
    const publicRequest = (websiteHost && url.hostname === websiteHost && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/assets/') && url.pathname !== '/app' && url.pathname !== '/index.html' && url.pathname !== '/omnidock-mark.svg' && !url.pathname.startsWith('/fonts/')) || url.pathname === '/api/project' || url.pathname === '/welcome' || url.pathname.startsWith('/site/') || url.pathname === '/docs' || url.pathname.startsWith('/docs/') || /^\/(?:sitemap(?:-[a-z-]+)?\.xml|robots\.txt)$/.test(url.pathname);
    if (publicRequest) return website.fetch(request, env);
    const managementHost = runtimeEnv.MANAGEMENT_HOST?.trim();
    if (managementHost && !isLocal && url.hostname !== managementHost) {
      url.hostname = managementHost;
      url.protocol = "https:";
      return withSecurityHeaders(Response.redirect(url.toString(), 308));
    }

    if (url.pathname.startsWith('/api/conversions/') || url.pathname === '/api/v1/events' || url.pathname.startsWith('/api/v1/events/'))
      return conversionRequest(request, runtimeEnv);

    if (url.pathname.startsWith("/api/")) {
      return withSecurityHeaders(await handleApi(request, runtimeEnv, ctx));
    }

    const response = withSecurityHeaders(await runtimeEnv.ASSETS.fetch(request));
    if (response.headers.get("Content-Type")?.startsWith("text/html")) {
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    return response;
  },

  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    const runtimeEnv = env as RuntimeEnv;
    try {
      await receiveEmail(message, runtimeEnv);
    } catch (error) {
      console.error("Failed to receive email", error);
      message.setReject("OmniDock could not accept this message");
    }
  },

  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    const runtimeEnv = conversionEnv(env as RuntimeEnv);
    if (batch.queue === 'omnidock-deliveries') {
      await consume(batch as MessageBatch<{ eventId: string }>, runtimeEnv);
    }
    if (batch.queue === 'omnidock-ingress' && runtimeEnv.ENABLE_SERVICE_INTEGRATIONS === 'true') {
      await consumeIngress(batch, runtimeEnv);
    }
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const runtimeEnv = env as RuntimeEnv;
    if (runtimeEnv.DELIVERY_QUEUE && runtimeEnv.ENCRYPTION_KEY) ctx.waitUntil(maintenance(conversionEnv(runtimeEnv)));
    // Existing mail/index cadence remains fifteen minutes; conversion recovery runs every minute.
    if (new Date(_controller.scheduledTime).getUTCMinutes() % 15 !== 0) return;
    ctx.waitUntil(
      runScheduledMaintenance(runtimeEnv).catch((error) => {
        console.error("Failed to run scheduled maintenance", error);
      })
    );
  }
} satisfies ExportedHandler<Env>;

async function runScheduledMaintenance(env: RuntimeEnv): Promise<void> {
  const startedAt = Date.now();
  const remainingBudget = (): number =>
    Math.max(0, SCHEDULED_MAINTENANCE_MAX_MS - (Date.now() - startedAt) - SCHEDULED_MAINTENANCE_SAFETY_MS);

  const syncBudget = Math.min(EXTERNAL_SYNC_SCHEDULED_RUN_MS, remainingBudget());
  if (syncBudget < 5_000) return;

  console.log(JSON.stringify({ event: "scheduled_maintenance.start", syncBudget }));
  const syncResult = await runExternalSyncJobs(env, { maxDurationMs: syncBudget, scheduled: true });
  console.log(
    JSON.stringify({
      event: "scheduled_maintenance.external_sync",
      started: syncResult.started,
      completed: syncResult.completed,
      failed: syncResult.failed,
      imported: syncResult.imported,
      checked: syncResult.checked,
      hasMore: syncResult.hasMore
    })
  );
  if (syncResult.started > 0 || syncResult.hasMore) return;

  const bucketBudget = Math.min(BUCKET_INDEX_SCHEDULED_RUN_MS, remainingBudget());
  if (bucketBudget < 1_000) return;

  try {
    const result = await runBucketIndexJobs(env, { maxDurationMs: bucketBudget, scheduled: true });
    console.log(JSON.stringify({ event: "scheduled_maintenance.bucket_index", status: result.job?.status ?? "none" }));
  } catch (error) {
    await recordBucketIndexRunFailure(env, error);
  }
}

export function notFound(): Response {
  return json({ ok: false, error: { code: "not_found", message: "Not found" } }, { status: 404 });
}
