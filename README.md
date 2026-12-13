# OmniDock

**Email, R2 files, conversion delivery and visit analytics in one self-hosted Cloudflare Worker.**

[Website](https://omnidock.org) · [Public demo](https://brixyazilim.com/tools/omnidock#demo) · [Documentation](https://omnidock.org/docs/) · [Conversion setup](https://omnidock.org/docs/conversions/) · [Migration](docs/MIGRATION.md) · [Security](SECURITY.md)

OmniDock combines email operations, R2 file management and the conversion delivery engine previously developed as Dockzon. The application, public website and documentation live in this public repository and deploy through **one Worker**. There is one workspace, one sign-in and one build.

![OmniDock email workspace with mailbox navigation and a demo thread](website/public/assets/omnidock-mail.png)

## Features

| Module | Capabilities |
| --- | --- |
| Email | Email Routing and Sending, mailbox rules, folders, search, rich compose/replies, attachments and previews |
| External accounts | Gmail and custom IMAP/SMTP profiles, resumable sync jobs, credentials referenced through Worker secrets |
| Contacts & signatures | Contact imports, editing, rich mailbox signatures |
| R2 files | Multiple buckets, folders, uploads/downloads, previews, text indexes, Index Engine and optional Workers AI extraction |
| Conversions | Meta Conversions API, LinkedIn Conversions API and Google Ads web enhancement, leads, restatement and retraction |
| Delivery | Source-scoped hashed API keys, encrypted credentials/payloads, durable D1 outbox, Queues, deduplication, retries and failure inspection |
| Visit analytics | Domain filters, country, page depth, sanitized referrer, visible duration, returning visits and saved columns |
| Workspace | Owner/admin/viewer roles, audit records, system checks, notes and responsive workstation navigation |

![OmniDock conversion dashboard with source and delivery summaries](website/public/assets/omnidock-conversions.png)

## Quick start

Node.js 22.19 or newer is required. The default deployment serves only the website and fictional demo, with the `ASSETS` binding. It does not read private build variables or preserve old resource bindings.

```sh
npm ci
npm run deploy
```

For a private workspace, fork this repository and explicitly select `wrangler.selfhost.jsonc` in your own Cloudflare account. This template uses the separate Worker name `omnidock-selfhost`.

1. Create one D1 database and one R2 bucket.
2. Create four queues: `omnidock-deliveries`, `omnidock-deliveries-dlq`, `omnidock-ingress`, `omnidock-ingress-dlq`.
3. Set the private build variables `OMNIDOCK_D1_DATABASE_ID` and `OMNIDOCK_R2_BUCKET_NAME`. Optional: `OMNIDOCK_D1_DATABASE_NAME`, `OMNIDOCK_EXTRA_R2_BUCKETS`, `WORKER_SCRIPT_NAME`.
4. Add `ADMIN_PASSWORD` as a Worker secret and set `PRIMARY_DOMAIN` to your managed mail domain. Enable Cloudflare Email Routing and Email Sending as appropriate. For optional routing automation, set `CLOUDFLARE_MAIL_ZONES` to comma-separated `domain=zone_id` pairs and add a `CLOUDFLARE_API_TOKEN` restricted to those zones.
5. Generate a random 32-byte encryption key and add it as the `ENCRYPTION_KEY` Worker secret. It must be 64 hexadecimal characters. Store it securely; changing it makes existing conversion credentials and payloads unreadable.
6. Install, build, apply migrations and deploy using the commands below.
7. Open the workspace, complete setup and sign in. The owner uses the owner password; managed members use their email and password in the same sign-in form.
8. Add data sources and your own provider accounts in the Conversions, Meta, LinkedIn and Google Ads sections. Old installations' accounts are never bundled with the source.

```sh
npm ci
npm run deploy:selfhost
```

Public builds use `npm run build` and `npx wrangler deploy`. For private installations only, use build command `npm run build:selfhost` and deploy command `node tools/deploy-preserving-bindings.mjs --selfhost`. Private mode requires the explicit `--selfhost` flag; `OMNIDOCK_CONFIG_PATH` alone cannot select it. The private deploy script applies D1 migrations and preserves the explicitly selected installation's resource bindings. Public builds ignore `OMNIDOCK_CONFIG_PATH`, legacy D1/R2 environment variables and Worker-name overrides, and never query existing Worker resource bindings.

The default public runtime has only `ASSETS`. Private workspaces use `DB`, `MAIL_BUCKET`, `EMAIL`, `ASSETS` and `DELIVERY_QUEUE`. Additional R2 buckets and Workers AI are supported. The public template contains no account IDs, database IDs, private bucket names, private hostnames or production credentials.

## One Worker, including the website

The default public Worker exports only `fetch`. The explicitly selected private workspace exports `fetch`, `email`, `queue` and `scheduled` handlers. All frontend assets are built into `dist/client`; public website assets live under `/site/`.

- In a private installation, the workspace opens at `/app` (or `/` on a dedicated management hostname).
- Set `PUBLIC_SITE_HOST` to the hostname that should serve the marketing homepage at `/`. The same hostname serves the application at `/app` and its APIs under `/api/`.
- `/welcome` previews the website on a local or management origin.
- `/docs/`, `robots.txt`, the sitemap index and its English/image sitemaps are served by this Worker.
- A minute cron recovers conversion deliveries. Existing email sync/index maintenance retains its fifteen-minute cadence.
- Set `ENABLE_SERVICE_INTEGRATIONS=true` only when you intend to connect your own Worker to the private browser measurement or embedded administration entrypoints. See [migration and integration notes](docs/MIGRATION.md).

## Conversion API

Send from your backend to `POST /api/v1/events` on your workspace origin, with a source-specific bearer API key:

```json
{
  "consent": true,
  "data": [{
    "event_name": "Purchase",
    "event_id": "stable-order-123",
    "event_time": 1797100000,
    "action_source": "website",
    "event_source_url": "https://shop.example/thanks",
    "user_data": {
      "em": "customer@example.com",
      "client_user_agent": "Actual visitor user agent"
    },
    "custom_data": { "value": 29.9, "currency": "USD" }
  }]
}
```

Replace the timestamp with the actual event time. Use real visitor context and actual consent. Reuse the same event identity when retrying or pairing browser/server events. API keys belong on your server. HTTP 202 means durable local acceptance; verify provider acceptance and attribution separately. Campaign, ad and budget management are outside the conversion engine's scope.

## Development and verification

Use `npm run dev:public` for the public website/demo. For private development, use a private local configuration based on `wrangler.selfhost.jsonc` for real D1/R2 bindings. Never commit `.dev.vars`, production exports or generated deployment configurations.

```sh
npm run db:migrate:local
npm run dev:selfhost
# A second terminal can run the Vite client:
npm run dev
```

```sh
npm run check
npm test
npm run build
npx wrangler deploy --dry-run
```

Tests exercise actual local workerd/D1 with mocked advertising providers, including shared owner/team authentication, viewer restrictions, delivery retries, encrypted payloads, consent, duplicate receipts, visits, site routes and XML response headers. They do not send real advertising events or prove live attribution.

## Security and ownership

Keep tokens, mailbox credentials, encryption keys and deployment-specific identifiers outside Git. Sessions use HttpOnly/SameSite cookies; conversion writes also require CSRF validation. The workspace owner manages members; viewers cannot mutate email or conversion records. Tenant/provider credentials are not upstream defaults. Public examples use reserved example domains and local demonstration data.

MIT licensed. Your fork, data and Cloudflare infrastructure remain yours.

## Public demo

`npm run deploy` (or `npm run deploy:public`) deploys the website and fictional demo through the default `wrangler.jsonc`. This entrypoint declares only the `ASSETS` binding. When converting an existing private installation, detach its secrets, queue consumers and email routing rules as well. A code upload cannot remove every account-level route or inherited secret by itself. Private storage remains in the Cloudflare account after detaching its bindings.

`/demo` opens the real workspace without sign-in, using fictional mail, contacts, files and conversion data. All API calls are scoped to `/demo/api/`; this handler receives no D1, R2, email, queue or secret bindings. It rejects mutations, never creates a session, and does not send email or advertising events. Demo preferences use a separate browser-storage namespace. The demo lives in the same repository and Worker and has a permanent fictional-data/read-only banner.
