import type { Connection, EventRow, Role } from '../shared/contracts';
import type { RuntimeEnv } from '../../worker/http';

export type AppEnv = RuntimeEnv & {
  ENCRYPTION_KEY: string;
  DELIVERY_QUEUE: Queue;
  APP_NAME: string;
  META_API_VERSION: string;
  RETENTION_DAYS: string;
  INITIAL_SETUP_ENABLED: string;
  BOOTSTRAP_TOKEN?: string;
  workspaceUser?: SessionUser;
};
export type ConnectionRecord = Connection & { token_cipher: string };
export type StoredEvent = EventRow & {
  payload_cipher: string | null;
  lease_token: string | null;
  lease_until: number | null;
};
export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  csrf: string;
  token_hash: string;
};
export type DeliveryMessage = { eventId: string };
