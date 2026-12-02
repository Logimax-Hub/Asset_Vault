import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, type Me } from '../api';
import {
  deriveKeys, fingerprint, fromB64, passwordProblems, rewrapPrivateKey, toB64, unwrapPrivateKey, wipe,
  WrongPasswordError,
} from '../crypto/vaultCrypto';
import { setUnlocked } from '../keys';
import { Card, Chip, Err, Field, fmtDate, PageHead, toast } from '../ui';

/**
 * The person's own account, and the Vault password change (Design section 9A).
 * The browser re-locks the same private key with the new password; the password itself never leaves it.
 */
export function AccountPage({ me, onMe, forced }: { me: Me; onMe: (me: Me) => void; forced?: boolean }) {
  const [fp, setFp] = useState('');
  useEffect(() => { void fromB64(me.keys.public_key).then(fingerprint).then(setFp); }, [me]);
  const pw = me.password;
  return (
    <>
      <PageHead title={forced ? 'Change your Vault password' : 'My account'}
        sub={forced ? 'Your Vault password is due for a change. Change it to go on.' : 'Your sign-in details and your Vault password.'} />
      {forced && <p className="note warn">The Vault asks for a new password every {pw.rotation_days} days. Nothing else is available until it is changed.</p>}
      <div className="grid">
        <ChangePassword me={me} onMe={onMe} />
        {!forced && (
          <Card title="Your account">
            <dl className="dl one">
              <div><dt>Name</dt><dd>{me.full_name}</dd></div>
              <div><dt>Username</dt><dd className="mono">{me.username}</dd></div>
              <div><dt>Role</dt><dd>{me.role_label}</dd></div>
              <div><dt>2FA</dt><dd><Chip kind="good">On{me.mfa_enabled_at ? ` since ${fmtDate(me.mfa_enabled_at)}` : ''}</Chip></dd></div>
              <div><dt>Vault password</dt><dd>{pw.expires_on ? <>Change by {fmtDate(pw.expires_on)} {pw.remind && <Chip kind="warn">{pw.days_left} days left</Chip>}</> : 'No change date'}</dd></div>
              <div><dt>Public key fingerprint</dt><dd className="mono">{fp || '…'}</dd></div>
            </dl>
            <p className="hint">Lost your phone or forgot your password? A Vault admin starts recovery, and 2 of the 3 key holders approve it.</p>
          </Card>
        )}
      </div>
    </>
  );
}

function ChangePassword({ me, onMe }: { me: Me; onMe: (me: Me) => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const min = me.password.min_length;
  const problems = passwordProblems(next, me.username, min);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!current) return setErr('Enter your current Vault password.');
    if (problems.length) return setErr(problems[0] ?? null);
    if (next !== again) return setErr('The two new passwords are different.');
    if (next === current) return setErr('Choose a new password, not the one you use now.');
    if (!/^\d{6}$/.test(code)) return setErr('Enter the 6-digit code from your authenticator app.');
    setBusy(true);
    const k = me.keys;
    const params = { salt: await fromB64(k.salt), ops: k.ops, mem: k.mem };
    let priv: Uint8Array | null = null;
    const held: Uint8Array[] = [];
    try {
      const old = await deriveKeys(current, params);
      held.push(old.authKey, old.wrapKey);
      // Checks the current password here first: the private key only opens with the right one.
      priv = await unwrapPrivateKey(await fromB64(k.enc_private_key), await fromB64(k.nonce), old.wrapKey, me.username, k.key_version);
      const fresh = await deriveKeys(next, params);
      held.push(fresh.authKey, fresh.wrapKey);
      const re = await rewrapPrivateKey(priv, fresh.wrapKey, me.username, k.key_version);
      const updated = await api<Me>('auth/password', {
        current_auth_key: await toB64(old.authKey),
        new_auth_key: await toB64(fresh.authKey),
        enc_private_key: await toB64(re.encPrivateKey),
        nonce: await toB64(re.nonce),
        code,
      }, { quiet: true });
      await setUnlocked(priv);
      priv = null; // now owned by keys.ts
      setCurrent(''); setNext(''); setAgain(''); setCode('');
      toast('Vault password changed. Other devices were signed out.');
      onMe(updated);
    } catch (ex) {
      setCode('');
      if (ex instanceof WrongPasswordError) setErr('Your current Vault password is not right.');
      else setErr(ex instanceof ApiError ? ex.message : 'Something went wrong. Try again.');
    } finally {
      await wipe(...held);
      if (priv) await wipe(priv);
      setBusy(false);
    }
  }

  return (
    <Card title="Change your Vault password">
      <form className="form" onSubmit={submit}>
        <Field id="cp-cur" label="Current Vault password" type="password" value={current} onChange={setCurrent} autoComplete="current-password" />
        <Field id="cp-new" label="New Vault password" type="password" value={next} onChange={setNext} autoComplete="new-password" />
        <ul className="rules" aria-live="polite">
          <li className={next.length >= min ? 'ok' : ''}>At least {min} characters</li>
          <li className={next && !problems.some((p) => p.includes('username') || p.includes('company')) ? 'ok' : ''}>Not your username or the company name</li>
          <li className={next && !problems.some((p) => p.includes('common')) ? 'ok' : ''}>Not a common password</li>
          <li>Not one of your recent passwords (checked by the Vault)</li>
        </ul>
        <Field id="cp-again" label="Type the new password again" type="password" value={again} onChange={setAgain} autoComplete="new-password" />
        <Field id="cp-code" label="2FA code" value={code} onChange={(v) => setCode(v.replace(/\D/g, ''))} inputMode="numeric" maxLength={6} autoComplete="one-time-code" />
        <Err text={err} />
        <button className="btn pri" disabled={busy}>{busy ? 'Changing…' : 'Change password'}</button>
        <p className="hint">Your browser re-locks your keys with the new password. The password never goes to the server, and nothing else has to be re-encrypted.</p>
      </form>
    </Card>
  );
}
