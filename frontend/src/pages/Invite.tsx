import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { api, ApiError, type Me } from '../api';
import { deriveKeys, fromB64, newKeyPair, passwordProblems, toB64, wipe } from '../crypto/vaultCrypto';
import { setUnlocked } from '../keys';
import { Err, Field, Shell } from '../ui';

interface InviteInfo {
  username: string;
  full_name: string;
  kdf: { salt: string; ops: number; mem: number };
  min_length: number;
}

/** First sign-in: set the Vault password, create keys in this browser, set up 2FA (Design section 8). */
export function InvitePage({ token, onDone }: { token: string; onDone: (me: Me) => void }) {
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [step, setStep] = useState<'password' | 'mfa'>('password');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<InviteInfo>('auth/invite/check', { token })
      .then(setInfo)
      .catch((e: unknown) => setFatal(e instanceof ApiError ? e.message : 'This invite link could not be checked.'));
  }, [token]);

  if (fatal) return <Shell><h1>Invite link</h1><Err text={fatal} /></Shell>;
  if (!info) return <Shell><p className="hint">Checking your invite…</p></Shell>;

  const problems = passwordProblems(pw, info.username, info.min_length);

  async function toMfa(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    if (problems.length) return setErr(problems[0]!);
    if (pw !== pw2) return setErr('The two passwords are different.');
    setBusy(true);
    try {
      const r = await api<{ otpauth_uri: string; secret: string }>('auth/invite/start', { token });
      setQr(await QRCode.toDataURL(r.otpauth_uri, { margin: 1, width: 188 }));
      setSecret(r.secret.match(/.{1,4}/g)!.join(' '));
      setStep('mfa');
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function finish(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!/^\d{6}$/.test(code)) return setErr('Enter the 6-digit code from your authenticator app.');
    setBusy(true);
    let keys: Awaited<ReturnType<typeof deriveKeys>> | null = null;
    try {
      keys = await deriveKeys(pw, { salt: await fromB64(info!.kdf.salt), ops: info!.kdf.ops, mem: info!.kdf.mem });
      const kp = await newKeyPair(keys.wrapKey, info!.username, 1);
      const me = await api<Me>('auth/invite/complete', {
        token,
        auth_key: await toB64(keys.authKey),
        public_key: await toB64(kp.publicKey),
        enc_private_key: await toB64(kp.encPrivateKey),
        nonce: await toB64(kp.nonce),
        code,
      });
      await setUnlocked(kp.privateKey);
      setPw('');
      setPw2('');
      onDone(me);
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : 'Something went wrong. Try again.');
      setCode('');
    } finally {
      if (keys) await wipe(keys.authKey, keys.wrapKey);
      setBusy(false);
    }
  }

  return (
    <Shell>
      {step === 'password' ? (
        <form className="form" onSubmit={toMfa}>
          <span className="stepl">Step 1 of 2</span>
          <h1>Welcome, {info.full_name}</h1>
          <p className="sub">Set your Vault password. Your username is <b className="mono">{info.username}</b>.</p>
          <Field id="np" label="New Vault password" type="password" value={pw} onChange={setPw} autoComplete="new-password" autoFocus />
          <Field id="np2" label="Type it again" type="password" value={pw2} onChange={setPw2} autoComplete="new-password" />
          <ul className="rules">
            <li className={pw.length >= 12 ? 'ok' : ''}>At least 12 characters</li>
            <li className={pw && !problems.some((p) => p.includes('username') || p.includes('company')) ? 'ok' : ''}>
              Not your username or the company name
            </li>
            <li className={pw && pw === pw2 ? 'ok' : ''}>Both entries match</li>
          </ul>
          <p className="hint">This password unlocks your keys in this browser and never goes to the server. Nobody can reset it for you without the recovery process, so choose one you will remember.</p>
          <Err text={err} />
          <button className="btn pri wide" disabled={busy}>Continue</button>
        </form>
      ) : (
        <form className="form" onSubmit={finish}>
          <span className="stepl">Step 2 of 2</span>
          <h1>Set up 2FA</h1>
          <p className="sub">2FA is required. Scan this code with Google Authenticator, Microsoft Authenticator or a similar app.</p>
          <div className="qr-row">
            {qr && <img className="qr" src={qr} alt="QR code for your authenticator app" width={120} height={120} />}
            <p className="hint">Can't scan? Type this key into the app:<br /><code className="mono key">{secret}</code></p>
          </div>
          <Field id="otp" label="6-digit code from the app" value={code} onChange={(v) => setCode(v.replace(/\D/g, ''))}
            inputMode="numeric" maxLength={6} autoComplete="one-time-code" autoFocus />
          <Err text={err} />
          <button className="btn pri wide" disabled={busy}>{busy ? 'Creating your keys…' : 'Finish setup'}</button>
          <button type="button" className="btn ghost wide" onClick={() => { setStep('password'); setErr(null); }} disabled={busy}>
            Back
          </button>
        </form>
      )}
    </Shell>
  );
}
