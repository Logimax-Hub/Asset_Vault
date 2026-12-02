import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, type Me, type PeopleOptions, type PersonDetail, type PersonRow, type Scope } from '../api';

/** A Super admin's account can be changed only by a Super admin (CR-1). */
const mayChange = (me: Me, p: PersonRow) => !p.super || me.super;
import { fingerprint, fromB64 } from '../crypto/vaultCrypto';
import { go, href } from '../route';
import {
  Card, Check, Chip, Err, Field, fmtDate, fmtDateTime, Modal, PageHead, Select, toast, todayIso, useAction, useLoad,
} from '../ui';

const STATUS_KIND: Record<PersonRow['status'], 'good' | 'warn' | 'bad' | undefined> = {
  active: 'good', invited: 'warn', locked: 'bad', ended: undefined, inactive: undefined,
};

export const StatusChip = ({ p }: { p: PersonRow }) => <Chip kind={STATUS_KIND[p.status]}>{p.status_label}</Chip>;

// ---------- list ----------

export function PeoplePage({ me }: { me: Me }) {
  const admin = me.can.includes('people.manage');
  const canLeave = me.can.includes('people.deactivate');
  const { data, err, reload } = useLoad(() => api<{ people: PersonRow[] }>('people/'), []);
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'current' | 'invited' | 'left' | 'all'>('current');
  const [form, setForm] = useState<{ username?: string } | null>(null);
  const [leaver, setLeaver] = useState<PersonRow | null>(null);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.people ?? []).filter((p) => {
      if (show === 'current' && p.status === 'inactive') return false;
      if (show === 'invited' && p.status !== 'invited') return false;
      if (show === 'left' && p.status !== 'inactive') return false;
      return !t || [p.full_name, p.username, p.email, p.title, ...p.groups].some((x) => x.toLowerCase().includes(t));
    });
  }, [data, q, show]);

  return (
    <>
      <PageHead title="People & leavers"
        sub={admin
          ? 'Add Vault users, set their role and scope, and mark leavers inactive. Marking someone inactive ends their Vault access at once, on every device.'
          : 'Who has a Vault account, their role and their groups.'}
        actions={admin && <button type="button" className="btn pri" onClick={() => setForm({})}>+ Add user</button>} />
      <div className="acts">
        <input className="in" style={{ flex: '1 1 240px' }} placeholder="Search name, username, team…" value={q}
          onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
        <Select id="pf" value={show} onChange={(v) => setShow(v as typeof show)} placeholder={undefined}
          options={[{ value: 'current', label: 'Current' }, { value: 'invited', label: 'Invite not used yet' },
            { value: 'left', label: 'Left' }, { value: 'all', label: 'Everyone' }]} />
      </div>
      {err && <p className="note bad">{err}</p>}
      <Card flush>
        <div className="tw">
          <table>
            <thead><tr><th>Person</th><th>Role</th><th>Teams / committees</th><th>Status</th><th>Last sign-in</th><th className="r">Actions</th></tr></thead>
            <tbody>
              {!data && <tr><td colSpan={6} className="muted">Loading…</td></tr>}
              {data && !rows.length && <tr><td colSpan={6} className="muted">Nobody matches.</td></tr>}
              {rows.map((p) => (
                <tr key={p.username}>
                  <td><a href={href('people', p.username)}><b>{p.full_name}</b></a><span className="tsub">{p.title || p.username}</span></td>
                  <td>{p.role_label}</td>
                  <td>{p.groups.length ? p.groups.join(', ') : <span className="muted">—</span>}</td>
                  <td><StatusChip p={p} /></td>
                  <td className="nowrap">{p.last_login ? fmtDateTime(p.last_login) : <span className="muted">Never</span>}</td>
                  <td className="r nowrap">
                    <a className="btn sm" href={href('people', p.username)}>Open</a>
                    {admin && p.status !== 'inactive' && mayChange(me, p) && <> <button type="button" className="btn sm" onClick={() => setForm({ username: p.username })}>Edit</button></>}
                    {canLeave && p.status !== 'inactive' && p.username !== me.username && mayChange(me, p) && <> <button type="button" className="btn sm dng" onClick={() => setLeaver(p)}>Mark inactive</button></>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {form && (
        <UserForm username={form.username} onClose={() => setForm(null)}
          onSaved={(p, isNew) => { setForm(null); reload(); toast(isNew ? `${p.full_name} created. Invite sent.` : 'Saved.'); if (isNew) go('people', p.username); }} />
      )}
      {leaver && <LeaverForm person={leaver} onClose={() => setLeaver(null)} onDone={() => { setLeaver(null); reload(); }} />}
    </>
  );
}

// ---------- one person ----------

export function PersonPage({ me, username }: { me: Me; username: string }) {
  const manage = me.can.includes('people.manage');
  const canLeave = me.can.includes('people.deactivate');
  const { data: p, setData, err } = useLoad(() => api<PersonDetail>(`people/${encodeURIComponent(username)}`), [username]);
  const [fp, setFp] = useState('');
  const [edit, setEdit] = useState(false);
  const [leaver, setLeaver] = useState(false);
  const act = useAction();

  useEffect(() => {
    setFp('');
    if (p?.public_key) void fromB64(p.public_key).then(fingerprint).then(setFp);
  }, [p?.public_key]);

  const crumb = <><a href={href('people')}>People & leavers</a> / {p?.full_name ?? username}</>;
  if (err) return <><PageHead crumb={crumb} title="Person" /><p className="note bad">{err}</p></>;
  if (!p) return <><PageHead crumb={crumb} title="…" /><p className="hint">Loading…</p></>;

  const post = (path: string, msg: string) => act.run(async () => {
    setData(await api<PersonDetail>(`people/${encodeURIComponent(p.username)}/${path}`, {}));
    toast(msg);
  });
  const scoped = !p.super;
  const admin = manage && mayChange(me, p);

  return (
    <>
      <PageHead crumb={crumb} title={p.full_name} sub={`${p.title || p.role_label}${p.status === 'inactive' && p.left_reason ? ` · ${p.left_reason}` : ''}`}
        actions={<StatusChip p={p} />} />
      <Err text={act.err} />
      {p.warnings?.map((w) => <p key={w} className="note warn">{w}</p>)}
      <Card title="Role and scope" actions={admin && p.status !== 'inactive' && <>
        <button type="button" className="btn sm" onClick={() => setEdit(true)}>Edit role and scope</button>
        {p.status === 'invited' && <button type="button" className="btn sm" disabled={act.busy} onClick={() => void post('invite', 'A new invite was sent. The old link no longer works.')}>Send a new invite</button>}
        {p.status === 'locked' && <button type="button" className="btn sm" disabled={act.busy} onClick={() => void post('unlock', 'Unlocked.')}>Unlock</button>}
      </>}>
        <dl className="dl">
          <div><dt>Role</dt><dd>{p.role_label}</dd></div>
          <div><dt>Username</dt><dd className="mono">{p.username}</dd></div>
          <div><dt>Company email</dt><dd>{p.email}</dd></div>
          {p.groups.length > 0 && <div><dt>{p.committees.length ? 'Committees' : 'Teams'}</dt><dd>{p.groups.join(', ')}</dd></div>}
          {p.committees.length > 0 && (
            <div><dt>NDA</dt><dd>{p.committees.map((c) => (
              <Chip key={c.id} kind={c.nda_signed_on ? 'good' : 'warn'}>{c.name}: {c.nda_signed_on ? `signed ${fmtDate(c.nda_signed_on)}` : 'not recorded'}</Chip>
            ))}</dd></div>
          )}
          {scoped && <div><dt>Scope</dt><dd>{p.scope_text}</dd></div>}
          {p.github_username && <div><dt>GitHub</dt><dd className="mono">{p.github_username}</dd></div>}
          <div><dt>2FA</dt><dd>{p.mfa ? <Chip kind="good">Set up {fmtDate(p.mfa_enabled_at)}</Chip> : <Chip kind="warn">Not set up yet</Chip>}</dd></div>
          {p.account_ends_on && <div><dt>Account ends</dt><dd>{fmtDate(p.account_ends_on)}</dd></div>}
          <div><dt>Created</dt><dd>{fmtDate(p.created_at)} by {p.created_by}</dd></div>
        </dl>
        {p.status === 'invited' && <p className="hint">The person must set a Vault password and set up 2FA from the invite link before they can do anything.</p>}
      </Card>
      <div className="grid">
        <Card title="Sign-in">
          <dl className="dl one">
            <div><dt>Last sign-in</dt><dd>{p.last_login ? fmtDateTime(p.last_login) : 'Never'}</dd></div>
            <div><dt>Vault password changed</dt><dd>{p.password_changed_at ? fmtDate(p.password_changed_at) : '—'}</dd></div>
            <div><dt>Change due</dt><dd>{p.password_expires_on ? fmtDate(p.password_expires_on) : '—'}</dd></div>
            {p.emergency_until && <div><dt>Emergency access</dt><dd><Chip kind="warn">Until {fmtDateTime(p.emergency_until)}</Chip></dd></div>}
          </dl>
        </Card>
        <Card title="Key">
          <dl className="dl one">
            <div><dt>Public key fingerprint</dt><dd className="mono">{p.public_key ? (fp || '…') : 'No key yet'}</dd></div>
          </dl>
          <p className="hint">Compare this with the fingerprint on the person's own Dashboard before relying on their key.</p>
        </Card>
      </div>
      <p className="hint">Logins this person can reveal, and the leaver checklist, appear here once assets are added (next slice).</p>
      {canLeave && mayChange(me, p) && p.status !== 'inactive' && p.username !== me.username && (
        <div><button type="button" className="btn dng" onClick={() => setLeaver(true)}>Mark {p.full_name} inactive</button></div>
      )}
      {edit && <UserForm username={p.username} onClose={() => setEdit(false)} onSaved={(np) => { setEdit(false); setData(np); toast('Saved.'); }} />}
      {leaver && <LeaverForm person={p} onClose={() => setLeaver(false)} onDone={(np) => { setLeaver(false); setData(np); }} />}
    </>
  );
}

// ---------- mark inactive ----------

function LeaverForm({ person, onClose, onDone }: { person: PersonRow; onClose: () => void; onDone: (p: PersonDetail) => void }) {
  const [reason, setReason] = useState('');
  const act = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    await act.run(async () => {
      const p = await api<PersonDetail>(`people/${encodeURIComponent(person.username)}/deactivate`, { reason });
      toast(`${person.full_name} is inactive. Their Vault access ended on every device.`);
      onDone(p);
    });
  }
  return (
    <Modal title={`Mark ${person.full_name} inactive`} sub="Vault access ends at once, on every device. The record and the audit trail stay." onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field id="lr" label="Reason" value={reason} onChange={setReason} placeholder="e.g. Left the company on 30 Nov" autoFocus />
        <p className="hint">They are taken off their committees. Logins they held are listed for rotation once assets are added.</p>
        <Err text={act.err} />
        <div className="mf">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn pri" disabled={act.busy}>Mark inactive</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- add / edit ----------

interface FormState {
  full_name: string; username: string; email: string; title: string; role: string; account_ends_on: string;
  teams: number[]; committees: number[]; scope: Scope; github_username: string;
}

const EMPTY: FormState = {
  full_name: '', username: '', email: '', title: '', role: 'member', account_ends_on: '', teams: [], committees: [],
  scope: { logimax: true, all_clients: true, clients: [], all_categories: true, categories: [] }, github_username: '',
};

function UserForm({ username, onClose, onSaved }: {
  username?: string; onClose: () => void; onSaved: (p: PersonDetail, isNew: boolean) => void;
}) {
  const isNew = !username;
  const opts = useLoad(() => api<PeopleOptions>('people/options'), []);
  const [f, setF] = useState<FormState | null>(isNew ? EMPTY : null);
  const act = useAction();
  const { setErr } = act;

  useEffect(() => {
    if (isNew) return;
    api<PersonDetail>(`people/${encodeURIComponent(username!)}`).then((p) => setF({
      full_name: p.full_name, username: p.username, email: p.email, title: p.title, role: p.role,
      account_ends_on: p.account_ends_on ?? '', teams: p.teams, committees: p.committees.map((c) => c.id),
      scope: p.super ? EMPTY.scope : p.scope, github_username: p.github_username,
    })).catch(() => setErr('Could not load this person. Close and try again.'));
  }, [isNew, username, setErr]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((x) => (x ? { ...x, [k]: v } : x));
  const setScope = <K extends keyof Scope>(k: K, v: Scope[K]) => setF((x) => (x ? { ...x, scope: { ...x.scope, [k]: v } } : x));
  const toggle = (list: number[], id: number, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f) return;
    await act.run(async () => {
      const body = { ...f, account_ends_on: f.account_ends_on || null };
      const p = isNew
        ? await api<PersonDetail>('people/', body)
        : await api<PersonDetail>(`people/${encodeURIComponent(username!)}`, body);
      onSaved(p, isNew);
    });
  }

  const o = opts.data;
  const role = o?.roles.find((r) => r.key === f?.role);
  const scoped = role?.scoped ?? false;
  return (
    <Modal title={isNew ? 'Add user' : `Edit ${f?.full_name ?? ''}`}
      sub={isNew ? 'Vault users are separate from PM and TS. A new user sees nothing until a custodian gives them a login and ISO approves it.'
        : 'Changes are written to the audit log. A role change signs the person out on every device.'}
      onClose={onClose}>
      {(!f || !o) ? <><Err text={act.err ?? opts.err} />{!act.err && !opts.err && <p className="hint">Loading…</p>}</> : (
        <form className="form" onSubmit={submit}>
          <div className="fgrid">
            <Field id="u-name" label="Full name *" value={f.full_name} onChange={(v) => set('full_name', v)} autoFocus />
            <Field id="u-id" label="Username *" value={f.username} onChange={(v) => set('username', v.toLowerCase())} disabled={!isNew} placeholder="e.g. anand.k" />
            <Field id="u-email" label="Company email *" type="email" value={f.email} onChange={(v) => set('email', v)} />
            <Field id="u-title" label="Designation" value={f.title} onChange={(v) => set('title', v)} />
            <Select id="u-role" label="Role *" value={f.role} onChange={(v) => set('role', v)} options={o.roles.map((r) => ({ value: r.key, label: r.label }))} />
            <Field id="u-until" label="Account ends on (optional)" type="date" value={f.account_ends_on} onChange={(v) => set('account_ends_on', v)} min={todayIso()} />
          </div>
          {role && <p className="hint">{role.hint}</p>}
          {role?.teams && (
            <fieldset className="fs"><legend>Teams</legend>
              <div className="ckrow">{o.teams.map((t) => <Check key={t.id} id={`ut-${t.id}`} label={t.name} checked={f.teams.includes(t.id)} onChange={(on) => set('teams', toggle(f.teams, t.id, on))} />)}
                {!o.teams.length && <span className="muted">No teams yet. Add them in Masters → Teams.</span>}</div>
              <p className="hint">A template can give a team default access to one login, for example Support → Support login. Each grant still goes to ISO.</p>
            </fieldset>
          )}
          {role?.committees && (
            <fieldset className="fs"><legend>Committees *</legend>
              <div className="ckrow">{o.committees.map((c) => <Check key={c.id} id={`uc-${c.id}`} label={c.name} checked={f.committees.includes(c.id)} onChange={(on) => set('committees', toggle(f.committees, c.id, on))} />)}
                {!o.committees.length && <span className="muted">No committees yet. Add them in Masters → Committees.</span>}</div>
              <p className="hint">Record the signed NDA in Masters → Committees.</p>
            </fieldset>
          )}
          {scoped && (
            <fieldset className="fs"><legend>Scope: what may be given to this person</legend>
              <div className="ckrow">
                <Check id="us-lmx" label="Logimax assets" checked={f.scope.logimax} onChange={(v) => setScope('logimax', v)} />
                <Check id="us-allc" label="All clients" checked={f.scope.all_clients} onChange={(v) => setScope('all_clients', v)} />
              </div>
              {!f.scope.all_clients && (
                <div className="ckrow">{o.clients.map((c) => <Check key={c.id} id={`usc-${c.id}`} label={c.name} checked={f.scope.clients.includes(c.id)} onChange={(on) => setScope('clients', toggle(f.scope.clients, c.id, on))} />)}
                  {!o.clients.length && <span className="muted">No clients yet. Import them in Masters → Clients.</span>}</div>
              )}
              <div className="ckrow">
                <Check id="us-allk" label="All categories" checked={f.scope.all_categories} onChange={(v) => setScope('all_categories', v)} />
                {!f.scope.all_categories && o.categories.map((c) => <Check key={c.id} id={`usk-${c.id}`} label={c.name} checked={f.scope.categories.includes(c.id)} onChange={(on) => setScope('categories', toggle(f.scope.categories, c.id, on))} />)}
              </div>
              <p className="hint">Scope is a limit, not access: each login is still given and approved. Logins outside the scope can't be given. Read-only roles usually get Logimax assets, all clients and all categories.</p>
            </fieldset>
          )}
          {role?.super && <p className="note warn">A Super admin has every permission and can reveal every password, always with 2FA, a reason and the audit log. The Super admin alert addresses are emailed.</p>}
          {role?.github && <Field id="u-gh" label="GitHub username (company account, optional)" value={f.github_username} onChange={(v) => set('github_username', v)} />}
          {isNew && <p className="note acc">An invite goes to the company email. At first sign-in the person sets a Vault password and must set up 2FA with an authenticator app. 2FA can't be skipped.</p>}
          <Err text={act.err} />
          <div className="mf">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button className="btn pri" disabled={act.busy}>{isNew ? 'Create user and send invite' : 'Save changes'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
