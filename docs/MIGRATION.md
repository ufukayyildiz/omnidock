# Unified OmniDock migration

The former conversion application is now part of OmniDock. There is one public source repository, one build, one Worker and one D1 migration chain. `website/` contains the public homepage and documentation; it has no independent package or Worker configuration.

## Existing OmniDock installations

Preserve the existing `DB`, `MAIL_BUCKET`, additional R2 bindings, secrets and Email Routing targets. Apply migrations 0015–0020 to the existing OmniDock D1 database. They add conversion tables and use `conversion_audit_log` to avoid colliding with email audit records. They do not remove email records.

Create the queues named in `wrangler.jsonc`. Set a fresh `ENCRYPTION_KEY` secret for a clean conversion installation. Existing email authentication remains valid. Manage source websites and provider connections from the unified menu.

## Existing conversion installations

A clean conversion setup starts with no provider credentials, data sources or events from another installation. If existing connections must be preserved, retain the original encryption key and take a private D1 export before changing anything. Encrypted credentials and pending payloads cannot be recovered with a new encryption key.

For a manual data migration, apply OmniDock's schema first, then import conversion data into the matching tables, renaming the old `audit_log` to `conversion_audit_log`. Preserve record IDs and cipher contexts. Exclude old sessions and rate-limit rows. Resolve owner-email collisions explicitly; the primary OmniDock owner is managed by `admin_auth`. Never import the old schema over OmniDock's email audit table. Validate row counts, encrypted credential access and pending delivery state before cutting over. Do not commit exports or deployment settings.

## Integrations and retirement

- Server API callers keep `/api/v1/events`, but must use the unified Worker origin and a new source API key after a clean setup.
- Queue producers must target the unified ingress queue. The private `INGRESS_QUEUE_NAME` runtime variable allows preserving a previously deployed queue name.
- Repoint service bindings to the unified Worker. `MetaAudience` remains the private browser-collector entrypoint. It resolves allowed sources/pixels from D1 and requires explicit consent; no account-specific domains or dataset IDs are embedded in source.
- `WorkspaceAdmin` provides optional private embedded conversion administration. The compatibility entrypoint `CondockAdmin` is an alias in the same Worker. Configure the trusted actor header and proxy prefix privately through `WORKSPACE_ACTOR_HEADER` and `WORKSPACE_BRIDGE_PREFIX`. Only service-binding calls can use this identity; HTTP callers cannot forge it with headers.
- Embedded identities start as workspace administrators. Their stored role and active status apply to conversion operations. Use the owner workspace session for owner-only management.
- Move public-site and retired-app domains to the unified Worker only after build, auth and route checks pass. Keep public content and workspace routes distinct.
- Stop the old Worker's cron and queue consumers, then retire its deployment. Keep any required D1 backups private. Archive the old source repository with a pointer to OmniDock; do not merge its private Git history into the public repository.

Provider account connection and platform-side acceptance are separate from code deployment. A clean migration requires reconnecting accounts before it can deliver conversions.
