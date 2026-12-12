import type { ExternalAccountRow } from "./db";
import { ApiError, type RuntimeEnv } from "./http";

export function assertMailCredentialName(name: string, email: string): void {
  const mailbox = email.trim().toLowerCase();
  const validMailboxName = name === mailbox && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(name);
  if (!validMailboxName && !/^OMNIDOCK_MAIL_[A-Z0-9_]+$/.test(name)) {
    throw new ApiError(400, "invalid_secret_name",
      "Use the mailbox address or a dedicated Worker secret starting with OMNIDOCK_MAIL_.");
  }
}

export function externalCredential(env: RuntimeEnv, account: ExternalAccountRow): string {
  const name = (account.credential_secret_name || account.email.trim().toLowerCase()).trim();
  assertMailCredentialName(name, account.email);
  const bindings = env as unknown as Record<string, unknown>;
  const value = Object.hasOwn(bindings, name) ? bindings[name] : undefined;
  if (typeof value !== "string" || !value.trim()) {
    throw new ApiError(409, "external_secret_missing", "Add the dedicated mailbox secret in Cloudflare Worker settings.");
  }
  return value.trim();
}
