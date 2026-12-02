import { useState, type FormEvent } from 'react';
import { api } from '../../api';
import { go, href } from '../../route';
import { Card, Chip, Err, Field, Modal, Select, toast, useAction, useLoad } from '../../ui';
import { OWNER_LABEL, type CategoryFull, type CategoryRow, type Lookups } from './types';

export function CategoriesTab() {
  const { data, err, reload } = useLoad(() => api<{ categories: CategoryRow[] } & Lookups>('masters/categories'));
  const [adding, setAdding] = useState(false);
  const act = useAction();

  async function toggle(c: CategoryRow) {
    const ok = await act.run(() => api(`masters/categories/${c.key}/active`, { active: !c.active }));
    if (ok) {
      toast(c.active ? `${c.name} switched off. It is hidden from new assets and the menu.` : `${c.name} switched on.`);
      reload();
    }
  }

  return (
    <>
      <div className="acts">
        <button type="button" className="btn pri" onClick={() => setAdding(true)}>+ Add category</button>
      </div>
      <Err text={err ?? act.err} />
      <Card flush>
        {!data ? <p className="hint" style={{ padding: 18 }}>Loading…</p> : data.categories.length === 0 ? (
          <p className="empty" style={{ padding: 18 }}>No categories yet. Add one, or run "manage.bat seed_defaults" for the starting set.</p>
        ) : (
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th>Category</th><th>Menu page</th><th>Owner</th><th>Access type</th>
                  <th className="r">Sections</th><th className="r">Fields</th><th>Status</th><th className="r">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.categories.map((c) => (
                  <tr key={c.id}>
                    <td><b>{c.name}</b>{c.product_api && <> <Chip kind="acc">Product API</Chip></>}</td>
                    <td>{c.screen.menu ? <>{c.screen.label} <span className="muted">#{c.screen.order}</span></> : <span className="muted">Not in menu</span>}</td>
                    <td>{OWNER_LABEL[c.owner_type] ?? c.owner_type}</td>
                    <td>{c.access_type}</td>
                    <td className="r">{c.section_count}</td>
                    <td className="r">{c.field_count}</td>
                    <td>{c.active ? <Chip kind="good">Active</Chip> : <Chip>Switched off</Chip>}</td>
                    <td className="r nowrap">
                      <a className="btn sm" href={href('masters', 'categories', c.key)}>Edit form</a>{' '}
                      <a className="btn sm" href={href('masters', 'categories', c.key, 'screen')}>Set up screen</a>
                      <button type="button" className="btn sm ghost" disabled={act.busy} onClick={() => void toggle(c)}>
                        {c.active ? 'Switch off' : 'Switch on'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {adding && data && <AddCategory lookups={data} onClose={() => setAdding(false)} />}
    </>
  );
}

function AddCategory({ lookups, onClose }: { lookups: Lookups; onClose: () => void }) {
  const [name, setName] = useState('');
  const [owner, setOwner] = useState('client');
  const [access, setAccess] = useState(lookups.access_types[0] ?? '');
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const box: { c: CategoryFull | null } = { c: null };
    const ok = await act.run(async () => {
      box.c = await api<CategoryFull>('masters/categories', { name, owner_type: owner, access_type: access });
    });
    if (ok && box.c) {
      toast(`${box.c.name} added with a starting form. Change it below.`);
      go('masters', 'categories', box.c.key);
    }
  }

  return (
    <Modal title="Add category" onClose={onClose}
      sub="A category is a kind of asset, such as a client portal or a domain. It starts with a Details section and a Logins section; change them in the form builder.">
      <form className="form" onSubmit={submit}>
        <Field id="nc-name" label="Name" value={name} onChange={setName} autoFocus maxLength={80} />
        <Select id="nc-owner" label="Who can own it" value={owner} onChange={setOwner}
          options={lookups.owner_types.map((o) => ({ value: o.key, label: o.label }))} />
        <Select id="nc-access" label="Access type" value={access} onChange={setAccess}
          options={lookups.access_types.map((a) => ({ value: a, label: a }))} />
        <Err text={act.err} />
        <div className="mf">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn pri" disabled={act.busy}>Add category</button>
        </div>
      </form>
    </Modal>
  );
}
