import { useState, type FormEvent } from 'react';
import { api } from '../../api';
import { Card, Check, Chip, Err, Field, Select, fmtDate, todayIso, toast, useAction, useLoad } from '../../ui';

// ---------- committees ----------

interface Member { username: string; full_name: string; nda_signed_on: string | null; active: boolean }
interface Committee { id: number; name: string; scope_note: string; active: boolean; categories: string[]; members: Member[] }
interface CommitteesData { committees: Committee[]; candidates: { username: string; full_name: string }[]; min_members: number }

export function CommitteesTab() {
  const { data, setData, err } = useLoad(() => api<CommitteesData>('masters/committees'));
  const act = useAction();
  const [name, setName] = useState('');
  const [note, setNote] = useState('');

  const call = async (path: string, body: unknown, done?: string) => {
    const box: { d: CommitteesData | null } = { d: null };
    const ok = await act.run(async () => { box.d = await api<CommitteesData>(path, body); });
    if (ok && box.d) { setData(box.d); if (done) toast(done); }
    return ok;
  };

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await call('masters/committees', { name, scope_note: note }, 'Committee added. Add at least 2 members.')) {
      setName(''); setNote('');
    }
  }

  if (err) return <Err text={err} />;
  if (!data) return <p className="hint">Loading…</p>;
  return (
    <>
      <p className="hint">A committee is 2 to 3 custodians with a signed NDA. They reveal every login of the assets they look after, approve access, and close exit tasks. Only people with the Committee member role can join; set the role in People.</p>
      <Err text={act.err} />
      <div className="grid">
        {data.committees.map((c) => (
          <CommitteeCard key={c.id} c={c} data={data} busy={act.busy} call={call} />
        ))}
        <Card title="+ Add committee">
          <form className="form" onSubmit={add}>
            <Field id="cm-new" label="Name" value={name} onChange={setName} maxLength={80} placeholder="e.g. Client portals committee" />
            <Field id="cm-new-note" label="What it looks after" value={note} onChange={setNote} maxLength={200} placeholder="e.g. All client assets" />
            <div><button className="btn pri" disabled={act.busy || !name.trim()}>Add committee</button></div>
          </form>
        </Card>
      </div>
    </>
  );
}

function CommitteeCard({ c, data, busy, call }: {
  c: Committee; data: CommitteesData; busy: boolean;
  call: (path: string, body: unknown, done?: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(c.name);
  const [note, setNote] = useState(c.scope_note);
  const [ndaFor, setNdaFor] = useState<string | null>(null);
  const [ndaDate, setNdaDate] = useState(todayIso());
  const short = c.members.length < data.min_members;
  const candidates = data.candidates.filter((p) => !c.members.some((m) => m.username === p.username));

  return (
    <Card title={<>{c.name}{!c.active && <Chip>Switched off</Chip>}</>} count={c.members.length}
      actions={<button type="button" className="btn sm ghost" onClick={() => setEditing(!editing)}>{editing ? 'Close' : 'Edit'}</button>}>
      {editing ? (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await call(`masters/committees/${c.id}`, { name, scope_note: note, active: c.active }, 'Saved.')) setEditing(false);
        }}>
          <Field id={`cm-n-${c.id}`} label="Name" value={name} onChange={setName} maxLength={80} />
          <Field id={`cm-s-${c.id}`} label="What it looks after" value={note} onChange={setNote} maxLength={200} />
          <div className="acts">
            <button className="btn sm pri" disabled={busy}>Save</button>
            <button type="button" className="btn sm" disabled={busy}
              onClick={() => void call(`masters/committees/${c.id}`, { name: c.name, scope_note: c.scope_note, active: !c.active },
                c.active ? 'Committee switched off.' : 'Committee switched on.')}>
              {c.active ? 'Switch off' : 'Switch on'}
            </button>
          </div>
        </form>
      ) : (
        <p className="sub">{c.scope_note || 'No description.'}{c.categories.length > 0 && <> Looks after: {c.categories.join(', ')}.</>}</p>
      )}
      {short && <p className="note warn">Needs at least {data.min_members} members.</p>}
      <div className="list">
        {c.members.length === 0 && <p className="empty">No members yet.</p>}
        {c.members.map((m) => (
          <div className="li" key={m.username}>
            <span>
              <b>{m.full_name}</b>
              <small>{m.nda_signed_on ? `NDA signed ${fmtDate(m.nda_signed_on)}` : 'NDA not recorded'}{!m.active && ' · cannot sign in'}</small>
            </span>
            <span className="acts">
              {m.nda_signed_on ? <Chip kind="good">NDA</Chip> : (
                <button type="button" className="btn sm" onClick={() => { setNdaFor(m.username); setNdaDate(todayIso()); }}>Record NDA</button>
              )}
              <button type="button" className="btn sm ghost dng" disabled={busy || c.members.length <= data.min_members}
                title={c.members.length <= data.min_members ? `A committee needs at least ${data.min_members} members` : undefined}
                onClick={() => void call(`masters/committees/${c.id}/members/${encodeURIComponent(m.username)}/remove`, {}, 'Removed.')}>
                Remove
              </button>
            </span>
            {ndaFor === m.username && (
              <form className="form row" style={{ width: '100%' }} onSubmit={async (e) => {
                e.preventDefault();
                if (await call(`masters/committees/${c.id}/members/${encodeURIComponent(m.username)}/nda`, { signed_on: ndaDate }, 'NDA recorded.')) setNdaFor(null);
              }}>
                <Field id={`nda-${c.id}-${m.username}`} label="NDA signed on" type="date" value={ndaDate} onChange={setNdaDate} />
                <button className="btn sm pri" disabled={busy}>Save</button>
                <button type="button" className="btn sm" onClick={() => setNdaFor(null)}>Cancel</button>
              </form>
            )}
          </div>
        ))}
      </div>
      {candidates.length > 0 ? (
        <Select id={`cm-add-${c.id}`} label="Add member" value="" placeholder="Choose a person…"
          options={candidates.map((p) => ({ value: p.username, label: p.full_name }))}
          onChange={(v) => { if (v) void call(`masters/committees/${c.id}/members`, { username: v }, 'Added. Record the signed NDA next.'); }} />
      ) : <p className="hint">Nobody else can join: only active Committee members who are not in a team.</p>}
    </Card>
  );
}

// ---------- teams ----------

interface Team {
  id: number; name: string; description: string; active: boolean;
  members: { username: string; full_name: string; active: boolean }[]; default_logins: string[];
}

export function TeamsTab() {
  const { data, setData, err } = useLoad(() => api<{ teams: Team[] }>('masters/teams'));
  const act = useAction();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const call = async (path: string, body: unknown, done?: string) => {
    const box: { d: { teams: Team[] } | null } = { d: null };
    const ok = await act.run(async () => { box.d = await api<{ teams: Team[] }>(path, body); });
    if (ok && box.d) { setData(box.d); if (done) toast(done); }
    return ok;
  };

  if (err) return <Err text={err} />;
  if (!data) return <p className="hint">Loading…</p>;
  return (
    <>
      <p className="hint">Teams group Users (Support, Implementation, Development). A category can give a team default access to one login, for example Support → Support login. Each grant still goes to ISO. People join a team on their own page in People.</p>
      <Err text={act.err} />
      <div className="grid">
        {data.teams.map((t) => <TeamCard key={t.id} t={t} busy={act.busy} call={call} />)}
        <Card title="+ Add team">
          <form className="form" onSubmit={async (e) => {
            e.preventDefault();
            if (await call('masters/teams', { name, description: desc }, 'Team added.')) { setName(''); setDesc(''); }
          }}>
            <Field id="tm-new" label="Name" value={name} onChange={setName} maxLength={80} />
            <Field id="tm-new-d" label="Description (optional)" value={desc} onChange={setDesc} maxLength={200} />
            <div><button className="btn pri" disabled={act.busy || !name.trim()}>Add team</button></div>
          </form>
        </Card>
      </div>
    </>
  );
}

function TeamCard({ t, busy, call }: { t: Team; busy: boolean; call: (p: string, b: unknown, d?: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(t.name);
  const [desc, setDesc] = useState(t.description);
  return (
    <Card title={<>{t.name}{!t.active && <Chip>Switched off</Chip>}</>} count={t.members.length}
      actions={<button type="button" className="btn sm ghost" onClick={() => setEditing(!editing)}>{editing ? 'Close' : 'Edit'}</button>}>
      {editing ? (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await call(`masters/teams/${t.id}`, { name, description: desc, active: t.active }, 'Saved.')) setEditing(false);
        }}>
          <Field id={`tm-n-${t.id}`} label="Name" value={name} onChange={setName} maxLength={80} />
          <Field id={`tm-d-${t.id}`} label="Description" value={desc} onChange={setDesc} maxLength={200} />
          <div className="acts">
            <button className="btn sm pri" disabled={busy}>Save</button>
            <button type="button" className="btn sm" disabled={busy}
              onClick={() => void call(`masters/teams/${t.id}`, { name: t.name, description: t.description, active: !t.active },
                t.active ? 'Team switched off.' : 'Team switched on.')}>
              {t.active ? 'Switch off' : 'Switch on'}
            </button>
          </div>
        </form>
      ) : t.description && <p className="sub">{t.description}</p>}
      <div className="chips">
        {t.members.length === 0 ? <span className="muted">No members yet.</span> :
          t.members.map((m) => <Chip key={m.username}>{m.full_name}{!m.active && ' (left)'}</Chip>)}
      </div>
      {t.default_logins.length > 0 && <p className="hint">Default access: {t.default_logins.join(', ')}.</p>}
    </Card>
  );
}

// ---------- option lists ----------

interface OptList { key: string; name: string; used_by_fields: number; values: { id: number; value: string; active: boolean }[] }

export function OptionsTab() {
  const { data, setData, err } = useLoad(() => api<{ lists: OptList[] }>('masters/options'));
  const act = useAction();
  const [name, setName] = useState('');
  const call = async (path: string, body: unknown, done?: string) => {
    const box: { d: { lists: OptList[] } | null } = { d: null };
    const ok = await act.run(async () => { box.d = await api<{ lists: OptList[] }>(path, body); });
    if (ok && box.d) { setData(box.d); if (done) toast(done); }
    return ok;
  };

  if (err) return <Err text={err} />;
  if (!data) return <p className="hint">Loading…</p>;
  return (
    <>
      <p className="hint">The values in drop-down fields. Values can be switched off or moved, not renamed or deleted, because assets keep the text they were saved with.</p>
      <Err text={act.err} />
      <div className="grid">
        {data.lists.map((l) => <OptionCard key={l.key} l={l} busy={act.busy} call={call} />)}
        <Card title="+ Add list">
          <form className="form" onSubmit={async (e) => {
            e.preventDefault();
            if (await call('masters/options', { name }, 'List added.')) setName('');
          }}>
            <Field id="ol-new" label="List name" value={name} onChange={setName} maxLength={80} placeholder="e.g. Hosting plan" />
            <div><button className="btn pri" disabled={act.busy || !name.trim()}>Add list</button></div>
          </form>
        </Card>
      </div>
    </>
  );
}

function OptionCard({ l, busy, call }: { l: OptList; busy: boolean; call: (p: string, b: unknown, d?: string) => Promise<boolean> }) {
  const [value, setValue] = useState('');
  const [showOff, setShowOff] = useState(false);
  const shown = l.values.filter((v) => v.active || showOff);
  const offCount = l.values.length - l.values.filter((v) => v.active).length;
  return (
    <Card title={l.name} count={l.values.filter((v) => v.active).length}>
      <p className="hint">Used by {l.used_by_fields} field{l.used_by_fields === 1 ? '' : 's'}.</p>
      <div className="list">
        {shown.map((v) => {
          const i = l.values.indexOf(v);
          return (
            <div className="li" key={v.id}>
              <span className={v.active ? '' : 'muted'}>{v.value}{!v.active && ' (switched off)'}</span>
              <span className="nowrap">
                <button type="button" className="btn sm ghost" aria-label={`Move ${v.value} up`} disabled={busy || i === 0}
                  onClick={() => void call(`masters/options/values/${v.id}`, { move: -1 })}>↑</button>
                <button type="button" className="btn sm ghost" aria-label={`Move ${v.value} down`} disabled={busy || i === l.values.length - 1}
                  onClick={() => void call(`masters/options/values/${v.id}`, { move: 1 })}>↓</button>
                <button type="button" className={`btn sm ghost${v.active ? ' dng' : ''}`} disabled={busy}
                  onClick={() => void call(`masters/options/values/${v.id}`, { active: !v.active })}>
                  {v.active ? 'Switch off' : 'Switch on'}
                </button>
              </span>
            </div>
          );
        })}
        {shown.length === 0 && <p className="empty">No values yet.</p>}
      </div>
      {offCount > 0 && <Check id={`ol-off-${l.key}`} label={`Show ${offCount} switched-off value${offCount === 1 ? '' : 's'}`} checked={showOff} onChange={setShowOff} />}
      <form className="form row" onSubmit={async (e) => {
        e.preventDefault();
        if (await call(`masters/options/${l.key}/values`, { value })) setValue('');
      }}>
        <input className="in" id={`ol-v-${l.key}`} aria-label={`New value for ${l.name}`} placeholder="New value"
          value={value} maxLength={80} onChange={(e) => setValue(e.target.value)} />
        <button className="btn sm" disabled={busy || !value.trim()}>Add</button>
      </form>
    </Card>
  );
}
