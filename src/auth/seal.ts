import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// AES-256-GCM sealing for tokens at rest (TS-7).
// Format: v1.<iv>.<ciphertext>.<tag>, each part base64url.

const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const BASE64URL = /^[A-Za-z0-9_-]*$/;

export function seal(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, ...[iv, ciphertext, tag].map((b) => b.toString('base64url'))].join('.');
}

export function open(sealed: string, key: Buffer): string {
  const parts = sealed.split('.');
  if (parts.length !== 4) throw new Error('sealed value is malformed');
  const [version, ivPart, ciphertextPart, tagPart] = parts as [string, string, string, string];
  if (version !== VERSION) throw new Error('sealed value has an unknown version');
  if (![ivPart, ciphertextPart, tagPart].every((p) => BASE64URL.test(p))) {
    throw new Error('sealed value is malformed');
  }
  const iv = Buffer.from(ivPart, 'base64url');
  const tag = Buffer.from(tagPart, 'base64url');
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new Error('sealed value is malformed');
  }
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  decipher.setAuthTag(tag);
  // final() throws if the tag does not verify (tampering or wrong key).
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(ciphertextPart, 'base64url')),
    decipher.final(),
  ]);
  return plaintext.toString('utf8');
}
