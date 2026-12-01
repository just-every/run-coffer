import { constantEqual } from '../crypto.mjs';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const utf8 = new TextEncoder();

export function newTotpSecret() {
  return crypto.getRandomValues(new Uint8Array(20));
}

export function totpSetupKey(secret) {
  let value = 0, bits = 0, encoded = '';
  for (const byte of secret) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      encoded += alphabet[(value >>> bits) & 31];
    }
  }
  return encoded;
}

async function encryptionKey(secret) {
  const material = await crypto.subtle.importKey('raw', utf8.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({
    name: 'HKDF', hash: 'SHA-256', salt: utf8.encode('rer-at-rest-v1'), info: utf8.encode('operator-auth:totp'),
  }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function sealTotpSecret(sessionSecret, operatorId, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(operatorId) }, await encryptionKey(sessionSecret), secret);
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(bytes)));
}

export async function openTotpSecret(sessionSecret, operatorId, sealed) {
  const bytes = Uint8Array.from(atob(sealed), char => char.charCodeAt(0));
  return new Uint8Array(await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: utf8.encode(operatorId),
  }, await encryptionKey(sessionSecret), bytes.subarray(12)));
}

export async function matchingTotpStep(secret, code, now) {
  if (typeof code !== 'string' || !/^[0-9]{6}$/.test(code)) return null;
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const current = Math.floor(now / 30000);
  let match = null;
  // RFC 6238, six digits, with one time step of clock skew in either direction.
  for (const step of [current - 1, current, current + 1]) {
    const counter = new DataView(new ArrayBuffer(8));
    counter.setBigUint64(0, BigInt(step));
    const digest = new DataView(await crypto.subtle.sign('HMAC', key, counter));
    const offset = digest.getUint8(digest.byteLength - 1) & 15;
    const value = (digest.getUint32(offset) & 0x7fffffff) % 1000000;
    if (constantEqual(String(value).padStart(6, '0'), code)) match = step;
  }
  return match;
}
