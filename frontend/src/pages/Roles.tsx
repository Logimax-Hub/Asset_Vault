import { useMemo, useState, type FormEvent } from 'react';
import { api, type Me } from '../api';
import { Card, Check, Chip, Err, Field, Modal, PageHead, Select, toast, useAction, useLoad } from '../ui';

interface Perm { key: string; label: string; help: string }
interface Role {
  key: string; name: string; description: string; builtin: boolean; super: boolean; active: boolean;
  permissions: string[]; people: number;
}
interface Payload {
  permissions: { group: string; items: Perm[] }[];
  super_only: { key: string; label: string }[];
  roles: Role[];
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Roles & permissions (CR-1, Design section 11). Super admin only.
 * The list of permissions comes from the code; the ticks for each role are data and are changed here.
 */
export function RolesPage({ me }: { me: Me }) {
  const { data, setData, err } = useLoad(() => api<Payload>('roles/'), []);
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const [edit, setEdit] = useState<Role | 'new' | null>(null);
  const act = useAction();

  const ticks = (r: Role) => draft[r.key] ?? r.permissions;
  const changed = useMemo(
    () => (data?.roles ?? []).filter((r) => draft[r.key] && !same(draft[r.key]!, r.permissions)),
    [data, draft],
  );

  if (err) return <><PageHead title="Roles & permissions" /><p className="note bad">{err}</p></>;
  if (!data) return <><PageHead title="Roles & permissions" /><p className="hint">Loading…</p></>;

  const toggle = (r: Role, key: string, on: boolean) => {
    const cur = ticks(r);
    setDraft({ ...draft, [r.key]: on ? [...cur, key] : cur.filter((k) => k !== key) });
  };

  async function saveAll() {
    await act.run(async () => {
      let last: Payload | null = null;
      for (const r of changed) {
        last = await api<Payload>(`roles/${r.key}`, {
          name: r.name, description: r.description, active: r.active, permissions: ticks(r),
        });
      }
      if (last) setData(last);
      setDraft({});
      toast(`Saved ${changed.length} role${changed.length === 1 ? '' : 's'}. The Super admin alert addresses were told.`);
    });
  }

  return (
    <>
      <PageHead title="Roles & permissions"
        sub="Tick what each role may do. A person sees a page only when their role has a permission for it. The Super admin column can't be changed. Every change is written to the audit log and emailed to the Super admin alert addresses."
        actions={<button type="button" className="btn pri" onClick={() => setEdit('new')}>+ Add role</button>} />
      <Err text={act.err} />
      {changed.length > 0 && (
        <p className="banner warn">
          <span>Unsaved changes in {changed.map((r) => r.name).join(', ')}.</span>
          <span className="acts">
            <button type="button" className="btn sm" disabled={act.busy} onClick={() => setDraft({})}>Undo</button>
            <button type="button" className="btn sm pri" disabled={act.busy} onClick={() => void saveAll()}>{act.busy ? 'Saving…' : 'Save changes'}</button>
          </span>
        </p>
      )}
      <Card flush>
        <div className="tw">
          <table className="mx">
            <thead>
              <tr>
                <th>Permission</th>
                {data.roles.map((r) => (
                  <th key={r.key} className="c">
                    <button type="button" className="linkish" onClick={() => setEdit(r)} title={r.description}>{r.name}</button>
                    <span className="tsub">{r.people} {r.people === 1 ? 'person' : 'people'}{!r.active && ' · off'}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.permissions.map((g) => [
                <tr key={g.group} className="grp"><td colSpan={data.roles.length + 1}><b>{g.group}</b></td></tr>,
                ...g.items.map((p) => (
                  <tr key={p.key}>
                    <td><b>{p.label}</b><span className="tsub">{p.help}</span></td>
                    {data.roles.map((r) => (
                      <td key={r.key} className="c">
                        <input type="checkbox" aria-label={`${r.name}: ${p.label}`} id={`rp-${r.key}-${p.key}`}
                          checked={r.super || ticks(r).includes(p.key)} disabled={r.super || act.busy}
                          onChange={(e) => toggle(r, p.key, e.target.checked)} />
                      </td>
                    ))}
                  </tr>
                )),
              ])}
              <tr className="grp"><td colSpan={data.roles.length + 1}><b>Super admin only (fixed)</b></td></tr>
              {data.super_only.map((p) => (
                <tr key={p.key}>
                  <td><b>Roles & permissions</b><span className="tsub">{p.label}. Never a tick box, so no role can give itself more.</span></td>
                  {data.roles.map((r) => <td key={r.key} className="c">{r.super ? <Chip kind="good">Always</Chip> : <span className="muted">—</span>}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Rules that are not settings">
        <ul className="plain">
          <li>2FA is always on for everyone, and every password reveal needs a fresh 2FA code and a reason.</li>
          <li>The audit log can't be switched off, edited or deleted.</li>
          <li>There is always at least one active Super admin. Only a Super admin gives the Super admin role or changes a Super admin's account, and nobody changes their own role.</li>
          <li>A Super admin is never a recovery key holder (decision D9).</li>
          <li>Scope (clients, categories, Logimax) still limits every role except Super admin.</li>
        </ul>
        <p className="hint">You are signed in as {me.full_name} ({me.role_label}).</p>
      </Card>
      {edit && (
        <RoleForm role={edit === 'new' ? null : edit} roles={data.roles} onClose={() => setEdit(null)}
          onSaved={(d, msg) => { setEdit(null); setData(d); setDraft({}); toast(msg); }} />
      )}
    </>
  );
}

function RoleForm({ role, roles, onClose, onSaved }: {
  role: Role | null; roles: Role[]; onClose: () => void; onSaved: (d: Payload, msg: string) => void;
}) {
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [active, setActive] = useState(role?.active ?? true);
  const [copy, setCopy] = useState('');
  const act = useAction();
  const locked = role?.super ?? false;

  async function submit(e: FormEvent) {
    e.preventDefault();
    await act.run(async () => {
      if (!role) {
        const from = roles.find((r) => r.key === copy);
        const d = await api<Payload>('roles/', { name, description, permissions: from && !from.super ? from.permissions : [] });
        onSaved(d, `Role "${name}" added. Tick its permissions in the table.`);
      } else {
        const d = await api<Payload>(`roles/${role.key}`, { name, description, active, permissions: role.permissions });
        onSaved(d, 'Saved.');
      }
    });
  }

  async function remove() {
    if (!role) return;
    await act.run(async () => onSaved(await api<Payload>(`roles/${role.key}/remove`, {}), `Role "${role.name}" removed.`));
  }

  return (
    <Modal title={role ? `Role: ${role.name}` : 'Add role'} onClose={onClose}
      sub={locked ? 'The Super admin role is built in. It has every permission and can\'t be changed.'
        : role ? 'Rename the role, change its description, or switch it off. Ticks are changed in the table.'
          : 'A new role starts with no permissions, or with a copy of another role\'s ticks.'}>
      <form className="form" onSubmit={submit}>
        <Field id="ro-name" label="Name *" value={name} onChange={setName} disabled={locked} autoFocus={!locked} />
        <Field id="ro-desc" label="What the role is for" value={description} onChange={setDescription} disabled={locked} />
        {!role && (
          <Select id="ro-copy" label="Start with the ticks of" value={copy} onChange={setCopy} placeholder="No permissions"
            options={roles.filter((r) => !r.super).map((r) => ({ value: r.key, label: r.name }))} />
        )}
        {role && !locked && (
          <Check id="ro-active" label={role.people ? `On (${role.people} ${role.people === 1 ? 'person has' : 'people have'} this role, so it can't be switched off)` : 'On: offered when adding people'}
            checked={active} onChange={setActive} disabled={active && role.people > 0} />
        )}
        <Err text={act.err} />
        <div className="mf">
          {role && !role.builtin && <button type="button" className="btn dng" disabled={act.busy} onClick={() => void remove()}>Remove role</button>}
          <button type="button" className="btn" onClick={onClose}>{locked ? 'Close' : 'Cancel'}</button>
          {!locked && <button className="btn pri" disabled={act.busy}>{role ? 'Save' : 'Add role'}</button>}
        </div>
      </form>
    </Modal>
  );
}
