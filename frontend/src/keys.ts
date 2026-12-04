/**
 * The unlocked private key lives here, in memory only, for as long as the tab is open and the
 * person is active. A reload, sign-out or idle time-out forgets it (Design section 8).
 */
import { fromB64, openSealed, unwrapPrivateKey, wipe, matchesPublicKey } from './crypto/vaultCrypto';
import type { Me } from './api';

let privateKey: Uint8Array | null = null;

export const isUnlocked = () => privateKey !== null;

export async function unlockWith(me: Me, wrapKey: Uint8Array): Promise<void> {
  const k = me.keys;
  const priv = await unwrapPrivateKey(
    await fromB64(k.enc_private_key), await fromB64(k.nonce), wrapKey, me.username, k.key_version,
  );
  if (!(await matchesPublicKey(priv, await fromB64(k.public_key)))) {
    await wipe(priv);
    throw new Error("Your keys don't match. Ask a Vault admin before going further.");
  }
  await forget();
  privateKey = priv;
}

export async function setUnlocked(priv: Uint8Array): Promise<void> {
  await forget();
  privateKey = priv;
}

/** Opens one sealed item key with the person's private key. The private key never leaves this module. */
export async function openItemKey(sealed: Uint8Array): Promise<Uint8Array> {
  if (!privateKey) throw new Error('Your keys are locked. Reload the page and enter your Vault password.');
  return openSealed(sealed, privateKey);
}

export async function forget(): Promise<void> {
  if (privateKey) await wipe(privateKey);
  privateKey = null;
}
