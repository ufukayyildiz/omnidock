import { timingSafeEqual } from 'node:crypto';

const encoder = new TextEncoder();
export const randomToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, '0')).join('');
export async function sha256(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');
}
export function safeEqual(a: string, b: string) {
  const aa = encoder.encode(a),
    bb = encoder.encode(b);
  return aa.byteLength === bb.byteLength && timingSafeEqual(aa, bb);
}
async function encryptionKey(secret: string) {
  if (!/^[a-f0-9]{64}$/i.test(secret)) throw new Error('ENCRYPTION_KEY must be 32 bytes in hex');
  const bytes = Uint8Array.from(secret.match(/.{2}/g)!, (x) => parseInt(x, 16));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encrypt(value: string, secret: string, purpose: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(purpose) },
    await encryptionKey(secret),
    encoder.encode(value),
  );
  return `v1.${Buffer.from(iv).toString('base64')}.${Buffer.from(data).toString('base64')}`;
}
export async function decrypt(value: string, secret: string, purpose: string) {
  const [version, iv, data] = value.split('.');
  if (version !== 'v1' || !iv || !data) throw new Error('Invalid ciphertext');
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: Buffer.from(iv, 'base64'), additionalData: encoder.encode(purpose) },
      await encryptionKey(secret),
      Buffer.from(data, 'base64'),
    ),
  );
}
// Web Crypto's PBKDF2 implementation on Workers supports at most 100,000 iterations.
// Enforce a long password and rate-limit attempts; test this inside workerd as well as Node.
export async function passwordHash(password: string, salt = randomToken()) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: 100_000 },
    key,
    256,
  );
  return `pbkdf2:100000:${salt}:${Buffer.from(bits).toString('hex')}`;
}
export async function verifyPassword(password: string, hash: string) {
  const parts = hash.split(':');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2' || parts[1] !== '100000') return false;
  return safeEqual(await passwordHash(password, parts[2]), hash);
}
