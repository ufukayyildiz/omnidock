const securityHeaders: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; base-uri 'none'; object-src 'none'; img-src 'self' data:; script-src 'self'; style-src 'self'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=()",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY"
};

const apiHeaders = {
  ...securityHeaders,
  "Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8"
};

const SITE_ORIGIN = "https://omnidock.org";
const DOCS_LASTMOD = "2026-12-13";

type DocPage = {
  slug: string;
  navLabel: string;
  title: string;
  description: string;
  content: string;
};

const docsPages: DocPage[] = [
  {
    slug: "conversions",
    navLabel: "Conversions",
    title: "Conversion Delivery and Visit Analytics",
    description: "Operate Meta, LinkedIn and Google Ads conversion delivery in the same OmniDock Worker as email and R2 files.",
    content: `<h2>One application</h2><p>Conversions, sources, provider keys, API keys, users, visit analytics and delivery logs are native sections of the OmniDock workspace. There is one repository, one build and one Worker.</p>
      <h2>Configure delivery</h2><p>Apply the D1 migrations, create the delivery and ingress queues, and set a 64-character hexadecimal ENCRYPTION_KEY as a Worker secret. This key protects provider credentials and pending event payloads. Preserve it during migration.</p>
      <h2>Connect your own accounts</h2><p>Add your website as a data source. Configure Meta pixels, LinkedIn conversion rules or Google Ads conversion actions. Create a source-specific API key and send consented backend events to /api/v1/events on your workspace origin.</p>
      <h2>Verify delivery</h2><p>Inspect acceptance, duplicates, retry state and failed deliveries in Event records. Verify destination acceptance in each provider separately. Local acceptance does not establish ad attribution. Visit fields include country, page depth, sanitized referrer, visible duration and returning-visit status.</p>
      <h2>Existing installations</h2><p>Use docs/MIGRATION.md in the repository to export, map and import existing conversion data. Never put production database exports, credentials or account-specific configuration into a public fork.</p>`
  },
  {
    slug: "",
    navLabel: "Introduction",
    title: "OmniDock Documentation",
    description:
      "Learn to install and run OmniDock, a self-hosted Cloudflare Worker for email, R2 files, conversion delivery and visit analytics.",
    content: `
      <h2>What OmniDock is</h2>
      <p>OmniDock is an open-source, self-hosted workspace for email operations, R2 files, conversion delivery and visit analytics. It combines Cloudflare Email Routing, Email Sending, D1, R2 and Queues in one Worker.</p>
      <p>It is designed for private support inboxes, project domains, multi-domain routing, attachment storage, bucket browsing, and audit-friendly workflows. Your fork, Worker, D1 database, R2 buckets, secrets, and domains stay inside your own Cloudflare and GitHub accounts.</p>
      <h2>What OmniDock is not</h2>
      <ul>
        <li>It is not a hosted mailbox provider or a Gmail replacement.</li>
        <li>It is not an IMAP, POP3, calendar, spam filtering, or enterprise mailbox suite.</li>
        <li>It is not a one-click SaaS inbox where upstream owns your deploy settings.</li>
        <li>It does not run automatic AI OCR by default; it uses an OCR-ready saved text index model.</li>
      </ul>
      <h2>Core surfaces</h2>
      <div class="docs-feature-list">
        <div><strong>Mail</strong><span>Inbox, sent, archive, search, compose, reply, attachments, and mailbox scoping.</span></div>
        <div><strong>Rules</strong><span>Cloudflare zones, Email Routing, Email Sending, mailbox rules, and catch-all status.</span></div>
        <div><strong>R2 Buckets</strong><span>Browse prefixes, preview supported files, upload, download, delete, search paths, and save text indexes.</span></div>
        <div><strong>Conversions</strong><span>Configure Meta, LinkedIn and Google Ads delivery, inspect events and track visit activity.</span></div>
        <div><strong>Operations</strong><span>Contacts, rich signatures, external profiles, sync jobs, logs, and setup checks.</span></div>
      </div>
    `
  },
  {
    slug: "concepts",
    navLabel: "Concepts",
    title: "OmniDock Concepts",
    description:
      "Understand the OmniDock architecture: Worker email handlers, D1 metadata, R2 raw mail and attachments, Email Sending, external IMAP/SMTP profiles, and logs.",
    content: `
      <h2>Cloudflare primitives</h2>
      <p>OmniDock is intentionally Cloudflare-native. Workers handle HTTP APIs and inbound email. D1 stores operational metadata. R2 stores raw MIME, attachments, manual files, and preview/search assets. Worker secrets hold admin and provider credentials. Cron triggers continue long-running external sync jobs.</p>
      <table>
        <thead><tr><th>Layer</th><th>Used for</th></tr></thead>
        <tbody>
          <tr><td><code>Worker</code></td><td>HTTP API routes, dashboard assets, inbound <code>email()</code> handler, scheduled jobs.</td></tr>
          <tr><td><code>D1</code></td><td>Messages, threads, contacts, signatures, sync jobs, logs, sessions, setup state.</td></tr>
          <tr><td><code>R2</code></td><td>Raw messages, attachments, manual files, previews, and bucket-managed objects.</td></tr>
          <tr><td><code>Email Routing</code></td><td>Inbound domain mail delivered to the Worker.</td></tr>
          <tr><td><code>Email Sending</code></td><td>Outbound mail from verified Cloudflare-managed addresses.</td></tr>
        </tbody>
      </table>
      <h2>Inbound flow</h2>
      <ol>
        <li>Cloudflare Email Routing sends a message to the Worker <code>email()</code> handler.</li>
        <li>The Worker parses the raw MIME body.</li>
        <li>Thread and message metadata are written to D1.</li>
        <li>Raw MIME and attachments are written to R2.</li>
        <li>The dashboard reads D1/R2 state and shows the new thread.</li>
      </ol>
      <h2>External accounts</h2>
      <p>Gmail, Outlook, Yahoo, iCloud, or custom IMAP/SMTP accounts are represented as metadata plus a secret reference. OmniDock does not ask for the credential value in the UI and does not write it to D1. The actual password, app password, or OAuth material belongs in Worker secrets.</p>
    `
  },
  {
    slug: "install",
    navLabel: "Install",
    title: "Install OmniDock With a Fork-First Cloudflare Deploy",
    description:
      "Step-by-step OmniDock installation: fork the repository, create Cloudflare D1 and R2 resources, connect Worker Git deploy, add variables and secrets, then finish setup in the app.",
    content: `
      <h2>Why fork first</h2>
      <p>OmniDock uses a fork-first setup because deploy settings, bindings, database IDs, bucket names, API tokens, admin passwords, and domain values belong to the operator. Keeping your own fork gives you control over Cloudflare Git deploy settings and future updates.</p>
      <div class="docs-callout"><strong>Important:</strong> Do not place real D1 IDs, R2 bucket names, API tokens, admin passwords, Gmail app passwords, or private domains in the public upstream repository.</div>
      <h2>Public website and fictional demo</h2>
      <p>The default <code>wrangler.jsonc</code> uses only <code>ASSETS</code>. It has no D1, R2, email, queue, AI or service binding. The demo uses bundled fictional records. Do not add private resource variables or credentials for a public demo.</p>
      <pre><code>Build command:
npm run build

Deploy command:
npx wrangler deploy</code></pre>
      <h2>Private workspace install flow</h2>
      <ol>
        <li>Fork <a href="https://github.com/ufukayyildiz/omnidock" rel="noreferrer">ufukayyildiz/omnidock</a> into your GitHub account.</li>
        <li>Create one Cloudflare D1 database for metadata.</li>
        <li>Create one primary R2 bucket for raw mail, attachments, and manual files.</li>
        <li>Enable Email Routing on the domain you want OmniDock to manage.</li>
        <li>Enable Email Sending for verified sender domains or addresses.</li>
        <li>Create a Worker from Git and select your fork. Private mode must explicitly use <code>wrangler.selfhost.jsonc</code>.</li>
        <li>Set build variables that preserve D1 and R2 bindings on deploy.</li>
        <li>Set runtime variables and secrets for admin auth, primary domain, API access, and external accounts.</li>
        <li>Deploy, open the Worker URL, and complete the setup/check screen.</li>
      </ol>
      <h2>Private workspace Git deploy commands</h2>
      <p>Use these commands only for an installation that should connect to your own private resources:</p>
      <pre><code>Build command:
npm run build:selfhost

Deploy command:
node tools/deploy-preserving-bindings.mjs --selfhost</code></pre>
      <p>The explicit <code>--selfhost</code> flag enables private resource configuration. <code>OMNIDOCK_CONFIG_PATH</code> alone cannot enable private mode. Public builds ignore legacy D1/R2 variables and never discover existing resource bindings.</p>
    `
  },
  {
    slug: "cloudflare",
    navLabel: "Cloudflare Setup",
    title: "Prepare Cloudflare for OmniDock",
    description:
      "Create the Cloudflare resources OmniDock needs: Workers, D1, R2, Email Routing, Email Sending, Worker secrets, runtime variables, and setup checks.",
    content: `
      <p>The public website and demo require only <code>ASSETS</code>. The resources below are exclusively for an explicitly selected private installation.</p>
      <h2>Private workspace resources</h2>
      <ul>
        <li>A Cloudflare Worker connected to your fork.</li>
        <li>One D1 database bound as <code>DB</code>.</li>
        <li>One primary R2 bucket bound as <code>MAIL_BUCKET</code>.</li>
        <li>Email Sending binding named <code>EMAIL</code>.</li>
        <li>Workers Assets binding named <code>ASSETS</code>.</li>
        <li>Email Routing configured to send selected addresses or catch-all traffic to the Worker.</li>
      </ul>
      <h2>First setup check</h2>
      <p>On first open, OmniDock should show a setup/check surface instead of dropping the operator directly into login. The app checks for <code>DB</code>, <code>MAIL_BUCKET</code>, <code>EMAIL</code>, <code>ADMIN_PASSWORD</code>, <code>PRIMARY_DOMAIN</code>, and <code>CLOUDFLARE_API_TOKEN</code>.</p>
      <p>Missing items should be shown with copyable variable names and clear labels for binding, plaintext variable, or secret. That keeps the setup process repairable without exposing actual secret values in the browser.</p>
      <h2>Cloudflare API token</h2>
      <p>The API token is used for Cloudflare sync, domain checks, routing checks, and rule automation. Store it as a Worker secret and give it the least privilege needed for the zones and email operations you manage.</p>
    `
  },
  {
    slug: "build-variables",
    navLabel: "Build Variables",
    title: "OmniDock Build Variables",
    description:
      "Configure OmniDock build-time variables for Cloudflare Git deploys, D1 binding preservation, R2 bucket binding preservation, extra R2 buckets, and Worker script naming.",
    content: `
      <h2>Private workspace build variables</h2>
      <p>These variables are read only with explicit private commands: <code>npm run build:selfhost</code> and <code>node tools/deploy-preserving-bindings.mjs --selfhost</code>. The default public build ignores them, including <code>OMNIDOCK_CONFIG_PATH</code>. Build variables are not runtime secrets.</p>
      <table>
        <thead><tr><th>Name</th><th>Purpose</th></tr></thead>
        <tbody>
          <tr><td><code>OMNIDOCK_D1_DATABASE_ID</code></td><td>D1 database ID for the <code>DB</code> binding. Required to prevent D1 binding loss during updates.</td></tr>
          <tr><td><code>OMNIDOCK_R2_BUCKET_NAME</code></td><td>Primary R2 bucket name for the <code>MAIL_BUCKET</code> binding. Required for mail, attachments, and files.</td></tr>
        </tbody>
      </table>
      <h2>Optional build variables</h2>
      <table>
        <thead><tr><th>Name</th><th>Purpose</th></tr></thead>
        <tbody>
          <tr><td><code>OMNIDOCK_D1_DATABASE_NAME</code></td><td>Display/config convenience. The database ID is still the source of truth.</td></tr>
          <tr><td><code>OMNIDOCK_EXTRA_R2_BUCKETS</code></td><td>Comma-separated extra buckets. Example: <code>client-files,media-files</code> or <code>R2_CLIENT_FILES:client-files</code>.</td></tr>
          <tr><td><code>WORKER_SCRIPT_NAME</code></td><td>Worker script name when it differs from the default deploy name.</td></tr>
          <tr><td><code>CLOUDFLARE_ACCOUNT_ID</code></td><td>Useful when the API token can access multiple Cloudflare accounts.</td></tr>
        </tbody>
      </table>
      <h2>Extra R2 buckets</h2>
      <p>Extra buckets should appear in the UI with readable bucket display names. Binding names such as <code>R2_CLIENT_FILES</code> are useful internally, but users should mostly see the bucket names they recognize from Cloudflare.</p>
    `
  },
  {
    slug: "runtime-secrets",
    navLabel: "Runtime Secrets",
    title: "OmniDock Runtime Variables and Secrets",
    description:
      "Set OmniDock runtime variables and Worker secrets for admin password, Cloudflare API token, primary domain, management host, password reset sender, and external email credentials.",
    content: `
      <h2>Secrets</h2>
      <p>Secrets are sensitive values that must not be committed, stored in D1 as plaintext, or written to browser storage.</p>
      <table>
        <thead><tr><th>Secret</th><th>Use</th></tr></thead>
        <tbody>
          <tr><td><code>ADMIN_PASSWORD</code></td><td>Initial admin password. The app should store a salted PBKDF2 hash in D1.</td></tr>
          <tr><td><code>CLOUDFLARE_API_TOKEN</code></td><td>Cloudflare sync, routing checks, and rule automation. Use least privilege.</td></tr>
          <tr><td>External account secrets</td><td>Gmail app passwords or OAuth/provider credentials referenced by external account metadata.</td></tr>
        </tbody>
      </table>
      <h2>Plaintext runtime variables</h2>
      <table>
        <thead><tr><th>Variable</th><th>Use</th></tr></thead>
        <tbody>
          <tr><td><code>PRIMARY_DOMAIN</code></td><td>First managed email domain. This is not a secret.</td></tr>
          <tr><td><code>MANAGEMENT_HOST</code></td><td>Custom dashboard host such as <code>mail.example.com</code> or <code>dock.example.com</code>.</td></tr>
          <tr><td><code>PASSWORD_RESET_FROM</code></td><td>Verified sender address for reset emails, if password reset is enabled.</td></tr>
          <tr><td><code>WORKER_SCRIPT_NAME</code></td><td>Needed by rule automation when the script name differs from defaults.</td></tr>
        </tbody>
      </table>
      <h2>External account credentials</h2>
      <p>The UI should collect provider metadata and secret reference names, not raw passwords. D1 stores the email account metadata, provider settings, sync state, last error, and secret reference. The actual credential value stays in Worker secrets.</p>
    `
  },
  {
    slug: "mailboxes-rules",
    navLabel: "Mailboxes and Rules",
    title: "Mailboxes, Domains, and Routing Rules",
    description:
      "Configure OmniDock mailbox addresses, Cloudflare Email Routing rules, catch-all routing, Email Sending status, default domains, and support inbox workflows.",
    content: `
      <h2>Mailbox model</h2>
      <p>OmniDock works with Cloudflare-managed internal mailbox addresses and external IMAP/SMTP profiles. The mailbox selector can show one mailbox or all mailboxes. Compose should list every address that can send in the <code>From</code> field.</p>
      <h2>Mailbox rule versus catch-all</h2>
      <table>
        <thead><tr><th>Mode</th><th>Best for</th><th>Notes</th></tr></thead>
        <tbody>
          <tr><td>Mailbox rule</td><td>Controlled support addresses such as <code>support@example.com</code>.</td><td>Good default. Only selected addresses route to OmniDock.</td></tr>
          <tr><td>Catch-all</td><td>Domains where unmatched aliases should land in one operations inbox.</td><td>Powerful but broader. Review spam and routing expectations before enabling.</td></tr>
        </tbody>
      </table>
      <h2>Rules screen status copy</h2>
      <p>Status labels should be direct and operational: "Can send from @example.com", "Cannot send yet", "Can receive all routed mail", "Can receive support@example.com only", "Catch-all enabled", "Routing inactive", "Inbound storage ready", or "D1/R2 binding missing".</p>
      <h2>Support inbox workflow</h2>
      <ol>
        <li>Select a Cloudflare domain with Email Routing enabled.</li>
        <li>Verify Email Sending for the sender domain or address.</li>
        <li>Create a mailbox such as <code>support</code>.</li>
        <li>Enable a mailbox routing rule or catch-all.</li>
        <li>Send a test inbound email and confirm it appears in Inbox.</li>
        <li>Reply from OmniDock and check Logs if delivery fails.</li>
      </ol>
    `
  },
  {
    slug: "external-accounts",
    navLabel: "External Accounts",
    title: "External IMAP/SMTP and Gmail Setup",
    description:
      "Add Gmail, Outlook, Yahoo, iCloud, or custom IMAP/SMTP accounts to OmniDock with metadata in D1 and credentials stored only as Cloudflare Worker secrets.",
    content: `
      <h2>Provider profiles</h2>
      <p>External accounts let OmniDock document and sync Gmail, Outlook, Yahoo, iCloud, or custom IMAP/SMTP mailboxes. Each profile stores provider, email, display name, inbound/outbound state, host, port, security mode, notes, secret reference, last checked time, last error, and sync status.</p>
      <p>The workspace owner manages these profiles. Use the lowercase mailbox address or a dedicated <code>OMNIDOCK_MAIL_</code> Worker secret. If a legacy profile has another secret name, move the credential into a dedicated mailbox secret and update that profile.</p>
      <h2>Gmail settings</h2>
      <p>Do not use a normal Google password. Gmail requires App Password or a supported OAuth secret approach. Two-Step Verification must be enabled before creating an App Password.</p>
      <table>
        <thead><tr><th>Setting</th><th>Value</th></tr></thead>
        <tbody>
          <tr><td>IMAP host</td><td><code>imap.gmail.com</code></td></tr>
          <tr><td>IMAP port</td><td><code>993</code></td></tr>
          <tr><td>IMAP security</td><td><code>SSL</code></td></tr>
          <tr><td>SMTP host</td><td><code>smtp.gmail.com</code></td></tr>
          <tr><td>SMTP port</td><td><code>587</code></td></tr>
          <tr><td>SMTP security</td><td><code>STARTTLS</code></td></tr>
        </tbody>
      </table>
      <h2>Sync model</h2>
      <p>When a user starts sync, OmniDock creates a D1-backed job and begins a short immediate run. Cron triggers continue queued jobs. Cursor state stays in D1, so browser refresh or closing the tab should not cancel the sync. The status bar should show checked, imported, skipped, and error state, while Logs keep the diagnostic trail.</p>
    `
  },
  {
    slug: "r2-buckets",
    navLabel: "R2 Buckets",
    title: "R2 Bucket Manager, File Preview, and OCR-Ready Search",
    description:
      "Use OmniDock as a Cloudflare R2 bucket manager for raw email, attachments, manual files, previews, uploads, downloads, deletes, path search, text search, and OCR-ready saved indexes.",
    content: `
      <h2>Primary bucket</h2>
      <p>The primary bucket is bound as <code>MAIL_BUCKET</code>. It stores raw email, attachments, and manual files. The Buckets UI should expose prefix browsing, breadcrumbs, object list, preview panel, upload progress, download, delete, and search.</p>
      <h2>Preview support</h2>
      <ul>
        <li>Image preview for common image attachments and uploads.</li>
        <li>PDF preview for readable PDF documents.</li>
        <li>Text preview for text files and searchable document content.</li>
        <li>Path search for object keys and filenames.</li>
        <li>Text search for text files, searchable PDFs, and saved text indexes.</li>
      </ul>
      <h2>OCR-ready, not surprise AI OCR</h2>
      <p>OmniDock does not run automatic AI OCR by default. That avoids surprise billing and keeps the operator in control. For scanned PDFs or images, the user can add text through an <code>Index text</code> flow. OmniDock stores that text index in D1 and uses it in later search results.</p>
      <h2>Extra buckets</h2>
      <p>Add extra buckets with <code>OMNIDOCK_EXTRA_R2_BUCKETS</code>. Simple format uses bucket names like <code>client-files,media-files</code>. Advanced format can map binding names to buckets, for example <code>R2_CLIENT_FILES:client-files</code>.</p>
    `
  },
  {
    slug: "security",
    navLabel: "Security",
    title: "OmniDock Security Model",
    description:
      "Review OmniDock security expectations for Worker secrets, admin password hashing, D1 sessions, Cloudflare API tokens, external email credentials, HTML email sanitization, and public repo hygiene.",
    content: `
      <h2>Credential storage</h2>
      <ul>
        <li>API tokens and external provider credentials belong in Worker secrets.</li>
        <li>Admin passwords should never be stored in plaintext. Store a salted PBKDF2 hash in D1.</li>
        <li>External account credential values should not be collected by the UI or written to D1.</li>
        <li>Logs must be useful for debugging without printing secret values.</li>
      </ul>
      <h2>Session model</h2>
      <p>Production auth should use D1-backed HttpOnly SameSite session cookies. Session tokens should be hashed before D1 storage. Failed auth attempts should be rate limited. Password reset tokens should be hashed, expire, and send only from a verified sender.</p>
      <h2>Public repo checklist</h2>
      <ul>
        <li>Do not commit <code>.dev.vars</code>.</li>
        <li>Do not commit D1 IDs, bucket names, account IDs, API tokens, admin passwords, Gmail app passwords, or private domains.</li>
        <li>Use generic examples for personal email addresses and domains.</li>
        <li>Enable GitHub Secret Scanning and CodeQL for the fork.</li>
      </ul>
    `
  },
  {
    slug: "troubleshooting",
    navLabel: "Troubleshooting",
    title: "Troubleshoot OmniDock Setup, Mail, Sync, and R2",
    description:
      "Troubleshoot common OmniDock issues: missing D1/R2/Email bindings, Cloudflare API errors, Email Routing problems, Email Sending failures, Gmail sync errors, and R2 preview/search issues.",
    content: `
      <h2>Setup screen shows missing bindings</h2>
      <p>Confirm the Worker has <code>DB</code>, <code>MAIL_BUCKET</code>, <code>EMAIL</code>, and <code>ASSETS</code>. Then confirm build variables include <code>OMNIDOCK_D1_DATABASE_ID</code> and <code>OMNIDOCK_R2_BUCKET_NAME</code> so future deploys keep those bindings.</p>
      <h2>Inbound mail is not appearing</h2>
      <ul>
        <li>Check that Email Routing is enabled on the Cloudflare zone.</li>
        <li>Confirm the mailbox rule or catch-all points to the correct Worker.</li>
        <li>Check Logs for parse, D1 write, or R2 write errors.</li>
        <li>Verify the primary domain and Worker script name variables if automation is used.</li>
      </ul>
      <h2>Sending fails</h2>
      <p>For Cloudflare-managed senders, verify Email Sending status and that the <code>From</code> address exists as an enabled mailbox in D1. For external SMTP, verify host, port, TLS mode, and the Worker secret reference.</p>
      <h2>R2 preview or search is incomplete</h2>
      <p>Path and filename search should be fast. Text search works for text files, searchable PDFs, and saved text indexes. Scanned PDFs and images need the OCR-ready index flow before their contents can be found.</p>
    `
  },
  {
    slug: "upgrades",
    navLabel: "Upgrades",
    title: "Upgrade OmniDock Without Losing Cloudflare Bindings",
    description:
      "Keep OmniDock D1 and R2 bindings attached during Cloudflare Git deploy updates by using build variables and the deploy-preserving command instead of bare wrangler deploy.",
    content: `
      <p>The default website/demo build uses only <code>ASSETS</code>. Its update commands are <code>npm run build</code> and <code>npx wrangler deploy</code>. The instructions below apply only to private workspace installations.</p>
      <h2>Private workspace bindings</h2>
      <p>Wrangler treats deploy config as source of truth. If D1 or R2 bindings exist only in the Cloudflare dashboard and not in deploy config, a later deploy can remove them. OmniDock avoids placeholder IDs and does not commit private binding values to the public template.</p>
      <h2>Use the binding-preserving deploy command</h2>
      <pre><code>npm run build:selfhost
node tools/deploy-preserving-bindings.mjs --selfhost</code></pre>
      <div class="docs-callout"><strong>Private workspace updates require private mode:</strong> avoid <code>npx wrangler deploy</code> unless you know the generated config includes every D1 and R2 binding you need.</div>
      <h2>Upgrade checklist</h2>
      <ol>
        <li>Pull upstream changes into your fork.</li>
        <li>Confirm <code>OMNIDOCK_D1_DATABASE_ID</code> and <code>OMNIDOCK_R2_BUCKET_NAME</code> are still set in Cloudflare build configuration.</li>
        <li>Confirm extra buckets remain listed in <code>OMNIDOCK_EXTRA_R2_BUCKETS</code>.</li>
        <li>Deploy with the binding-preserving command.</li>
        <li>Open the setup/check screen and confirm D1, R2, Email, secrets, and primary domain are still green.</li>
      </ol>
    `
  }
];

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);

  for (const [key, value] of Object.entries(securityHeaders)) {
    headers.set(key, value);
  }

  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText
  });
}

function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);

  for (const [key, value] of Object.entries(apiHeaders)) {
    headers.set(key, value);
  }

  return new Response(JSON.stringify(data), {
    ...init,
    headers
  });
}

function docPath(page: DocPage): string {
  return page.slug ? `/docs/${page.slug}/` : "/docs/";
}

function text(data: string, contentType: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "public, max-age=300");
  headers.set("Content-Type", contentType);

  return withSecurityHeaders(
    new Response(data, {
      ...init,
      headers
    })
  );
}

function publicText(data: string, contentType: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "public, max-age=300");
  headers.set("Content-Type", contentType);
  headers.set("X-Content-Type-Options", "nosniff");

  return new Response(data, {
    ...init,
    headers
  });
}

function renderDocsNav(activePath: string): string {
  return docsPages
    .map((page) => {
      const href = docPath(page);
      const active = href === activePath ? ' aria-current="page" class="is-active"' : "";

      return `<a href="${href}"${active}>${page.navLabel}</a>`;
    })
    .join("");
}

function renderDocsPagination(page: DocPage): string {
  const index = docsPages.indexOf(page);
  const previous = docsPages[index - 1];
  const next = docsPages[index + 1];

  return `
    <nav class="docs-pagination" aria-label="Documentation pagination">
      ${
        previous
          ? `<a class="docs-page-link" href="${docPath(previous)}"><span>Previous</span><strong>${previous.navLabel}</strong></a>`
          : '<span class="docs-page-link is-disabled"><span>Previous</span><strong>Start</strong></span>'
      }
      ${
        next
          ? `<a class="docs-page-link" href="${docPath(next)}"><span>Next</span><strong>${next.navLabel}</strong></a>`
          : '<span class="docs-page-link is-disabled"><span>Next</span><strong>End</strong></span>'
      }
    </nav>
  `;
}

function renderDoc(page: DocPage): Response {
  const path = docPath(page);
  const title = page.slug ? `${page.title} | OmniDock Docs` : "OmniDock Docs | Email, R2 Files and Conversion Setup";

  return text(
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
    <meta name="description" content="${page.description}">
    <meta name="theme-color" content="#e8ebe3">
    <meta property="og:title" content="${title}">
    <meta property="og:site_name" content="OmniDock">
    <meta property="og:url" content="${SITE_ORIGIN}${path}">
    <meta property="og:description" content="${page.description}">
    <meta property="og:type" content="website">
    <meta property="og:image" content="${SITE_ORIGIN}/site/assets/omnidock-social-preview.png">
    <meta property="og:image:alt" content="OmniDock workspace for email, files and conversions">
    <meta name="twitter:card" content="summary_large_image">
    <link rel="canonical" href="${SITE_ORIGIN}${path}">
    <link rel="icon" href="/site/favicon.svg" type="image/svg+xml">
    <link rel="stylesheet" href="/site/styles.css">
  </head>
  <body class="docs-page" data-palette="linux">
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="system-bar" aria-label="Site navigation">
      <a class="brand" href="/" aria-label="OmniDock home">
        <span class="brand-mark" aria-hidden="true">OD</span>
        <span>OmniDock</span>
      </a>
      <nav class="nav-links" aria-label="Primary">
        <a href="/#features">Features</a>
        <a href="/#stack">Stack</a>
        <a href="/#r2">R2 Files</a>
        <a href="/#deploy">Deploy</a>
        <a href="/docs/">Docs</a>
        <a href="/demo">Live demo</a>
      </nav>
      <a class="repo-link" href="https://github.com/ufukayyildiz/omnidock" rel="noreferrer">
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M12 .5a12 12 0 0 0-3.8 23.38c.6.12.82-.25.82-.58v-2.1c-3.33.73-4.03-1.42-4.03-1.42-.54-1.4-1.33-1.77-1.33-1.77-1.1-.74.08-.73.08-.73 1.2.08 1.84 1.23 1.84 1.23 1.07 1.83 2.8 1.3 3.48 1 .1-.78.42-1.3.76-1.6-2.66-.3-5.46-1.34-5.46-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.53.12-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.29-1.23 3.29-1.23.66 1.65.25 2.88.13 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.8 5.62-5.47 5.92.43.37.82 1.1.82 2.22v3.28c0 .32.22.7.83.58A12 12 0 0 0 12 .5Z"/>
        </svg>
        GitHub
      </a>
    </header>
    <main id="main">
      <section class="docs-hero section-shell">
        <p class="command-line">$ man omnidock${path === "/docs/" ? "" : `/${page.slug}`}</p>
        <h1>${page.title}</h1>
        <p>${page.description}</p>
      </section>
      <div class="docs-shell section-shell">
        <aside class="docs-sidebar" aria-label="Documentation menu">
          <div class="terminal-title">
            <span>docs</span>
            <span>${DOCS_LASTMOD}</span>
          </div>
          <nav class="docs-nav">
            ${renderDocsNav(path)}
          </nav>
        </aside>
        <article class="docs-article">
          ${page.content}
          ${renderDocsPagination(page)}
        </article>
      </div>
    </main>
    <footer class="footer">
      <span>OmniDock documentation for Cloudflare email, file and conversion operations</span>
      <span>
        <a href="/sitemap.xml">Sitemap</a>
        <a href="https://github.com/ufukayyildiz/omnidock" rel="noreferrer">Source project</a>
      </span>
    </footer>
  </body>
</html>`,
    "text/html; charset=utf-8"
  );
}

function docsRoute(url: URL): Response | undefined {
  const pathname = url.pathname;

  if (pathname === "/docs") {
    return withSecurityHeaders(Response.redirect(`${url.origin}/docs/`, 308));
  }

  if (!pathname.startsWith("/docs/")) {
    return undefined;
  }

  const page = docsPages.find((item) => docPath(item) === pathname);

  if (page) {
    return renderDoc(page);
  }

  const withSlash = pathname.endsWith("/") ? pathname : `${pathname}/`;
  const redirectedPage = docsPages.find((item) => docPath(item) === withSlash);

  if (redirectedPage) {
    return withSecurityHeaders(Response.redirect(`${url.origin}${withSlash}`, 308));
  }

  return text(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>OmniDock Docs Page Not Found</title><meta name="robots" content="noindex"><link rel="stylesheet" href="/site/styles.css"></head><body class="docs-page" data-palette="linux"><main class="docs-hero section-shell"><p class="command-line">$ docs --missing</p><h1>Docs page not found</h1><p>The requested OmniDock documentation page does not exist yet.</p><p><a class="button button-primary" href="/docs/">Open documentation index</a></p></main></body></html>`,
    "text/html; charset=utf-8",
    { status: 404 }
  );
}

function sitemapIndex(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>${SITE_ORIGIN}/sitemap-en.xml</loc></sitemap>
  <sitemap><loc>${SITE_ORIGIN}/sitemap-images-en.xml</loc></sitemap>
</sitemapindex>
`;
}
function imageSitemap(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>${SITE_ORIGIN}/</loc>
    <image:image><image:loc>${SITE_ORIGIN}/site/assets/omnidock-mail.png</image:loc></image:image>
    <image:image><image:loc>${SITE_ORIGIN}/site/assets/omnidock-conversions.png</image:loc></image:image>
  </url>
</urlset>
`;
}
function pageSitemap(): string {
  const urls = ["/", ...docsPages.map((page) => docPath(page))];

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (path) => `  <url>
    <loc>${SITE_ORIGIN}${path}</loc>
  </url>`
  )
  .join("\n")}
</urlset>
`;
}

export default {
  async fetch(request: Request, env: Pick<Env, "ASSETS">): Promise<Response> {
    const url = new URL(request.url);

    try {
      if (url.pathname === "/api/health") {
        return json({
          ok: true,
          service: "omnidock.org",
          mode: "worker-with-static-assets"
        });
      }

      if (url.pathname === "/api/project") {
        return json({
          name: "OmniDock",
          repository: "https://github.com/ufukayyildiz/omnidock",
          runtime: "Cloudflare Workers",
          layers: ["Email Routing", "Email Sending", "D1", "R2", "Queues", "Meta CAPI", "LinkedIn CAPI", "Google Ads", "React"],
          docs: `${SITE_ORIGIN}/docs/`
        });
      }

      if (url.pathname === '/sitemap-index.xml') return Response.redirect(url.origin + '/sitemap.xml', 308);
      if (url.pathname === '/sitemap.xml') return publicText(sitemapIndex(), 'application/xml; charset=utf-8');
      if (url.pathname === '/sitemap-en.xml') return publicText(pageSitemap(), 'application/xml; charset=utf-8');
      if (url.pathname === '/sitemap-images-en.xml') return publicText(imageSitemap(), 'application/xml; charset=utf-8');

      if (url.pathname === "/robots.txt") {
        return publicText(`User-agent: *\nAllow: /\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`, "text/plain; charset=utf-8");
      }

      const docsResponse = docsRoute(url);
      if (docsResponse) {
        return docsResponse;
      }

      const target = new URL(request.url);
      if (!target.pathname.startsWith('/site/')) target.pathname = '/site' + (['/', '/welcome'].includes(target.pathname) ? '/' : target.pathname);
      if (target.pathname !== '/site/' && !/^\/site\/(?:index\.html|styles\.css|main\.js|favicon\.svg|assets\/[a-zA-Z0-9_.-]+)$/.test(target.pathname)) return text('Not found', 'text/plain; charset=utf-8', { status: 404 });
      return withSecurityHeaders(await env.ASSETS.fetch(new Request(target, request)));
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "request failed",
          path: url.pathname,
          error: error instanceof Error ? error.message : String(error)
        })
      );

      return json({ error: "Internal server error" }, { status: 500 });
    }
  }
} satisfies ExportedHandler<Env>;
