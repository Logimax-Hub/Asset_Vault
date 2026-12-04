/**
 * One asset (prototype: assetView): its details, repeating rows and logins, with Edit, Archive and Reveal.
 *
 * Reveal asks for a fresh 2FA code and a reason. The server answers with this person's sealed copy of the item
 * key and the encrypted fields; only this browser opens them. The plain text hides itself after the time set in
 * Settings, and is never stored anywhere.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { api, type Me } from '../../api';
import { decryptField, fromB64, wipe } from '../../crypto/vaultCrypto';
import { openItemKey } from '../../keys';
import { href } from '../../route';
import { Card, Chip, Err, Field, fmtDateTime, Modal, PageHead, toast, useAction, useLoad } from '../../ui';
import { SECRET_TYPES } from '../masters/types';
import { expiry, ownerName, show, type AssetDetail, type LoginInfo } from './types';

interface RevealAnswer {
  uid: string; key_version: number; sealed_key: string; hide_seconds: number;
  fields: { key: string; label: string; nonce: string; ct: string }[];
}

export function AssetPage({ me, assetId }: { me: Me; assetId: number }) {
  const { data: a, err, reload } = useLoad(() => api<AssetDetail>(`assets/${assetId}`), [assetId]);
  const [reveal, setReveal] = useState<LoginInfo | null>(null);
  const [archive, setArchive] = useState(false);
  if (err) return <p className="note bad">{err}</p>;
  if (!a) return <p className="muted">Loading…</p>;

  const t = a.template;
  const loginSection = t.sections.find((s) => s.holds_logins);
  const loginCols = (loginSection?.fields ?? []).filter((f) => f.active || a.login_list.some((l) => f.key! in l.values));

  return (
    <>
      <PageHead title={a.name}
        crumb={<><a href={href('list')}>Assets</a> / <a href={href('list', a.category.key)}>{a.category.name}</a> / {a.name}</>}
        sub={<>{ownerName(a)} · {a.category.name} · {a.committee ? `looked after by ${a.committee}` : 'no committee set'}
          {a.status === 'archived' && <> · <Chip kind="warn">Archived</Chip></>}</>}
        actions={<>
          {a.can_archive && <button type="button" className="btn" onClick={() => setArchive(true)}>Archive</button>}
          {a.can_edit && <a className="btn pri" href={href('item', String(a.id), 'edit')}>Edit</a>}
        </>} />
      {a.status === 'archived' && (
        <p className="banner warn"><span>Archived {a.archived_at ? fmtDateTime(a.archived_at) : ''} by {a.archived_by ?? '—'}: {a.archive_reason}</span></p>
      )}

      {t.sections.filter((s) => !s.holds_logins).map((s) => s.repeatable ? (
        <Card key={s.key} title={s.title} count={(a.rows[s.key!] ?? []).length} flush>
          {(a.rows[s.key!] ?? []).length ? (
            <div className="tw"><table>
              <thead><tr>{s.fields.map((f) => <th key={f.key}>{f.label}</th>)}</tr></thead>
              <tbody>{a.rows[s.key!]!.map((r, i) => (
                <tr key={i}>{s.fields.map((f) => <td key={f.key}>{show(f, r[f.key!])}</td>)}</tr>
              ))}</tbody>
            </table></div>
          ) : <p className="empty" style={{ padding: '0 18px 14px' }}>None added.</p>}
        </Card>
      ) : (
        <Card key={s.key} title={s.title}>
          <div className="fgrid">
            {s.fields.filter((f) => !SECRET_TYPES.has(f.type) && (f.active || a.values[s.key!]?.[f.key!] !== undefined)).map((f) => {
              const v = a.values[s.key!]?.[f.key!];
              const e = f.track_expiry && typeof v === 'string' ? expiry(v) : null;
              return (
                <div key={f.key} className="fld"><span>{f.label}</span>
                  <b>{f.type === 'url' && typeof v === 'string'
                    ? <a href={v} target="_blank" rel="noopener noreferrer">{v}</a> : show(f, v)}</b>
                  {e && <Chip kind={e.kind}>{e.text}</Chip>}
                </div>
              );
            })}
          </div>
        </Card>
      ))}

      {loginSection && (
        <Card title={loginSection.title} count={a.login_list.length} flush>
          {a.login_list.length ? (
            <div className="tw"><table>
              <thead><tr>
                {loginCols.map((f) => <th key={f.key}>{f.label}{SECRET_TYPES.has(f.type) ? ' 🔒' : ''}</th>)}
                <th>Your access</th><th className="r">Actions</th>
              </tr></thead>
              <tbody>{a.login_list.map((l) => (
                <tr key={l.id}>
                  {loginCols.map((f, i) => (
                    <td key={f.key}>
                      {SECRET_TYPES.has(f.type)
                        ? (l.secret_fields.includes(f.key!) ? (l.i_hold ? '••••••••' : 'Locked') : '—')
                        : <>{i === 0 ? <b>{show(f, l.values[f.key!])}</b> : show(f, l.values[f.key!])}
                          {i === 0 && l.privileged && <> <Chip kind="warn">Privileged</Chip></>}</>}
                    </td>
                  ))}
                  <td>{me.super ? 'Super admin' : l.i_hold ? 'Custodian' : 'None'}
                    <span className="tsub">Locked to {l.holders} {l.holders === 1 ? 'person' : 'people'}
                      {l.password_changed_at ? ` · changed ${fmtDateTime(l.password_changed_at)}` : ''}</span></td>
                  <td className="r">
                    {l.can_reveal
                      ? <button type="button" className="btn sm" onClick={() => setReveal(l)}>Reveal</button>
                      : <span className="muted">{l.secret_fields.length ? (l.i_hold ? "Your role can't reveal" : 'Locked') : 'No secret saved'}</span>}
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <p className="empty" style={{ padding: '0 18px 14px' }}>No logins yet.</p>}
        </Card>
      )}

      <p className="hint">
        Access type: {t.access_type}. When someone's access ends: {t.exit_steps.join('; ')}.
        {' '}Added {fmtDateTime(a.created_at)} by {a.created_by ?? '—'} · last changed {fmtDateTime(a.updated_at)} by {a.updated_by ?? '—'}.
      </p>

      {reveal && <RevealModal login={reveal} assetName={a.name} onClose={() => setReveal(null)} />}
      {archive && <ArchiveModal asset={a} onClose={() => setArchive(false)} onDone={() => { setArchive(false); reload(); }} />}
    </>
  );
}

function RevealModal({ login, assetName, onClose }: { login: LoginInfo; assetName: string; onClose: () => void }) {
  const [code, setCode] = useState('');
  const [reason, setReason] = useState('');
  const [plain, setPlain] = useState<{ label: string; value: string }[] | null>(null);
  const [left, setLeft] = useState(0);
  const act = useAction();

  useEffect(() => {
    if (!plain) return;
    const timer = window.setInterval(() => setLeft((n) => {
      if (n <= 1) {
        window.clearInterval(timer);
        setPlain(null);
        navigator.clipboard?.writeText('').catch(() => undefined); // clears the clipboard where the browser allows it
        onClose();
        return 0;
      }
      return n - 1;
    }), 1000);
    return () => window.clearInterval(timer);
  }, [plain, onClose]);

  useEffect(() => () => setPlain(null), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    await act.run(async () => {
      const r = await api<RevealAnswer>(`assets/logins/${login.id}/reveal`, { code: code.trim(), reason: reason.trim() });
      const item = await openItemKey(await fromB64(r.sealed_key));
      try {
        const out = [];
        for (const f of r.fields) {
          out.push({ label: f.label, value: await decryptField(item, r.uid, f.key, r.key_version, await fromB64(f.nonce), await fromB64(f.ct)) });
        }
        setPlain(out);
        setLeft(r.hide_seconds);
      } finally {
        await wipe(item);
      }
    });
  }

  return (
    <Modal title={`Reveal: ${login.label}`} onClose={() => { setPlain(null); onClose(); }}
      sub={plain ? `Hides in ${left} s.` : `${assetName}. Every reveal is in the audit log with your reason.`}>
      {plain ? (
        <div className="form">
          {plain.map((p) => (
            <div key={p.label} className="fld"><span>{p.label}</span>
              <div className="acts">
                <code className="key mono">{p.value}</code>
                <button type="button" className="btn sm" onClick={() => {
                  navigator.clipboard?.writeText(p.value).then(() => toast('Copied. The clipboard is cleared when this hides.'))
                    .catch(() => toast('Copy is blocked by the browser.'));
                }}>Copy</button>
              </div>
            </div>
          ))}
          <div className="mf"><button type="button" className="btn pri" onClick={() => { setPlain(null); onClose(); }}>Hide now</button></div>
        </div>
      ) : (
        <form className="form" onSubmit={submit}>
          {login.privileged && <p className="note warn">Privileged login. The ISO manager is told when you reveal it.</p>}
          <Field id="rv-reason" label="Reason" value={reason} onChange={setReason} maxLength={300} autoFocus
            placeholder="e.g. Client asked to reset a user" />
          <Field id="rv-code" label="2FA code" value={code} onChange={setCode} inputMode="numeric" maxLength={6}
            autoComplete="one-time-code" />
          <Err text={act.err} />
          <div className="mf">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn pri" disabled={act.busy || code.trim().length !== 6 || reason.trim().length < 5}>
              {act.busy ? 'Opening…' : 'Reveal'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function ArchiveModal({ asset, onClose, onDone }: { asset: AssetDetail; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const act = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (await act.run(() => api(`assets/${asset.id}/archive`, { reason: reason.trim() }))) {
      toast('Archived. It stays in the audit log.');
      onDone();
    }
  }
  return (
    <Modal title={`Archive ${asset.name}`} onClose={onClose}
      sub="Retire an asset that is no longer used. It can't be changed afterwards, and it stays in the audit log.">
      <form className="form" onSubmit={submit}>
        <Field id="ar-reason" label="Reason" value={reason} onChange={setReason} maxLength={300} autoFocus
          placeholder="e.g. Client stopped using the product" />
        <Err text={act.err} />
        <div className="mf">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn dng" disabled={act.busy || reason.trim().length < 3}>Archive</button>
        </div>
      </form>
    </Modal>
  );
}
