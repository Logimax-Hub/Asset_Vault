/**
 * Add or edit an asset (prototype: assetFormView). The form is the category's template from Masters.
 *
 * Secrets never leave this browser readable: for each new or changed login the browser makes a new item key,
 * encrypts every secret field with it, seals the key to each person who must hold a copy (every Super admin and
 * the category's custodians), wipes it, and sends only encrypted text (Design section 10).
 */
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { api, type Me } from '../../api';
import { encryptField, fromB64, newItemKey, sealTo, toB64, wipe } from '../../crypto/vaultCrypto';
import { go, href } from '../../route';
import { Card, Check, Chip, Err, LockIcon, PageHead, Select, toast, useAction, useLoad } from '../../ui';
import { SECRET_TYPES, type CategoryFull, type TField, type TSection } from '../masters/types';
import type { AssetDetail, FormOptions, Recipient, Values } from './types';

interface LoginDraft {
  _k: string;
  id?: number;
  uid: string;
  values: Values;
  privileged: boolean;
  secrets: Record<string, string>; // typed in this form only; cleared after saving
  savedSecrets: string[]; // fields that already hold encrypted text (edit)
  keyVersion: number;
  team?: number | null;
}

interface Draft {
  owner: 'client' | 'logimax' | '';
  client: number | '';
  category: string;
  name: string;
  values: Record<string, Values>;
  rows: Record<string, (Values & { _k: string })[]>;
  logins: LoginDraft[];
}

let seq = 0;
const k = () => `r${++seq}`;
const uuid = () => crypto.randomUUID();

function startDraft(cat: CategoryFull | undefined, owner: Draft['owner'], client: number | ''): Draft {
  const d: Draft = { owner, client, category: cat?.key ?? '', name: '', values: {}, rows: {}, logins: [] };
  const ls = cat?.sections.find((s) => s.holds_logins);
  const first = ls?.fields.find((f) => f.active && !SECRET_TYPES.has(f.type));
  if (cat && ls && first?.key) {
    d.logins = cat.default_logins.map((dl) => ({
      _k: k(), uid: uuid(), values: { [first.key!]: dl.label }, privileged: dl.privileged, secrets: {},
      savedSecrets: [], keyVersion: 0, team: dl.team,
    }));
  }
  return d;
}

function fromAsset(a: AssetDetail): Draft {
  const rows: Draft['rows'] = {};
  for (const [s, items] of Object.entries(a.rows)) rows[s] = items.map((v) => ({ ...v, _k: k() }));
  return {
    owner: a.owner, client: a.client?.id ?? '', category: a.category.key, name: a.name,
    values: JSON.parse(JSON.stringify(a.values)) as Draft['values'], rows,
    logins: a.login_list.map((l) => ({
      _k: k(), id: l.id, uid: l.uid, values: { ...l.values }, privileged: l.privileged, secrets: {},
      savedSecrets: l.secret_fields, keyVersion: l.key_version,
    })),
  };
}

const PRIV = /super ?admin|owner|root|ssh/i;

export function AssetFormPage({ assetId, categoryKey }: { me: Me; assetId?: number; categoryKey?: string }) {
  const opts = useLoad(() => api<FormOptions>('assets/form-options'), []);
  const existing = useLoad(() => (assetId ? api<AssetDetail>(`assets/${assetId}`) : Promise.resolve(null)), [assetId]);
  const [d, setD] = useState<Draft | null>(null);
  const act = useAction();

  const O = opts.data;
  const editing = !!assetId;
  const cats = O?.categories ?? [];
  const cat: CategoryFull | undefined = editing ? existing.data?.template : cats.find((c) => c.key === d?.category);

  // First draft: the asset being edited, or an empty form (with the category from the menu, if any).
  useEffect(() => {
    if (d || !O) return;
    if (editing) {
      if (existing.data) setD(fromAsset(existing.data));
      return;
    }
    const pre = cats.find((c) => c.key === categoryKey);
    const owner: Draft['owner'] = pre ? (pre.owner_type === 'logimax' ? 'logimax' : 'client') : 'client';
    setD(startDraft(pre, owner, ''));
  }, [O, existing.data, d, editing, cats, categoryKey]);

  const recipients: Recipient[] = useMemo(() => {
    if (editing) return existing.data?.recipients ?? [];
    return O && cat ? O.recipients[String(cat.default_committee ?? 0)] ?? [] : [];
  }, [editing, existing.data, O, cat]);

  if (opts.err || existing.err) return <p className="note bad">{opts.err ?? existing.err}</p>;
  if (!O || !d || (editing && !existing.data)) return <p className="muted">Loading…</p>;
  if (editing && !existing.data!.can_edit) return <p className="note bad">You can't change this asset.</p>;

  const set = (fn: (x: Draft) => void) => setD((x) => {
    const y = structuredClone(x!);
    fn(y);
    return y;
  });
  const ownerChoices = [
    ...(O.clients.length ? [{ value: 'client', label: 'Client' }] : []),
    ...(O.logimax ? [{ value: 'logimax', label: 'Logimax' }] : []),
  ];
  const catChoices = cats.filter((c) => c.owner_type === 'both' || c.owner_type === d.owner);
  const loginSection = cat?.sections.find((s) => s.holds_logins);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!cat || !d) return;
    let savedId = assetId ?? 0;
    const ok = await act.run(async () => {
      const logins = [];
      for (const lg of d.logins) {
        const typed = Object.entries(lg.secrets).filter(([, v]) => v !== '');
        const isNew = lg.id === undefined;
        let secret = null;
        if (isNew || typed.length) {
          const missing = lg.savedSecrets.filter((f) => !lg.secrets[f]);
          if (!isNew && missing.length) {
            const label = loginSection?.fields.find((f) => f.key === missing[0])?.label ?? missing[0];
            throw new Error(`To change a secret of "${loginLabel(lg)}", type every secret of that login again (also "${label}").`);
          }
          if (typed.length || isNew) {
            const version = isNew ? 1 : lg.keyVersion + 1;
            const item = await newItemKey();
            try {
              const fields: Record<string, { nonce: string; ct: string }> = {};
              for (const [fk, v] of typed) {
                const { nonce, ct } = await encryptField(item, lg.uid, fk, version, v);
                fields[fk] = { nonce: await toB64(nonce), ct: await toB64(ct) };
              }
              const grants = [];
              for (const r of recipients) {
                grants.push({ username: r.username, sealed_key: await toB64(await sealTo(item, await fromB64(r.public_key))) });
              }
              secret = typed.length || isNew ? { key_version: version, fields, grants } : null;
            } finally {
              await wipe(item);
            }
          }
        }
        logins.push({ id: lg.id, uid: lg.uid, values: clean(lg.values), privileged: lg.privileged, secret });
      }
      const rows: Record<string, Values[]> = {};
      for (const [s, items] of Object.entries(d.rows)) rows[s] = items.map(({ _k, ...v }) => clean(v));
      const values: Record<string, Values> = {};
      for (const [s, v] of Object.entries(d.values)) values[s] = clean(v);
      const body = { category: d.category, owner: d.owner, client: d.owner === 'client' ? d.client || null : null,
        name: d.name, values, rows, logins };
      const r = await api<AssetDetail>(editing ? `assets/${assetId}` : 'assets/', editing
        ? { name: body.name, values, rows, logins } : body);
      savedId = r.id;
    });
    if (ok) {
      setD(null); // forget every typed secret
      toast(editing ? 'Saved. Changed secrets were encrypted in your browser.' : 'Asset saved. Secrets were encrypted in your browser.');
      go('item', String(savedId));
    }
  }

  const loginLabel = (lg: LoginDraft) => {
    const first = loginSection?.fields.find((f) => f.active && !SECRET_TYPES.has(f.type));
    return String(lg.values[first?.key ?? ''] ?? 'login');
  };

  return (
    <>
      <PageHead title={editing ? `Edit ${existing.data!.name}` : 'Add asset'}
        crumb={<><a href={href('list')}>Assets</a> / {editing ? <><a href={href('item', String(assetId))}>{existing.data!.name}</a> / Edit</> : 'Add asset'}</>}
        sub="The form comes from the category template in Masters. Fields marked with a lock are encrypted in your browser before saving." />
      <form className="form" onSubmit={save}>
        <Card>
          <div className="fgrid">
            <Select id="a-owner" label="Owner" value={d.owner} disabled={editing} options={ownerChoices}
              onChange={(v) => setD(startDraft(undefined, v as Draft['owner'], ''))} />
            {d.owner === 'client' && (
              <Select id="a-client" label="Client" value={d.client} disabled={editing} placeholder="Choose a client"
                options={(editing && existing.data!.client ? [existing.data!.client] : O.clients)
                  .map((c) => ({ value: c.id, label: `${c.name} (${c.code})` }))}
                onChange={(v) => set((x) => { x.client = v ? Number(v) : ''; })} />
            )}
            <Select id="a-cat" label="Category" value={d.category} disabled={editing} placeholder="Choose a category"
              options={(editing ? [existing.data!.category] : catChoices).map((c) => ({ value: c.key, label: c.name }))}
              onChange={(v) => setD({ ...startDraft(cats.find((c) => c.key === v), d.owner, d.client), name: d.name })} />
            <label className="fld" htmlFor="a-name"><span>Asset name *</span>
              <input className="in" id="a-name" value={d.name} maxLength={120} placeholder="e.g. Admin portal"
                onChange={(e) => { const v = e.target.value; set((x) => { x.name = v; }); }} />
            </label>
          </div>
          {cat && (
            <p className="hint">
              {cat.default_committee_name ? `Looked after by ${cat.default_committee_name}. ` : 'No committee is set for this category in Masters, so only Super admins can open its logins. '}
              Logins are locked to {recipients.length} {recipients.length === 1 ? 'person' : 'people'}:{' '}
              {recipients.map((r) => r.full_name).join(', ') || 'nobody yet'}.
            </p>
          )}
        </Card>

        {cat?.sections.map((s) => s.holds_logins ? (
          <Card key={s.key} title={<>{s.title} <Chip kind="acc">Access per row</Chip></>} count={d.logins.length}>
            <div className="form">
              {d.logins.map((lg, i) => (
                <div key={lg._k} className="rowbox">
                  <div className="rowhead">
                    <span>
                      {lg.id ? 'Saved login' : 'New login'}
                      {lg.team ? ' · the template gives a team default access; that is given in the access step' : ''}
                      {' '}{lg.privileged && <Chip kind="warn">Privileged</Chip>}
                    </span>
                    <button type="button" className="btn sm ghost" onClick={() => {
                      if (lg.id && !window.confirm(`Remove "${loginLabel(lg)}"? Its saved secrets are deleted when you save.`)) return;
                      set((x) => { x.logins.splice(i, 1); });
                    }}>Remove</button>
                  </div>
                  <div className="fgrid">
                    {s.fields.filter((f) => f.active).map((f) => (
                      <Input key={f.key} f={f} O={O} id={`l${lg._k}-${f.key}`}
                        value={SECRET_TYPES.has(f.type) ? lg.secrets[f.key!] ?? '' : lg.values[f.key!]}
                        saved={lg.savedSecrets.includes(f.key!)}
                        onChange={(v) => set((x) => {
                          const t = x.logins[i]!;
                          if (SECRET_TYPES.has(f.type)) t.secrets[f.key!] = String(v ?? '');
                          else {
                            t.values[f.key!] = v;
                            if (f === s.fields.find((ff) => ff.active) && typeof v === 'string' && PRIV.test(v)) t.privileged = true;
                          }
                        })} />
                    ))}
                  </div>
                  <Check id={`p${lg._k}`} label="Privileged login (Super Admin, owner, root): shorter rotation, ISO told on reveal"
                    checked={lg.privileged} onChange={(v) => set((x) => { x.logins[i]!.privileged = v; })} />
                </div>
              ))}
              <div><button type="button" className="btn sm" onClick={() => set((x) => {
                x.logins.push({ _k: k(), uid: uuid(), values: {}, privileged: false, secrets: {}, savedSecrets: [], keyVersion: 0 });
              })}>+ Add login</button></div>
            </div>
          </Card>
        ) : s.repeatable ? (
          <Card key={s.key} title={s.title} count={(d.rows[s.key!] ?? []).length}>
            <div className="form">
              {(d.rows[s.key!] ?? []).map((row, i) => (
                <div key={row._k} className="rowbox">
                  <div className="rowhead"><span>Row {i + 1}</span>
                    <button type="button" className="btn sm ghost" onClick={() => set((x) => { x.rows[s.key!]!.splice(i, 1); })}>Remove</button>
                  </div>
                  <div className="fgrid">
                    {s.fields.filter((f) => f.active).map((f) => (
                      <Input key={f.key} f={f} O={O} id={`r${row._k}-${f.key}`} value={row[f.key!]}
                        onChange={(v) => set((x) => { x.rows[s.key!]![i]![f.key!] = v; })} />
                    ))}
                  </div>
                </div>
              ))}
              <div><button type="button" className="btn sm" onClick={() => set((x) => {
                (x.rows[s.key!] ??= []).push({ _k: k() });
              })}>+ Add row</button></div>
            </div>
          </Card>
        ) : (
          <Card key={s.key} title={s.title}>
            <SectionFields s={s} O={O} values={d.values[s.key!] ?? {}}
              onChange={(fk, v) => set((x) => { (x.values[s.key!] ??= {})[fk] = v; })} />
          </Card>
        ))}

        <Err text={act.err} />
        <div className="mf">
          <a className="btn" href={editing ? href('item', String(assetId)) : href('list')}>Cancel</a>
          <button type="submit" className="btn pri" disabled={act.busy || !cat}>
            {act.busy ? 'Encrypting and saving…' : editing ? 'Save changes' : 'Save asset'}
          </button>
        </div>
      </form>
    </>
  );
}

function clean(v: Values): Values {
  const out: Values = {};
  for (const [key, val] of Object.entries(v)) if (val !== '' && val !== undefined && val !== null) out[key] = val;
  return out;
}

function SectionFields({ s, O, values, onChange }: {
  s: TSection; O: FormOptions; values: Values; onChange: (k: string, v: unknown) => void;
}) {
  return (
    <div className="fgrid">
      {s.fields.filter((f) => f.active).map((f) => (
        <Input key={f.key} f={f} O={O} id={`v-${s.key}-${f.key}`} value={values[f.key!]} onChange={(v) => onChange(f.key!, v)} />
      ))}
    </div>
  );
}

/** One input for one template field, by its type (prototype: inputFor). */
function Input({ f, O, id, value, onChange, saved }: {
  f: TField; O: FormOptions; id: string; value: unknown; onChange: (v: unknown) => void; saved?: boolean;
}) {
  const label: ReactNode = <span>{f.label}{f.required ? ' *' : ''}{SECRET_TYPES.has(f.type) && <> <LockIcon /></>}</span>;
  const str = value === undefined || value === null ? '' : String(value);
  const text = (type: string, extra: Record<string, unknown> = {}) => (
    <label className="fld" htmlFor={id}>{label}
      <input className="in" id={id} type={type} value={str} onChange={(e) => onChange(e.target.value)} spellCheck={false} {...extra} />
    </label>
  );
  switch (f.type) {
    case 'secret':
      return text('password', { autoComplete: 'new-password',
        placeholder: saved ? 'Leave blank to keep the saved value' : 'Encrypted in your browser' });
    case 'secretnote':
      return (
        <label className="fld" htmlFor={id}>{label}
          <textarea className="in ta" id={id} value={str} onChange={(e) => onChange(e.target.value)} spellCheck={false}
            autoComplete="off" placeholder={saved ? 'Leave blank to keep the saved value' : 'Encrypted in your browser'} />
        </label>
      );
    case 'longtext':
      return <label className="fld" htmlFor={id}>{label}<textarea className="in ta" id={id} value={str} onChange={(e) => onChange(e.target.value)} /></label>;
    case 'date': return text('date');
    case 'number': return text('text', { inputMode: 'decimal' });
    case 'url': return text('url', { placeholder: 'https://' });
    case 'email': return text('email');
    case 'phone': return text('tel');
    case 'dropdown': {
      const list = O.options[f.option_list ?? ''] ?? [];
      const all = str && !list.includes(str) ? [...list, str] : list;
      return <Select id={id} label={`${f.label}${f.required ? ' *' : ''}`} value={str} placeholder="Choose…"
        options={all.map((v) => ({ value: v, label: v }))} onChange={(v) => onChange(v)} />;
    }
    case 'yesno':
      return <Select id={id} label={`${f.label}${f.required ? ' *' : ''}`} value={value === true ? 'yes' : value === false ? 'no' : ''}
        placeholder="—" options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]}
        onChange={(v) => onChange(v === 'yes' ? true : v === 'no' ? false : null)} />;
    case 'person':
      return <Select id={id} label={`${f.label}${f.required ? ' *' : ''}`} value={str} placeholder="Choose a person"
        options={O.people.map((p) => ({ value: p.username, label: p.full_name }))} onChange={(v) => onChange(v)} />;
    default: return text('text');
  }
}
