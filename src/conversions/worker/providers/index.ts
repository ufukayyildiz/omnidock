import { sendMeta } from './meta';
import { sendLinkedIn } from './linkedin';

// A provider owns its outgoing format and error semantics. Ingestion, storage,
// credentials, retries and the admin API stay independent of a platform SDK.
export const deliveryProviders = { meta: { send: sendMeta }, linkedin: { send: sendLinkedIn } } as const;
export function getProvider(name: string) {
  return name === 'meta' || name === 'linkedin' ? deliveryProviders[name] : null;
}
