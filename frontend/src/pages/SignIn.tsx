import { useRef, useState, type FormEvent } from 'react';
import { api, ApiError, type Me } from '../api';
import { deriveKeys, fromB64, toB64, wipe, WrongPasswordError } from '../crypto/vaultCrypto';
import { unlockWith } from '../keys';
import { Err, Field, Shell } from '../ui';

/** Sign-in: username + Vault password, then the 2FA code (Design section 8). */
export function SignInPage({ notice, onDone }: { notice?: string; onDone: (me: Me) => void }) {
  const [step, setStep] = useState<'creds' | 'code'>('creds');
  const [username, setUsername] = useState('');
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wrapKey = useRef<Uint8Array | null>(null);

  async function creds(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!username.trim() || !pw) return setErr('Enter your username and Vault password.');
    setBusy(true);
    try {
      const pre = await api<{ salt: string; ops: number; mem: number }>('auth/prelogin', { username: username.trim() });
      const keys = await deriveKeys(pw, { salt: await fromB64(pre.salt), ops: pre.ops, mem: pre.mem });
      try {
        await api('auth/login', { username: username.trim(), auth_key: await toB64(keys.authKey) });
      } finally {
        await wipe(keys.authKey);
      }
      if (wrapKey.current) await wipe(wrapKey.current);
      wrapKey.current = keys.wrapKey;
      setPw('');
      setStep('code');
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!/^\d{6}$/.test(code)) return setErr('Enter the 6-digit code from your authenticator app.');
    setBusy(true);
    try {
      const me = await api<Me>('auth/code', { code });
      await unlockWith(me, wrapKey.current!);
      onDone(me);
    } catch (ex) {
      setCode('');
      if (ex instanceof WrongPasswordError) setErr('Your keys could not be unlocked. Sign in again.');
      else setErr(ex instanceof ApiError ? ex.message : 'Something went wrong. Try again.');
      if (ex instanceof ApiError && ex.message.startsWith('Start again')) restart();
    } finally {
      setBusy(false);
    }
  }

  function restart() {
    if (wrapKey.current) void wipe(wrapKey.current);
    wrapKey.current = null;
    setStep('creds');
    setCode('');
  }

  return (
    <Shell>
      {step === 'creds' ? (
        <form className="form" onSubmit={creds}>
          <h1>Sign in</h1>
          <p className="sub">Separate from PM and TS. Your Vault password unlocks your keys in this browser and never goes to the server.</p>
          {notice && <p className="note acc">{notice}</p>}
          <Field id="un" label="Username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
          <Field id="pw" label="Vault password" type="password" value={pw} onChange={setPw} autoComplete="current-password" />
          <Err text={err} />
          <button className="btn pri wide" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
          <p className="hint">Forgot your Vault password? A Vault admin starts recovery, and 2 of the 3 key holders approve it.</p>
        </form>
      ) : (
        <form className="form" onSubmit={verify}>
          <h1>Two-step check</h1>
          <p className="sub">Enter the 6-digit code from your authenticator app.</p>
          <Field id="otp" label="Code" value={code} onChange={(v) => setCode(v.replace(/\D/g, ''))}
            inputMode="numeric" maxLength={6} autoComplete="one-time-code" autoFocus />
          <Err text={err} />
          <button className="btn pri wide" disabled={busy}>{busy ? 'Checking…' : 'Verify'}</button>
          <button type="button" className="btn ghost wide" onClick={restart} disabled={busy}>Use another account</button>
        </form>
      )}
    </Shell>
  );
}
