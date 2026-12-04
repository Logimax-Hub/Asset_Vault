/**
 * The only module that touches keys (Design document, section 10; Development document, section 10).
 *
 *   Vault password --Argon2id--> master key --KDF--> auth key (sent to the server, which stores a hash)
 *                                                └--> wrap key (never leaves the browser)
 *   wrap key --XChaCha20-Poly1305--> encrypted private key (stored on the server)
 *
 * Nothing here is written to localStorage, sessionStorage, IndexedDB or cookies.
 */
import _sodium from 'libsodium-wrappers-sumo';

type Sodium = typeof _sodium;
let ready: Promise<Sodium> | null = null;

export function sodium(): Promise<Sodium> {
  if (!ready) ready = _sodium.ready.then(() => _sodium);
  return ready;
}

export interface KdfParams {
  salt: Uint8Array;
  ops: number;
  mem: number;
}

export interface DerivedKeys {
  authKey: Uint8Array;
  wrapKey: Uint8Array;
}

export interface NewKeyPair {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
  encPrivateKey: Uint8Array;
  nonce: Uint8Array;
}

const KDF_CONTEXT = 'VaultKey'; // libsodium needs exactly 8 characters
const AUTH_KEY_ID = 1;
const WRAP_KEY_ID = 2;

export async function deriveKeys(password: string, p: KdfParams): Promise<DerivedKeys> {
  const s = await sodium();
  if (p.salt.length !== s.crypto_pwhash_SALTBYTES) throw new Error('Bad salt length');
  const master = s.crypto_pwhash(32, password, p.salt, p.ops, p.mem, s.crypto_pwhash_ALG_ARGON2ID13);
  try {
    return {
      authKey: s.crypto_kdf_derive_from_key(32, AUTH_KEY_ID, KDF_CONTEXT, master),
      wrapKey: s.crypto_kdf_derive_from_key(32, WRAP_KEY_ID, KDF_CONTEXT, master),
    };
  } finally {
    s.memzero(master);
  }
}

/** Associated data binds the encrypted private key to its owner and key version. */
export function privateKeyAD(username: string, version: number): string {
  return `vault:private-key:${username}:v${version}`;
}

export async function newKeyPair(wrapKey: Uint8Array, username: string, version = 1): Promise<NewKeyPair> {
  const s = await sodium();
  const kp = s.crypto_box_keypair();
  const nonce = s.randombytes_buf(s.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const encPrivateKey = s.crypto_aead_xchacha20poly1305_ietf_encrypt(
    kp.privateKey, privateKeyAD(username, version), null, nonce, wrapKey,
  );
  return { publicKey: kp.publicKey, privateKey: kp.privateKey, encPrivateKey, nonce };
}

/**
 * Locks an existing private key with a new wrap key, for a Vault password change (Design section 9A).
 * The key pair stays the same, so nothing else has to be re-encrypted.
 */
export async function rewrapPrivateKey(
  privateKey: Uint8Array, wrapKey: Uint8Array, username: string, version: number,
): Promise<{ encPrivateKey: Uint8Array; nonce: Uint8Array }> {
  const s = await sodium();
  const nonce = s.randombytes_buf(s.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const encPrivateKey = s.crypto_aead_xchacha20poly1305_ietf_encrypt(
    privateKey, privateKeyAD(username, version), null, nonce, wrapKey,
  );
  return { encPrivateKey, nonce };
}

/** Throws WrongPasswordError if the wrap key (that is, the password) is wrong. */
export async function unwrapPrivateKey(
  encPrivateKey: Uint8Array, nonce: Uint8Array, wrapKey: Uint8Array, username: string, version: number,
): Promise<Uint8Array> {
  const s = await sodium();
  try {
    return s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, encPrivateKey, privateKeyAD(username, version), nonce, wrapKey);
  } catch {
    throw new WrongPasswordError();
  }
}

/** True if the private key belongs to the public key the server holds. */
export async function matchesPublicKey(privateKey: Uint8Array, publicKey: Uint8Array): Promise<boolean> {
  const s = await sodium();
  return s.memcmp(s.crypto_scalarmult_base(privateKey), publicKey);
}

/** Short, readable fingerprint of a public key, shown on the person's page (Design section 10). */
export async function fingerprint(publicKey: Uint8Array): Promise<string> {
  const s = await sodium();
  const hex = s.to_hex(s.crypto_generichash(16, publicKey));
  return hex.match(/.{4}/g)!.join(' ').toUpperCase();
}

export async function wipe(...keys: (Uint8Array | null | undefined)[]): Promise<void> {
  const s = await sodium();
  for (const k of keys) if (k) s.memzero(k);
}

export async function toB64(bytes: Uint8Array): Promise<string> {
  const s = await sodium();
  return s.to_base64(bytes, s.base64_variants.ORIGINAL);
}

export async function fromB64(text: string): Promise<Uint8Array> {
  const s = await sodium();
  return s.from_base64(text, s.base64_variants.ORIGINAL);
}

// ---------- logins: item keys, secret fields and sealed copies (Design section 10) ----------

/** Binds encrypted text to its login, field and key version, so it can't be moved to another login. */
export function secretAD(loginUid: string, fieldKey: string, version: number): string {
  return `vault:login:${loginUid}:${fieldKey}:v${version}`;
}

/** A new random 256-bit item key, one per login, replaced at every password change. */
export async function newItemKey(): Promise<Uint8Array> {
  const s = await sodium();
  return s.crypto_aead_xchacha20poly1305_ietf_keygen();
}

export async function encryptField(
  itemKey: Uint8Array, loginUid: string, fieldKey: string, version: number, plain: string,
): Promise<{ nonce: Uint8Array; ct: Uint8Array }> {
  const s = await sodium();
  const nonce = s.randombytes_buf(s.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(
    s.from_string(plain), secretAD(loginUid, fieldKey, version), null, nonce, itemKey,
  );
  return { nonce, ct };
}

export async function decryptField(
  itemKey: Uint8Array, loginUid: string, fieldKey: string, version: number, nonce: Uint8Array, ct: Uint8Array,
): Promise<string> {
  const s = await sodium();
  try {
    return s.to_string(
      s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, ct, secretAD(loginUid, fieldKey, version), nonce, itemKey),
    );
  } catch {
    throw new Error('This password could not be opened. It may have been changed meanwhile; reload the page.');
  }
}

/** Seals an item key to one person's public key (X25519 sealed box). Only their private key opens it. */
export async function sealTo(itemKey: Uint8Array, publicKey: Uint8Array): Promise<Uint8Array> {
  const s = await sodium();
  if (publicKey.length !== s.crypto_box_PUBLICKEYBYTES) throw new Error('Bad public key');
  return s.crypto_box_seal(itemKey, publicKey);
}

export async function openSealed(sealed: Uint8Array, privateKey: Uint8Array): Promise<Uint8Array> {
  const s = await sodium();
  const publicKey = s.crypto_scalarmult_base(privateKey);
  try {
    return s.crypto_box_seal_open(sealed, publicKey, privateKey);
  } catch {
    throw new Error("Your copy of this login's key could not be opened. Ask a Super admin to share it again.");
  }
}

export class WrongPasswordError extends Error {
  constructor() {
    super('Wrong password.');
    this.name = 'WrongPasswordError';
  }
}

/** Rules the browser checks, because the server never sees the password (Design section 9A). */
export function passwordProblems(password: string, username: string, minLength = 12): string[] {
  const p = password.toLowerCase();
  const out: string[] = [];
  if (password.length < minLength) out.push(`Use at least ${minLength} characters.`);
  if (username && p.includes(username.toLowerCase())) out.push("Don't put your username in the password.");
  if (p.includes('logimax')) out.push("Don't use the company name.");
  if (password.length >= 4 && isCommon(p)) out.push('This password is too common or too easy to guess.');
  return out;
}

/**
 * A short block list plus simple patterns. A password is refused if, once digits and symbols at the end
 * are taken off, it is a common word, a keyboard run, or one character repeated.
 */
function isCommon(p: string): boolean {
  const core = p.replace(/[\d\W_]+$/, '');
  if (/^(.)\1+$/.test(p) || /^(.)\1+$/.test(core)) return true;
  if (RUNS.some((r) => r.includes(p) || (core.length >= 4 && r.includes(core)))) return true;
  return COMMON.has(p) || COMMON.has(core);
}

const RUNS = ['0123456789012345678901234567890', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiopasdfghjklzxcvbnm',
  '1qaz2wsx3edc4rfv5tgb', 'zaq12wsxcde3'];
const COMMON = new Set([
  'password', 'passw0rd', 'p@ssword', 'p@ssw0rd', 'welcome', 'admin', 'administrator', 'letmein', 'iloveyou',
  'monkey', 'dragon', 'sunshine', 'princess', 'football', 'cricket', 'master', 'superman', 'batman', 'trustno1',
  'secret', 'changeme', 'default', 'login', 'india', 'mumbai', 'chennai', 'bangalore', 'delhi', 'computer',
  'internet', 'baseball', 'shadow', 'michael', 'jennifer', 'charlie', 'jordan', 'hello', 'freedom', 'whatever',
  'starwars', 'pokemon', 'google', 'microsoft', 'apple', 'samsung', 'summer', 'winter', 'spring', 'autumn',
  'january', 'february', 'december', 'monday', 'friday', 'vault', 'assetvault', 'password1', 'qwerty', 'abc123',
]);
