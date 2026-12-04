import { useEffect, useState } from 'react';
import { api } from '../../api';
import { go, href } from '../../route';
import { Card, Check, Chip, Err, Field, Select, Tabs, toast, useAction, useLoad } from '../../ui';
import { newKey, SECRET_TYPES, type CategoryFull, type Lookups, type Screen, type TField, type TSection } from './types';

type Draft = CategoryFull & { exit_text: string };

const toDraft = (c: CategoryFull): Draft => ({
  ...structuredClone(c),
  exit_text: c.exit_steps.join('\n'),
  sections: c.sections.map((s) => ({ ...s, _k: `s${s.id}`, fields: s.fields.map((f) => ({ ...f, _k: `f${f.id}` })) })),
});

/** Category form builder and list-screen setup (prototype: builder, screenEd). */
export function Builder({ catKey, tab }: { catKey: string; tab: 'form' | 'screen' }) {
  const { data, setData, err } = useLoad(() => api<CategoryFull>(`masters/categories/${encodeURIComponent(catKey)}`), [catKey]);
  if (err) return <Err text={err} />;
  if (!data) return <p className="hint">Loading…</p>;
  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <a href={href('masters', 'categories')}>Categories</a> / {data.name}
      </nav>
      <Tabs<'form' | 'screen'>
        tabs={[['form', 'Form fields'], ['screen', 'List screen & menu']]} current={tab}
        onPick={(k) => (k === 'screen' ? go('masters', 'categories', catKey, 'screen') : go('masters', 'categories', catKey))}
      />
      {tab === 'screen'
        ? <ScreenEditor cat={data} onSaved={setData} />
        : <FormEditor cat={data} onSaved={setData} />}
    </>
  );
}

// ---------- form fields ----------

function FormEditor({ cat, onSaved }: { cat: CategoryFull; onSaved: (c: CategoryFull) => void }) {
  const [d, setD] = useState<Draft>(() => toDraft(cat));
  useEffect(() => setD(toDraft(cat)), [cat]);
  const act = useAction();
  const L = cat.lookups;

  const edit = (fn: (x: Draft) => void) => setD((prev) => { const x = structuredClone(prev); fn(x); return x; });
  const editField = (si: number, fi: number, fn: (f: TField) => void) => edit((x) => { const f = x.sections[si]?.fields[fi]; if (f) fn(f); });
  const editSection = (si: number, fn: (s: TSection) => void) => edit((x) => { const s = x.sections[si]; if (s) fn(s); });
  const hasLogins = d.sections.some((s) => s.holds_logins);

  async function save() {
    const body = {
      name: d.name, owner_type: d.owner_type, access_type: d.access_type, product_api: d.product_api,
      exit_steps: d.exit_text.split('\n').map((s) => s.trim()).filter(Boolean),
      default_committee: d.default_committee, reminder_rule: d.reminder_rule,
      rotation_days: d.rotation_days, privileged_rotation_days: d.privileged_rotation_days,
      approval_steps: d.approval_steps,
      sections: d.sections.map((s) => ({
        id: s.id, title: s.title, repeatable: s.repeatable || s.holds_logins, holds_logins: s.holds_logins,
        fields: s.fields.map((f) => ({
          id: f.id, label: f.label, type: f.type, option_list: f.type === 'dropdown' ? f.option_list : null,
          required: f.required, track_expiry: f.track_expiry, show_in_list: f.show_in_list,
          searchable: f.searchable, active: f.active,
        })),
      })),
      default_logins: hasLogins ? d.default_logins : [],
    };
    const box: { c: CategoryFull | null } = { c: null };
    const ok = await act.run(async () => { box.c = await api<CategoryFull>(`masters/categories/${cat.key}`, body); });
    if (ok && box.c) {
      onSaved(box.c);
      toast('Saved. The change is in the audit log.');
    }
  }

  const days = (v: string) => (v === '' ? null : Math.max(0, Math.floor(Number(v))));

  return (
    <>
      <Card>
        <div className="fgrid">
          <Field id="b-name" label="Name" value={d.name} onChange={(v) => edit((x) => { x.name = v; })} maxLength={80} />
          <Select id="b-owner" label="Who can own it" value={d.owner_type} disabled={d.in_use}
            onChange={(v) => edit((x) => { x.owner_type = v; })}
            options={L.owner_types.map((o) => ({ value: o.key, label: o.label }))} />
          <Select id="b-access" label="Access type" value={d.access_type} onChange={(v) => edit((x) => { x.access_type = v; })}
            options={L.access_types.map((a) => ({ value: a, label: a }))} />
          <Select id="b-com" label="Committee that looks after it" value={d.default_committee ?? ''} placeholder="None yet"
            onChange={(v) => edit((x) => { x.default_committee = v ? Number(v) : null; })}
            options={L.committees.map((c) => ({ value: c.id, label: c.name }))} />
          <Select id="b-rule" label="Renewal reminders" value={d.reminder_rule ?? ''} placeholder="Use the default rule"
            onChange={(v) => edit((x) => { x.reminder_rule = v ? Number(v) : null; })}
            options={L.reminder_rules.map((r) => ({ value: r.id, label: r.is_default ? `${r.name} (default)` : r.name }))} />
          <Field id="b-rot" label="Change passwords every (days)" type="number" min="0"
            value={d.rotation_days == null ? '' : String(d.rotation_days)} placeholder="Default in Settings"
            onChange={(v) => edit((x) => { x.rotation_days = days(v); })} />
          <Field id="b-prot" label="Privileged logins: every (days)" type="number" min="0"
            value={d.privileged_rotation_days == null ? '' : String(d.privileged_rotation_days)} placeholder="Default in Settings"
            onChange={(v) => edit((x) => { x.privileged_rotation_days = days(v); })} />
          <Select id="b-steps" label="Approval steps for access" value={d.approval_steps}
            onChange={(v) => edit((x) => { x.approval_steps = Number(v) === 2 ? 2 : 1; })}
            options={[{ value: 1, label: '1 step: first approval gives access' },
              { value: 2, label: '2 steps: a different person gives the final approval' }]} />
        </div>
        <p className="hint">Leave the rotation periods empty to use the defaults in Settings. A single login can still override them.</p>
        <Check id="b-api" checked={d.product_api} onChange={(v) => edit((x) => { x.product_api = v; })}
          label="Our own product: passwords change in one click through the product API" />
        <label className="fld" htmlFor="b-exit">
          <span>Exit checklist, one step per line</span>
          <textarea className="in ta" id="b-exit" value={d.exit_text} onChange={(e) => { const v = e.target.value; edit((x) => { x.exit_text = v; }); }} />
        </label>
      </Card>

      <div className="bgrid">
        <div className="col">
          {d.sections.map((s, si) => (
            <SectionEditor key={s._k ?? si} s={s} si={si} count={d.sections.length} lookups={L}
              editSection={editSection} editField={editField} edit={edit} />
          ))}
          <div>
            <button type="button" className="btn" onClick={() => edit((x) => {
              x.sections.push({ _k: newKey(), title: 'New section', repeatable: false, holds_logins: false,
                fields: [blankField()] });
            })}>+ Add section</button>
          </div>
          {hasLogins && <DefaultLogins d={d} lookups={L} edit={edit} />}
          <Err text={act.err} />
          <div className="acts">
            <button type="button" className="btn pri" disabled={act.busy} onClick={() => void save()}>
              {act.busy ? 'Saving…' : 'Save template'}
            </button>
            <button type="button" className="btn" disabled={act.busy} onClick={() => setD(toDraft(cat))}>Undo changes</button>
          </div>
        </div>
        <div className="col">
          <Card title="Live preview">
            <p className="hint">The add-asset form people will see. Change a field on the left and it updates here.</p>
          </Card>
          <Preview d={d} />
        </div>
      </div>
    </>
  );
}

const blankField = (): TField => ({
  _k: newKey(), label: 'New field', type: 'text', option_list: null, required: false, track_expiry: false,
  show_in_list: false, searchable: false, active: true,
});

function SectionEditor({ s, si, count, lookups, editSection, editField, edit }: {
  s: TSection; si: number; count: number; lookups: Lookups;
  editSection: (si: number, fn: (s: TSection) => void) => void;
  editField: (si: number, fi: number, fn: (f: TField) => void) => void;
  edit: (fn: (x: Draft) => void) => void;
}) {
  const anyInUse = s.fields.some((f) => f.in_use);
  return (
    <Card>
      <div className="fgrid">
        <Field id={`st-${si}`} label="Section title" value={s.title} maxLength={80}
          onChange={(v) => editSection(si, (x) => { x.title = v; })} />
        <div className="fld">
          <span>Behaviour</span>
          <Check id={`sr-${si}`} label="Repeatable (add many rows)" checked={s.repeatable || s.holds_logins} disabled={s.holds_logins}
            onChange={(v) => editSection(si, (x) => { x.repeatable = v; })} />
          <Check id={`sl-${si}`} label="Holds logins (access per row)" checked={s.holds_logins}
            onChange={(v) => edit((x) => {
              x.sections.forEach((o, i) => { o.holds_logins = i === si ? v : (v ? false : o.holds_logins); });
              const me = x.sections[si];
              if (me && v) me.repeatable = true;
            })} />
        </div>
      </div>
      {s.holds_logins && (
        <p className="hint">The first field names each login (for example Super Admin or Support) and must be required. Secret fields go here and are encrypted per login.</p>
      )}
      <div>
        {s.fields.map((f, fi) => (
          <FieldRow key={f._k ?? fi} f={f} si={si} fi={fi} last={fi === s.fields.length - 1} section={s}
            lookups={lookups} editField={editField} editSection={editSection} />
        ))}
      </div>
      <div className="acts">
        <button type="button" className="btn sm" onClick={() => editSection(si, (x) => { x.fields.push(blankField()); })}>+ Add field</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm ghost" disabled={si === 0} aria-label="Move section up"
          onClick={() => edit((x) => { const [m] = x.sections.splice(si, 1); if (m) x.sections.splice(si - 1, 0, m); })}>↑</button>
        <button type="button" className="btn sm ghost" disabled={si === count - 1} aria-label="Move section down"
          onClick={() => edit((x) => { const [m] = x.sections.splice(si, 1); if (m) x.sections.splice(si + 1, 0, m); })}>↓</button>
        <button type="button" className="btn sm ghost dng" disabled={anyInUse || count <= 1}
          title={anyInUse ? 'Fields in this section are in use' : undefined}
          onClick={() => edit((x) => { x.sections.splice(si, 1); })}>Remove section</button>
      </div>
    </Card>
  );
}

function FieldRow({ f, si, fi, last, section, lookups, editField, editSection }: {
  f: TField; si: number; fi: number; last: boolean; section: TSection; lookups: Lookups;
  editField: (si: number, fi: number, fn: (f: TField) => void) => void;
  editSection: (si: number, fn: (s: TSection) => void) => void;
}) {
  const secret = SECRET_TYPES.has(f.type);
  const id = `${si}-${fi}`;
  const move = (d: number) => editSection(si, (s) => { const [m] = s.fields.splice(fi, 1); if (m) s.fields.splice(fi + d, 0, m); });
  const flag = (k: 'required' | 'track_expiry' | 'show_in_list' | 'searchable', label: string) => (
    <label htmlFor={`fl-${id}-${k}`}>
      <input type="checkbox" id={`fl-${id}-${k}`} checked={f[k]} onChange={(e) => { const v = e.target.checked; editField(si, fi, (x) => { x[k] = v; }); }} />
      {label}
    </label>
  );
  return (
    <div className={`frow${f.active ? '' : ' off'}`}>
      <input className="in" id={`fb-${id}`} aria-label="Field name" value={f.label} maxLength={80}
        onChange={(e) => { const v = e.target.value; editField(si, fi, (x) => { x.label = v; }); }} />
      <select className="in" id={`ft-${id}`} aria-label="Field type" value={f.type}
        onChange={(e) => {
          const v = e.target.value;
          editField(si, fi, (x) => {
            x.type = v;
            if (SECRET_TYPES.has(v)) { x.show_in_list = false; x.searchable = false; }
            if (v !== 'date') x.track_expiry = false;
            if (v === 'dropdown' && !x.option_list) x.option_list = lookups.option_lists[0]?.key ?? null;
          });
        }}>
        {lookups.field_types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
      </select>
      <div className="nowrap">
        <button type="button" className="btn sm ghost" aria-label="Move up" disabled={fi === 0} onClick={() => move(-1)}>↑</button>
        <button type="button" className="btn sm ghost" aria-label="Move down" disabled={last} onClick={() => move(1)}>↓</button>
        <button type="button" className="btn sm ghost dng"
          onClick={() => (f.in_use
            ? editField(si, fi, (x) => { x.active = !x.active; })
            : editSection(si, (s) => { s.fields.splice(fi, 1); }))}>
          {f.in_use ? (f.active ? 'Switch off' : 'Switch on') : 'Remove'}
        </button>
      </div>
      <div className="flags">
        {f.type === 'dropdown' && (
          <label htmlFor={`fo-${id}`}>List{' '}
            <select className="in sm" id={`fo-${id}`} value={f.option_list ?? ''}
              onChange={(e) => { const v = e.target.value; editField(si, fi, (x) => { x.option_list = v || null; }); }}>
              <option value="">Choose…</option>
              {lookups.option_lists.map((o) => <option key={o.key} value={o.key}>{o.name}</option>)}
            </select>
          </label>
        )}
        {flag('required', 'Required')}
        {f.type === 'date' && flag('track_expiry', 'Track expiry')}
        {secret ? <Chip kind="warn">Secret: encrypted, never listed or searched</Chip> : (
          <>
            {!section.repeatable && !section.holds_logins && flag('show_in_list', 'Summary on All assets')}
            {flag('searchable', 'Searchable')}
          </>
        )}
        {!f.active && <Chip>Switched off: kept on old records</Chip>}
        {f.in_use && f.active && <Chip>In use: can only be switched off</Chip>}
      </div>
    </div>
  );
}

function DefaultLogins({ d, lookups, edit }: { d: Draft; lookups: Lookups; edit: (fn: (x: Draft) => void) => void }) {
  return (
    <Card title="Default logins" count={d.default_logins.length}>
      <p className="hint">Every new asset starts with these logins. A login can go to a team by default (for example Support → Support login); each grant still goes to ISO. Privileged logins never go to a whole team.</p>
      {d.default_logins.map((r, i) => (
        <div key={i} className="form row">
          <input className="in" aria-label={`Default login ${i + 1}`} value={r.label} maxLength={80}
            onChange={(e) => { const v = e.target.value; edit((x) => { const t = x.default_logins[i]; if (t) t.label = v; }); }} />
          <Check id={`dl-p-${i}`} label="Privileged" checked={r.privileged}
            onChange={(v) => edit((x) => { const t = x.default_logins[i]; if (t) { t.privileged = v; if (v) t.team = null; } })} />
          <Select id={`dl-t-${i}`} small value={r.team ?? ''} placeholder="No team" disabled={r.privileged}
            onChange={(v) => edit((x) => { const t = x.default_logins[i]; if (t) t.team = v ? Number(v) : null; })}
            options={lookups.teams.map((t) => ({ value: t.id, label: t.name }))} />
          <button type="button" className="btn sm ghost dng" onClick={() => edit((x) => { x.default_logins.splice(i, 1); })}>Remove</button>
        </div>
      ))}
      <div>
        <button type="button" className="btn sm" onClick={() => edit((x) => { x.default_logins.push({ label: '', privileged: false, team: null }); })}>
          + Add default login
        </button>
      </div>
    </Card>
  );
}

// ---------- live preview of the add-asset form ----------

function PreviewInput({ f, id, values }: { f: TField; id: string; values: string[] }) {
  const label = f.label + (f.required ? ' *' : '');
  const common = { className: 'in', id, disabled: true } as const;
  let input;
  switch (f.type) {
    case 'longtext': input = <textarea {...common} className="in ta" />; break;
    case 'secretnote': input = <textarea {...common} className="in ta" placeholder="Encrypted in your browser" />; break;
    case 'secret': input = <input {...common} type="password" placeholder="Encrypted in your browser" />; break;
    case 'dropdown': input = <select className="in" id={id}><option>Choose…</option>{values.map((v) => <option key={v}>{v}</option>)}</select>; break;
    case 'yesno': input = <select {...common}><option>Yes</option><option>No</option></select>; break;
    case 'person': input = <select {...common}><option>Choose a person…</option></select>; break;
    case 'number': input = <input {...common} type="number" />; break;
    case 'date': input = <input {...common} type="date" />; break;
    default: input = <input {...common} type={f.type === 'url' ? 'url' : f.type === 'email' ? 'email' : 'text'} />;
  }
  return (
    <label className="fld" htmlFor={id}>
      <span>{label}{f.track_expiry && <> <Chip kind="warn">Tracked</Chip></>}</span>
      {input}
    </label>
  );
}

function Preview({ d }: { d: Draft }) {
  return (
    <div className="pvbox">
      <div className="fgrid">
        <label className="fld" htmlFor="pv-owner"><span>Owner</span>
          <select className="in" id="pv-owner" disabled>
            <option>{d.owner_type === 'logimax' ? 'Logimax' : d.owner_type === 'both' ? 'Logimax or a client' : 'A client'}</option>
          </select>
        </label>
        <label className="fld" htmlFor="pv-name"><span>Asset name *</span><input className="in" id="pv-name" disabled /></label>
      </div>
      {d.sections.map((s, si) => {
        const fields = s.fields.filter((f) => f.active);
        const rows = s.holds_logins && d.default_logins.length
          ? d.default_logins.map((r) => r.label || 'Login') : [s.holds_logins ? 'Login 1' : 'Row 1'];
        const grid = (prefix: string) => (
          <div className="fgrid">
            {fields.map((f, fi) => <PreviewInput key={f._k ?? fi} f={f} id={`pv-${prefix}-${si}-${fi}`}
              values={d.lookups.option_lists.find((o) => o.key === f.option_list)?.values ?? []} />)}
          </div>
        );
        return (
          <section key={s._k ?? si} className="card">
            <h2 className="ct">{s.title || 'Untitled section'}</h2>
            {s.repeatable || s.holds_logins ? (
              <>
                {rows.map((r, ri) => (
                  <div key={ri} className="rowbox">
                    <div className="rowhead"><span>{r}</span>{s.holds_logins && <span className="hint">Own access per login</span>}</div>
                    {grid(`r${ri}`)}
                  </div>
                ))}
                <div><button type="button" className="btn sm" disabled>+ Add {s.holds_logins ? 'login' : 'row'}</button></div>
              </>
            ) : grid('s')}
          </section>
        );
      })}
    </div>
  );
}

// ---------- list screen and menu ----------

const GROUPS: [string, string][] = [['none', 'No grouping'], ['client', 'Owner / client'], ['owner', 'Logimax vs clients']];
const SORTS: [string, string][] = [['name', 'Asset name'], ['client', 'Owner / client'], ['expiry', 'Next renewal first']];

function ScreenEditor({ cat, onSaved }: { cat: CategoryFull; onSaved: (c: CategoryFull) => void }) {
  const [sc, setSc] = useState<Screen>(() => structuredClone(cat.screen));
  useEffect(() => setSc(structuredClone(cat.screen)), [cat]);
  const act = useAction();
  const labels = new Map(cat.col_options.map((o) => [o.key, o.label] as const));
  const selected = sc.cols.filter((k) => labels.has(k));
  const rest = cat.col_options.map((o) => o.key).filter((k) => !selected.includes(k));
  const set = (fn: (s: Screen) => void) => setSc((p) => { const x = structuredClone(p); fn(x); return x; });
  const builtIn = (k: string) => !k.startsWith('f:');

  async function save() {
    const box: { c: CategoryFull | null } = { c: null };
    const ok = await act.run(async () => {
      box.c = await api<CategoryFull>(`masters/categories/${cat.key}/screen`, { ...sc, cols: selected });
    });
    if (ok && box.c) {
      onSaved(box.c);
      toast('Screen saved.');
    }
  }

  const colRow = (k: string, on: boolean, i: number) => (
    <div className="row" key={k}>
      <Check id={`sc-c-${k.replace(/[^a-z0-9]/gi, '')}`} checked={on}
        label={<>{labels.get(k)}{builtIn(k) && <span className="muted"> (built in)</span>}</>}
        onChange={(v) => set((x) => { x.cols = v ? [...selected, k] : selected.filter((c) => c !== k); })} />
      {on && (
        <span className="nowrap">
          <button type="button" className="btn sm ghost" aria-label="Move up" disabled={i === 0}
            onClick={() => set((x) => { const c = [...selected]; [c[i - 1], c[i]] = [c[i]!, c[i - 1]!]; x.cols = c; })}>↑</button>
          <button type="button" className="btn sm ghost" aria-label="Move down" disabled={i === selected.length - 1}
            onClick={() => set((x) => { const c = [...selected]; [c[i + 1], c[i]] = [c[i]!, c[i + 1]!]; x.cols = c; })}>↓</button>
        </span>
      )}
    </div>
  );

  return (
    <div className="bgrid">
      <div className="col">
        <Card title="Menu">
          <Check id="sc-menu" checked={sc.menu} onChange={(v) => set((x) => { x.menu = v; })}
            label="Show this category as its own page in the side menu, under Assets" />
          <div className="fgrid">
            <Field id="sc-label" label="Menu and page name" value={sc.label} maxLength={60} onChange={(v) => set((x) => { x.label = v; })} />
            <Field id="sc-order" label="Position in the menu" type="number" min="1" value={String(sc.order)}
              onChange={(v) => set((x) => { x.order = Math.max(1, Math.min(99, Math.floor(Number(v)) || 1)); })} />
          </div>
          <Field id="sc-desc" label="Line under the page title" value={sc.desc} maxLength={200} onChange={(v) => set((x) => { x.desc = v; })} />
        </Card>
        <Card title="Table columns" count={selected.length}>
          <p className="hint">Tick the columns and set their order. Secret fields never appear here: they cannot be shown in a list, filtered or searched. New fields show up here after you save the form.</p>
          <div className="colpick">
            {selected.map((k, i) => colRow(k, true, i))}
            {rest.map((k) => colRow(k, false, -1))}
          </div>
        </Card>
        <Card title="Filters">
          <p className="hint">Drop-down and Yes/No fields can become filters. Search always looks at fields marked Searchable.</p>
          <div className="chips">
            {cat.filter_options.length === 0 ? <span className="muted">Add a drop-down field to get filters.</span> :
              cat.filter_options.map((o) => (
                <Check key={o.key} id={`sc-f-${o.key.replace(/[^a-z0-9]/gi, '')}`} label={o.label} checked={sc.filters.includes(o.key)}
                  onChange={(v) => set((x) => { x.filters = v ? [...x.filters, o.key] : x.filters.filter((f) => f !== o.key); })} />
              ))}
          </div>
        </Card>
        <Card title="Layout">
          <div className="fgrid">
            <Select id="sc-group" label="Group rows by" value={sc.group} onChange={(v) => set((x) => { x.group = v; })}
              options={GROUPS.filter(([v]) => !(v === 'client' && cat.owner_type === 'logimax')).map(([value, label]) => ({ value, label }))} />
            <Select id="sc-sort" label="Sort by" value={sc.sort} onChange={(v) => set((x) => { x.sort = v; })}
              options={SORTS.map(([value, label]) => ({ value, label }))} />
          </div>
          <Check id="sc-tiles" label="Show count tiles above the table" checked={sc.tiles} onChange={(v) => set((x) => { x.tiles = v; })} />
        </Card>
        <Err text={act.err} />
        <div className="acts">
          <button type="button" className="btn pri" disabled={act.busy} onClick={() => void save()}>Save screen</button>
        </div>
      </div>
      <div className="col">
        <Card title="Live preview">
          <p className="hint">What people see when they open {sc.label || cat.name} from the menu. Each person still sees only the assets they are allowed to.</p>
        </Card>
        <div className="pvbox">
          <div className="ph"><div><h1 style={{ fontSize: 22 }}>{sc.label || cat.name}</h1>{sc.desc && <p className="sub">{sc.desc}</p>}</div></div>
          {sc.tiles && <div className="chips"><Chip>Total</Chip><Chip kind="warn">Renewal in 30 days</Chip><Chip kind="bad">Expired</Chip></div>}
          {!sc.menu && <p className="note warn">Not in the menu. Assets of this category are still on All assets.</p>}
          <section className="card flush">
            <div className="tw">
              <table>
                <thead><tr>{selected.map((k) => <th key={k}>{labels.get(k)}</th>)}</tr></thead>
                <tbody><tr>{selected.map((k) => <td key={k} className="muted">—</td>)}</tr></tbody>
              </table>
            </div>
          </section>
          <p className="hint">
            {sc.filters.length ? `Filters: ${sc.filters.map((f) => cat.filter_options.find((o) => o.key === f)?.label ?? f).join(', ')}. ` : ''}
            Grouped: {GROUPS.find(([v]) => v === sc.group)?.[1] ?? sc.group}. Sorted: {SORTS.find(([v]) => v === sc.sort)?.[1] ?? sc.sort}.
          </p>
        </div>
      </div>
    </div>
  );
}
