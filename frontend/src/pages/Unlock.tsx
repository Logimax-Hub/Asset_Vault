import { useState, type FormEvent } from 'react';
import type { Me } from '../api';
import { deriveKeys, fromB64, wipe, WrongPasswordError } from '../crypto/vaultCrypto';
import { unlockWith } from '../keys';
import { Err, Field, Shell } from '../ui';

/** After a page reload the session is still open, but keys are gone from memory: ask for the password again. */
export function UnlockPage({ me, onUnlocked, onSignOut }: { me: Me; onUnlocked: () => void; onSignOut: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function unlock(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    let wrap: Uint8Array | null = null;
    try {
      const keys = await deriveKeys(pw, { salt: await fromB64(me.keys.salt), ops: me.keys.ops, mem: me.keys.mem });
      await wipe(keys.authKey);
      wrap = keys.wrapKey;
      await unlockWith(me, wrap);
      setPw('');
      onUnlocked();
    } catch (ex) {
      setErr(ex instanceof WrongPasswordError ? 'Wrong password.' : (ex as Error).message);
    } finally {
      if (wrap) await wipe(wrap);
      setBusy(false);
    }
  }

  return (
    <Shell>
      <form className="form" onSubmit={unlock}>
        <h1>Unlock your keys</h1>
        <p className="sub">You are still signed in as <b>{me.full_name}</b>. Keys are kept only in memory, so after a reload the Vault asks for your password again.</p>
        <Field id="pw" label="Vault password" type="password" value={pw} onChange={setPw} autoComplete="current-password" autoFocus />
        <Err text={err} />
        <button className="btn pri wide" disabled={busy}>{busy ? 'Unlocking…' : 'Unlock'}</button>
        <button type="button" className="btn ghost wide" onClick={onSignOut} disabled={busy}>Sign out</button>
      </form>
    </Shell>
  );
}
