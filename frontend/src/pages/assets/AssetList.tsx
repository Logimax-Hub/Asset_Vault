/**
 * "All assets" and each category's own list screen (prototype: assetsView and the category screens).
 * A category screen is drawn from its setup in Masters: columns, filters, sort, grouping and tiles.
 * The server only sends assets inside the person's scope.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { api, type Me } from '../../api';
import { href } from '../../route';
import { Card, Chip, PageHead, Select, useLoad } from '../../ui';
import type { CategoryFull } from '../masters/types';
import { ShareBanner } from './ShareBanner';
import { daysTo, expiry, fieldOf, ownerName, show, type AssetRow } from './types';

const ExpiryChip = ({ iso }: { iso: string | null }) => {
  const e = expiry(iso);
  return e ? <Chip kind={e.kind}>{e.text}</Chip> : null;
};

function access(a: AssetRow, me: Me): ReactNode {
  if (me.super) return <Chip kind="acc">Super admin</Chip>;
  if (me.can.includes('secrets.reveal_scope')) return <Chip kind="acc">Custodian</Chip>;
  if (a.held) return <Chip>{a.held} of {a.logins} logins yours</Chip>;
  return <Chip>View only</Chip>;
}

function renewal(a: AssetRow, filter: string): boolean {
  if (!filter) return true;
  if (!a.next_expiry) return false;
  const n = daysTo(a.next_expiry);
  return filter === 'expired' ? n < 0 : n >= 0 && n <= Number(filter);
}

export function AssetListPage({ me, categoryKey }: { me: Me; categoryKey?: string }) {
  const [archived, setArchived] = useState(false);
  const qs = new URLSearchParams();
  if (categoryKey) qs.set('category', categoryKey);
  if (archived) qs.set('archived', '1');
  const { data, err } = useLoad(
    () => api<{ assets: AssetRow[]; category?: CategoryFull }>(`assets/?${qs.toString()}`), [categoryKey, archived]);
  const [q, setQ] = useState('');
  const [f, setF] = useState<Record<string, string>>({});
  const setFilter = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const cat = data?.category;
  const canAdd = me.can.includes('assets.edit');

  const all = data?.assets ?? [];
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return all.filter((a) => {
      if (t && !a.search.includes(t)) return false;
      for (const [k, v] of Object.entries(f)) {
        if (!v) continue;
        if (k === 'owner' && a.owner !== v) return false;
        if (k === 'client' && String(a.client?.id ?? '') !== v) return false;
        if (k === 'category' && a.category.key !== v) return false;
        if (k === 'expiry' && !renewal(a, v)) return false;
        if (k.startsWith('f:')) {
          const { section, field } = fieldOf(cat, k);
          const val = a.values[section]?.[field?.key ?? ''];
          if (show(field, val) !== v) return false;
        }
      }
      return true;
    });
  }, [all, q, f, cat]);

  const title = cat ? (cat.screen.label || cat.name) : 'All assets';
  const sub = cat?.screen.desc || (me.super
    ? 'Every asset in the Vault.'
    : 'Assets inside your scope. A custodian sees and reveals logins in scope; other roles see details only.');
  const addHref = href('new', ...(cat ? [cat.key] : []));
  const head = (
    <PageHead title={title} sub={sub}
      actions={<>
        <button type="button" className="btn sm" onClick={() => setArchived((x) => !x)}>
          {archived ? 'Show current' : 'Show archived'}
        </button>
        {canAdd && !archived && <a className="btn pri" href={addHref}>+ Add {cat ? cat.name.toLowerCase() : 'asset'}</a>}
      </>} />
  );

  const filters = (
    <div className="acts">
      <input className="in" style={{ flex: '1 1 240px' }} placeholder="Search name, URL, entity ID…" value={q}
        onChange={(e) => setQ(e.target.value)} aria-label="Search assets" />
      {(!cat || cat.filter_options.some((o) => o.key === 'owner')) && (
        <Select id="af-owner" value={f.owner ?? ''} onChange={(v) => setFilter('owner', v)} placeholder="All owners"
          options={[{ value: 'logimax', label: 'Logimax' }, { value: 'client', label: 'Clients' }]} />
      )}
      {(!cat || cat.filter_options.some((o) => o.key === 'client')) && (
        <Select id="af-client" value={f.client ?? ''} onChange={(v) => setFilter('client', v)} placeholder="All clients"
          options={uniq(all.filter((a) => a.client).map((a) => [String(a.client!.id), a.client!.name]))} />
      )}
      {!cat && (
        <Select id="af-cat" value={f.category ?? ''} onChange={(v) => setFilter('category', v)} placeholder="All categories"
          options={uniq(all.map((a) => [a.category.key, a.category.name]))} />
      )}
      {cat?.screen.filters.filter((k) => k.startsWith('f:')).map((k) => {
        const { section, field } = fieldOf(cat, k);
        const vals = uniq(all.map((a) => {
          const s = show(field, a.values[section]?.[field?.key ?? '']);
          return [s, s];
        }).filter(([s]) => s !== '—'));
        return <Select key={k} id={`af-${k}`} value={f[k] ?? ''} onChange={(v) => setFilter(k, v)}
          placeholder={`All: ${field?.label ?? k}`} options={vals} />;
      })}
      {(!cat || cat.screen.filters.includes('expiry')) && (
        <Select id="af-exp" value={f.expiry ?? ''} onChange={(v) => setFilter('expiry', v)} placeholder="Any renewal date"
          options={[{ value: '30', label: 'Renews within 30 days' }, { value: '90', label: 'Renews within 90 days' },
            { value: 'expired', label: 'Already expired' }]} />
      )}
    </div>
  );

  return (
    <>
      {head}
      {me.super && <ShareBanner />}
      {cat?.screen.tiles && data && !archived && <Tiles rows={all} me={me} />}
      {filters}
      {err && <p className="note bad">{err}</p>}
      {!data && !err && <p className="muted">Loading…</p>}
      {data && !rows.length && (
        <Card><p className="empty">
          {all.length ? 'No assets match. Clear the filters.' : archived ? 'No archived assets.'
            : canAdd ? 'No assets yet. Use "+ Add" to add the first one.' : 'No assets yet in your scope. Ask a custodian for access.'}
        </p></Card>
      )}
      {data && rows.length > 0 && (cat ? <CategoryTable cat={cat} rows={rows} me={me} /> : <Grouped rows={rows} me={me} />)}
    </>
  );
}

function uniq(pairs: string[][]): { value: string; label: string }[] {
  const m = new Map<string, string>();
  pairs.forEach(([v, l]) => { if (v !== undefined && l !== undefined) m.set(v, l); });
  return [...m].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
}

function Tiles({ rows, me }: { rows: AssetRow[]; me: Me }) {
  const logins = rows.reduce((n, a) => n + a.logins, 0);
  const held = rows.reduce((n, a) => n + a.held, 0);
  const soon = rows.filter((a) => a.next_expiry && daysTo(a.next_expiry) >= 0 && daysTo(a.next_expiry) <= 30).length;
  return (
    <div className="grid">
      <Card title="Assets"><p className="h3">{rows.length}</p></Card>
      <Card title="Logins"><p className="h3">{logins}</p>
        {!me.super && <p className="hint">{held} yours, the rest locked</p>}</Card>
      <Card title="Renewing in 30 days"><p className="h3">{soon}</p></Card>
    </div>
  );
}

/** All assets: one card per owner (Logimax or the client), as in the prototype. */
function Grouped({ rows, me }: { rows: AssetRow[]; me: Me }) {
  const groups = new Map<string, AssetRow[]>();
  [...rows].sort((a, b) => a.name.localeCompare(b.name)).forEach((a) => {
    const k = ownerName(a);
    groups.set(k, [...(groups.get(k) ?? []), a]);
  });
  const names = [...groups.keys()].sort((a, b) => (a === 'Logimax' ? -1 : b === 'Logimax' ? 1 : a.localeCompare(b)));
  return (
    <>
      {names.map((n) => (
        <Card key={n} title={n} count={groups.get(n)!.length}>
          <div className="list">
            {groups.get(n)!.map((a) => (
              <a key={a.id} className="li" href={href('item', String(a.id))}>
                <span><b>{a.name}</b><small>{a.summary.length ? a.summary.join(' · ') : a.category.name}</small></span>
                <span className="chips">
                  <Chip>{a.category.name}</Chip>
                  <ExpiryChip iso={a.next_expiry} />
                  {a.status === 'archived' && <Chip kind="warn">Archived</Chip>}
                  {access(a, me)}
                </span>
              </a>
            ))}
          </div>
        </Card>
      ))}
    </>
  );
}

/** A category screen: the columns, sort and grouping chosen in Masters → Categories → Set up screen. */
function CategoryTable({ cat, rows, me }: { cat: CategoryFull; rows: AssetRow[]; me: Me }) {
  const cols = cat.screen.cols.filter((k) => k !== 'client' || cat.owner_type !== 'logimax');
  const label = (k: string) => cat.col_options.find((o) => o.key === k)?.label ?? k;
  const sorted = [...rows].sort((a, b) => {
    if (cat.screen.sort === 'client') return ownerName(a).localeCompare(ownerName(b)) || a.name.localeCompare(b.name);
    if (cat.screen.sort === 'expiry') return (a.next_expiry ?? '9999').localeCompare(b.next_expiry ?? '9999');
    return a.name.localeCompare(b.name);
  });
  const groupOf = (a: AssetRow) => cat.screen.group === 'owner' ? (a.owner === 'logimax' ? 'Logimax' : 'Clients')
    : cat.screen.group === 'client' ? ownerName(a) : '';
  const groups = new Map<string, AssetRow[]>();
  sorted.forEach((a) => groups.set(groupOf(a), [...(groups.get(groupOf(a)) ?? []), a]));

  const cell = (a: AssetRow, k: string): ReactNode => {
    switch (k) {
      case 'owner': return ownerName(a);
      case 'client': return a.client?.name ?? '—';
      case 'name': return <a href={href('item', String(a.id))}><b>{a.name}</b></a>;
      case 'committee': return a.committee ?? '—';
      case 'logins': return me.super || me.can.includes('secrets.reveal_scope') ? a.logins : `${a.held} of ${a.logins} yours`;
      case 'expiry': return <>{show({ type: 'date' } as never, a.next_expiry)} <ExpiryChip iso={a.next_expiry} /></>;
      default: {
        const { section, field } = fieldOf(cat, k);
        const v = a.values[section]?.[field?.key ?? ''];
        return <>{show(field, v)} {field?.track_expiry && typeof v === 'string' && <ExpiryChip iso={v} />}</>;
      }
    }
  };
  return (
    <>
      {[...groups].map(([g, items]) => (
        <Card key={g || 'all'} title={g || undefined} count={g ? items.length : undefined} flush>
          <div className="tw">
            <table>
              <thead><tr>{cols.map((k) => <th key={k}>{label(k)}</th>)}<th className="r">Open</th></tr></thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a.id}>
                    {cols.map((k) => <td key={k}>{cell(a, k)}</td>)}
                    <td className="r"><a className="btn sm" href={href('item', String(a.id))}>Open</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ))}
    </>
  );
}
