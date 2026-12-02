import { describe, expect, it } from 'vitest';
import {
  deriveKeys, fingerprint, matchesPublicKey, newKeyPair, passwordProblems, rewrapPrivateKey, sodium, toB64,
  unwrapPrivateKey,
  WrongPasswordError,
} from './vaultCrypto';

const FAST = { ops: 2, mem: 8 * 1024 * 1024 }; // quicker settings for most tests
const salt = new Uint8Array(16).map((_, i) => i + 1);

describe('vault crypto (Design section 10)', () => {
  it('derives the same keys from the same password and salt, and auth key != wrap key', async () => {
    const a = await deriveKeys('correct horse battery', { salt, ...FAST });
    const b = await deriveKeys('correct horse battery', { salt, ...FAST });
    expect(await toB64(a.authKey)).toBe(await toB64(b.authKey));
    expect(await toB64(a.authKey)).not.toBe(await toB64(a.wrapKey));
    expect(a.authKey.length).toBe(32);
  });

  it('matches the fixed test vector with the real settings (64 MB, 3 passes)', async () => {
    // If a library upgrade changes these values, everyone would be locked out. Never "fix" this test
    // by changing the expected values; investigate the upgrade instead.
    const k = await deriveKeys('Vault test vector 2026!', { salt, ops: 3, mem: 64 * 1024 * 1024 });
    expect(await toB64(k.authKey)).toBe(VECTOR_AUTH);
    expect(await toB64(k.wrapKey)).toBe(VECTOR_WRAP);
  }, 30_000);

  it('wraps and unwraps the private key, and the pair matches', async () => {
    const { wrapKey } = await deriveKeys('my long vault password', { salt, ...FAST });
    const kp = await newKeyPair(wrapKey, 'arun');
    expect(kp.encPrivateKey.length).toBe(48);
    expect(kp.nonce.length).toBe(24);
    const priv = await unwrapPrivateKey(kp.encPrivateKey, kp.nonce, wrapKey, 'arun', 1);
    expect(await matchesPublicKey(priv, kp.publicKey)).toBe(true);
  });

  it('refuses a wrong password', async () => {
    const right = await deriveKeys('my long vault password', { salt, ...FAST });
    const wrong = await deriveKeys('my long vault passworD', { salt, ...FAST });
    const kp = await newKeyPair(right.wrapKey, 'arun');
    await expect(unwrapPrivateKey(kp.encPrivateKey, kp.nonce, wrong.wrapKey, 'arun', 1)).rejects.toBeInstanceOf(
      WrongPasswordError,
    );
  });

  it('binds the encrypted key to its owner and version', async () => {
    const { wrapKey } = await deriveKeys('my long vault password', { salt, ...FAST });
    const kp = await newKeyPair(wrapKey, 'arun');
    await expect(unwrapPrivateKey(kp.encPrivateKey, kp.nonce, wrapKey, 'vijay', 1)).rejects.toThrow();
    await expect(unwrapPrivateKey(kp.encPrivateKey, kp.nonce, wrapKey, 'arun', 2)).rejects.toThrow();
  });

  it('makes a readable fingerprint', async () => {
    const s = await sodium();
    const fp = await fingerprint(s.crypto_box_keypair().publicKey);
    expect(fp).toMatch(/^([0-9A-F]{4} ){7}[0-9A-F]{4}$/);
  });

  it('checks password rules', () => {
    expect(passwordProblems('short', 'arun')).toContain('Use at least 12 characters.');
    expect(passwordProblems('arun-is-my-password', 'arun')).toContain("Don't put your username in the password.");
    expect(passwordProblems('Logimax-2026-secure', 'arun')).toContain("Don't use the company name.");
    expect(passwordProblems('a very long passphrase here', 'arun')).toEqual([]);
  });

  it('uses the minimum length from Settings and blocks common passwords and patterns', () => {
    expect(passwordProblems('fourteen-chars', 'arun', 16)).toContain('Use at least 16 characters.');
    for (const weak of ['Password1234!', 'qwertyuiop12', 'aaaaaaaaaaaaaa', '123456789012', 'Welcome2026!!']) {
      expect(passwordProblems(weak, 'arun')).toContain('This password is too common or too easy to guess.');
    }
    expect(passwordProblems('river-lamp-orbit-7', 'arun')).toEqual([]);
  });

  it('re-locks the same private key under a new password (Vault password change)', async () => {
    const old = await deriveKeys('my old vault password', { salt, ...FAST });
    const kp = await newKeyPair(old.wrapKey, 'arun');
    const priv = await unwrapPrivateKey(kp.encPrivateKey, kp.nonce, old.wrapKey, 'arun', 1);
    const next = await deriveKeys('my new vault password', { salt, ...FAST });
    const re = await rewrapPrivateKey(priv, next.wrapKey, 'arun', 1);
    const back = await unwrapPrivateKey(re.encPrivateKey, re.nonce, next.wrapKey, 'arun', 1);
    expect(await matchesPublicKey(back, kp.publicKey)).toBe(true);
    await expect(unwrapPrivateKey(re.encPrivateKey, re.nonce, old.wrapKey, 'arun', 1)).rejects.toBeInstanceOf(
      WrongPasswordError,
    );
    expect(await toB64(next.authKey)).not.toBe(await toB64(old.authKey));
  });
});

// Cross-checked on 30 Nov 2026 with an independent Python implementation
// (argon2-cffi Argon2id t=3 m=65536 KiB p=1, then BLAKE2b keyed with salt=id LE64, person="VaultKey").
const VECTOR_AUTH = 'IuTvB1Qpu2Z06/+qoCigqmx7xLiI1qiWPpmwkuZNA/Q=';
const VECTOR_WRAP = 'JliMlgtvS+nsIGxywC3zjH8+UDG4UkgGH4/HAYsnq1M=';
