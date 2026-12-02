import { useEffect, useState, type FormEvent } from 'react';
import { api, type Me } from '../api';
import { Card, Check, Chip, Err, Field, fmtDateTime, PageHead, Select, toast, useAction, useLoad } from '../ui';

type Values = Record<string, unknown>;

interface Network { id: number; cidr: string; label: string; added_at: string }
interface Grant {
  id: number; username: string; full_name: string; lift_network: boolean; lift_hours: boolean; starts_at: string;
  ends_at: string; reason: string; granted_by: string; ended_at: string | null; live: boolean; use_count: number;
  last_used_at: string | null;
}
interface Rule {
  id: number; name: string; days: number[]; is_default: boolean; to_owner: boolean; to_custodians: boolean;
  to_assigned: boolean; to_iso: boolean; via_vault: boolean; via_email: boolean; via_pm: boolean;
}
interface Person { id: number; username: string; full_name: string; role_label: string; super: boolean }
interface Payload {
  values: Values; labels: Record<string, string>; groups: { id: string; title: string; keys: string[] }[];
  networks: Network[]; your_ip: string | null; your_ip_allowed: boolean; hours_text: string; emergency: Grant[];
  reminder_rules: Rule[]; people: Person[];
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const listText = (v: unknown) => (Array.isArray(v) ? v.join(', ') : '');
const parseList = (s: string) => s.split(/[,\s]+/).filter(Boolean).map(Number);

export function SettingsPage({ me }: { me: Me }) {
  const { data, setData, err } = useLoad(() => api<Payload>('settings/'), []);
  if (err) return <><PageHead title="Settings" /><p className="note bad">{err}</p></>;
  if (!data) return <><PageHead title="Settings" /><p className="hint">Loading…</p></>;
  const props = { data, setData };
  const can = (a: string) => me.can.includes(a);
  return (
    <>
      <PageHead title="Settings" sub="How the Vault behaves. Every change is written to the audit log; a change that loosens a rule also alerts ISO. You see the parts your role may change." />
      {can('roles.manage') && <SuperAlerts key={String(data.values['alerts.super_admin_emails'])} {...props} />}
      {can('settings.rules') && <OfficeIp {...props} />}
      {can('settings.rules') && <WorkingHours {...props} />}
      {can('emergency.grant') && <Emergency {...props} me={me} />}
      {can('settings.numbers') && (
        <>
          <div className="grid">
            {data.groups.map((g) => <NumberGroup key={g.id} group={g} {...props} />)}
          </div>
          <ReminderRules {...props} />
        </>
      )}
      {(can('settings.recovery') || can('github.settings')) && (
        <div className="grid">
          {can('settings.recovery') && <Holders {...props} />}
          {can('github.settings') && <GitHub {...props} />}
        </div>
      )}
    </>
  );
}

// ---------- Super admin alerts (Design section 11, D11) ----------

function SuperAlerts({ data, setData }: P) {
  const s = useSave(setData);
  const current = (data.values['alerts.super_admin_emails'] as string[]) ?? [];
  const [text, setText] = useState(current.join(', '));
  const list = text.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  return (
    <Card title="Super admin alerts" actions={current.length ? <Chip kind="good">{current.length} address{current.length === 1 ? '' : 'es'}</Chip> : <Chip kind="warn">None yet</Chip>}>
      <p className="sub">A second person is emailed whenever a Super admin reveals a password, changes roles and permissions, changes an access rule or gives emergency access, plus a daily summary of reveals. Use a director's company email. Needed before go-live.</p>
      <div className="form row">
        <Field id="sa-emails" label="Email addresses (comma between them)" value={text} onChange={setText} placeholder="director@company.com" />
        <button type="button" className="btn sm pri" disabled={s.busy}
          onClick={() => void s.save({ 'alerts.super_admin_emails': list }, 'Alert addresses saved.')}>Save</button>
      </div>
      <p className="hint">An address that is taken off the list is told by email, so nobody is removed quietly.</p>
      <Err text={s.err} />
    </Card>
  );
}

type P = { data: Payload; setData: (d: Payload) => void };

function useSave(setData: (d: Payload) => void) {
  const act = useAction();
  const save = (changes: Values, msg = 'Saved.') =>
    act.run(async () => { setData(await api<Payload>('settings/', { changes })); toast(msg); });
  const post = (path: string, body: unknown, msg: string) =>
    act.run(async () => { setData(await api<Payload>(`settings/${path}`, body)); toast(msg); });
  return { ...act, save, post };
}

// ---------- office-IP rule ----------

function OfficeIp({ data, setData }: P) {
  const s = useSave(setData);
  const [cidr, setCidr] = useState('');
  const [label, setLabel] = useState('');
  const on = data.values['access.office_ip.enabled'] === true;

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await s.post('networks', { cidr, label }, 'Address added. ISO was told.')) { setCidr(''); setLabel(''); }
  }
  return (
    <Card title="Office-IP rule" actions={<span className="switch">{on ? <Chip kind="good">On</Chip> : <Chip kind="warn">Off</Chip>}
      <button type="button" className={`btn sm${on ? ' dng' : ' pri'}`} disabled={s.busy}
        onClick={() => void s.save({ 'access.office_ip.enabled': !on }, on ? 'Office-IP rule switched off. ISO was told.' : 'Office-IP rule switched on.')}>
        {on ? 'Switch off' : 'Switch on'}</button></span>}>
      <p className="sub">Only requests from these addresses get in: the office static IP now, the VPN range later. Others see "not available from this network". Use emergency access rather than switching the rule off.</p>
      <p className="hint">Your address now: <span className="mono">{data.your_ip ?? 'unknown'}</span>{' '}
        {data.your_ip_allowed ? <Chip kind="good">On the list</Chip> : <Chip kind="warn">Not on the list</Chip>}</p>
      <div className="tw">
        <table>
          <thead><tr><th>Address or range</th><th>Name</th><th>Added</th><th className="r" /></tr></thead>
          <tbody>
            {!data.networks.length && <tr><td colSpan={4} className="muted">No addresses yet. Add the office static IP before switching the rule on.</td></tr>}
            {data.networks.map((n) => (
              <tr key={n.id}>
                <td className="mono">{n.cidr}</td><td>{n.label}</td><td>{fmtDateTime(n.added_at)}</td>
                <td className="r"><button type="button" className="btn sm dng" disabled={s.busy}
                  onClick={() => void s.post(`networks/${n.id}/remove`, {}, 'Address removed.')}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="form row" onSubmit={add}>
        <Field id="ip-c" label="IP address or range" value={cidr} onChange={setCidr} placeholder="203.0.113.10 or 203.0.113.0/29" />
        <Field id="ip-l" label="Name" value={label} onChange={setLabel} placeholder="Office static IP" />
        <button className="btn" disabled={s.busy || !cidr.trim()}>Add address</button>
      </form>
      <Err text={s.err} />
    </Card>
  );
}

// ---------- working-hours rule ----------

function WorkingHours({ data, setData }: P) {
  const s = useSave(setData);
  const v = data.values;
  const on = v['access.hours.enabled'] === true;
  const [days, setDays] = useState<number[]>(v['access.hours.days'] as number[]);
  const [start, setStart] = useState(String(v['access.hours.start']));
  const [end, setEnd] = useState(String(v['access.hours.end']));
  useEffect(() => {
    setDays(v['access.hours.days'] as number[]); setStart(String(v['access.hours.start'])); setEnd(String(v['access.hours.end']));
  }, [v]);

  return (
    <Card title="Working-hours rule" actions={<span className="switch">{on ? <Chip kind="good">On</Chip> : <Chip>Off</Chip>}
      <button type="button" className={`btn sm${on ? ' dng' : ' pri'}`} disabled={s.busy}
        onClick={() => void s.save({ 'access.hours.enabled': !on }, on ? 'Working-hours rule switched off. ISO was told.' : 'Working-hours rule switched on.')}>
        {on ? 'Switch off' : 'Switch on'}</button></span>}>
      <p className="sub">The Vault opens only on these days and hours, India time. At closing time open sessions end. Scheduled jobs keep running. Off during development; on in production.</p>
      <div className="ckrow">
        {DAYS.map((d, i) => (
          <Check key={d} id={`wd-${i}`} label={d} checked={days.includes(i)}
            onChange={(c) => setDays(c ? [...days, i].sort() : days.filter((x) => x !== i))} />
        ))}
      </div>
      <div className="form row">
        <Field id="wh-s" label="Opens at" type="time" value={start} onChange={setStart} />
        <Field id="wh-e" label="Closes at" type="time" value={end} onChange={setEnd} />
        <button type="button" className="btn" disabled={s.busy}
          onClick={() => void s.save({ 'access.hours.days': days, 'access.hours.start': start, 'access.hours.end': end })}>Save hours</button>
      </div>
      <p className="hint">Now: {data.hours_text}.</p>
      <Err text={s.err} />
    </Card>
  );
}

// ---------- emergency access ----------

function Emergency({ data, setData, me }: P & { me: Me }) {
  const s = useSave(setData);
  const max = Number(data.values['access.emergency.max_hours']);
  const [who, setWho] = useState('');
  const [net, setNet] = useState(true);
  const [hrs, setHrs] = useState(false);
  const [hours, setHours] = useState('4');
  const [reason, setReason] = useState('');
  const others = data.people.filter((p) => p.username !== me.username);

  async function give(e: FormEvent) {
    e.preventDefault();
    const ok = await s.post('emergency', { username: who, lift_network: net, lift_hours: hrs, hours: Number(hours), reason },
      'Emergency access given. Admins and ISO were told.');
    if (ok) { setWho(''); setReason(''); }
  }
  return (
    <Card title="Emergency access" count={data.emergency.filter((g) => g.live).length}>
      <p className="sub">Lets one named person in outside the office network, outside working hours, or both, for up to {max} hours. They still need their password and 2FA, and all their normal permissions still apply. It ends by itself; admins and ISO are told when it is given and each time it is used.</p>
      <form className="form" onSubmit={give}>
        <div className="fgrid">
          <Select id="em-who" label="Person" value={who} onChange={setWho} placeholder="Choose…"
            options={others.map((p) => ({ value: p.username, label: `${p.full_name} · ${p.role_label}` }))} />
          <Field id="em-h" label={`For how many hours (1 to ${max})`} type="number" value={hours} onChange={setHours} />
        </div>
        <div className="ckrow">
          <Check id="em-net" label="Outside the office network" checked={net} onChange={setNet} />
          <Check id="em-hrs" label="Outside working hours" checked={hrs} onChange={setHrs} />
        </div>
        <Field id="em-r" label="Reason" value={reason} onChange={setReason} placeholder="e.g. Production server down, working from home tonight" />
        <div><button className="btn pri" disabled={s.busy || !who}>Give emergency access</button></div>
      </form>
      <Err text={s.err} />
      {data.emergency.length > 0 && (
        <div className="tw">
          <table>
            <thead><tr><th>Person</th><th>Lifts</th><th>Until</th><th>Reason</th><th>Given by</th><th className="r">Used</th><th className="r" /></tr></thead>
            <tbody>
              {data.emergency.map((g) => (
                <tr key={g.id}>
                  <td>{g.full_name}</td>
                  <td>{[g.lift_network && 'Network', g.lift_hours && 'Hours'].filter(Boolean).join(' + ')}</td>
                  <td className="nowrap">{fmtDateTime(g.ended_at ?? g.ends_at)} {g.live ? <Chip kind="warn">Live</Chip> : <Chip>{g.ended_at ? 'Ended early' : 'Ended'}</Chip>}</td>
                  <td>{g.reason}</td><td>{g.granted_by}</td><td className="r">{g.use_count}</td>
                  <td className="r">{g.live && <button type="button" className="btn sm dng" disabled={s.busy}
                    onClick={() => void s.post(`emergency/${g.id}/end`, {}, 'Emergency access ended.')}>End now</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ---------- number settings ----------

function NumberGroup({ group, data, setData }: P & { group: Payload['groups'][number] }) {
  const s = useSave(setData);
  const init = () => Object.fromEntries(group.keys.map((k) => [k, Array.isArray(data.values[k]) ? listText(data.values[k]) : String(data.values[k])]));
  const [draft, setDraft] = useState<Record<string, string>>(init);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setDraft(init()), [data.values]);
  const changed = group.keys.filter((k) => draft[k] !== (Array.isArray(data.values[k]) ? listText(data.values[k]) : String(data.values[k])));

  function submit(e: FormEvent) {
    e.preventDefault();
    const changes: Values = {};
    for (const k of changed) changes[k] = Array.isArray(data.values[k]) ? parseList(draft[k] ?? "") : Number(draft[k]);
    void s.save(changes);
  }
  return (
    <Card title={group.title}>
      <form className="form" onSubmit={submit}>
        {group.keys.map((k) => (
          <label key={k} className="srow" htmlFor={`set-${k}`}>
            <span>{data.labels[k]}</span>
            <input id={`set-${k}`} className={`in sm${Array.isArray(data.values[k]) ? '' : ' num'}`} value={draft[k]}
              inputMode="numeric" onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
          </label>
        ))}
        {group.id === 'rotation' && <p className="hint">A category can set its own period in Masters → Categories; a single login can override it later.</p>}
        {group.id === 'password' && <p className="hint">NIST advises against forced changes; ISO 27001 accepts either if written down. Rotation is on because it was decided (Design D4). 0 switches it off.</p>}
        <Err text={s.err} />
        <div><button className="btn sm" disabled={s.busy || !changed.length}>Save</button></div>
      </form>
    </Card>
  );
}

// ---------- renewal reminder rules ----------

const TO: [keyof Rule, string][] = [['to_owner', 'Owner'], ['to_custodians', 'Custodians'], ['to_assigned', 'Assigned person'], ['to_iso', 'ISO manager']];
const VIA: [keyof Rule, string][] = [['via_vault', 'Vault'], ['via_email', 'Email'], ['via_pm', 'PM notification']];
const NEW_RULE: Omit<Rule, 'id' | 'is_default'> = {
  name: '', days: [30, 15, 7, 1], to_owner: true, to_custodians: true, to_assigned: false, to_iso: false,
  via_vault: true, via_email: true, via_pm: false,
};

function ReminderRules({ data, setData }: P) {
  const s = useSave(setData);
  const [adding, setAdding] = useState(false);
  return (
    <Card title="Renewal reminders" count={data.reminder_rules.length}
      actions={<button type="button" className="btn sm" onClick={() => setAdding(true)}>+ Add rule</button>}>
      <div className="tw">
        <table>
          <thead><tr><th>Rule</th><th>Days before expiry</th><th>Send to</th><th>Channels</th><th className="r" /></tr></thead>
          <tbody>
            {data.reminder_rules.map((r) => <RuleRow key={r.id} rule={r} s={s} />)}
            {adding && <RuleRow rule={{ ...NEW_RULE, id: 0, is_default: false }} s={s} onDone={() => setAdding(false)} />}
          </tbody>
        </table>
      </div>
      <Err text={s.err} />
      <p className="hint">A category can use its own rule (Masters → Categories). Messages carry the asset name, owner, expiry date and a Vault link only. WhatsApp comes after integration.</p>
    </Card>
  );
}

function RuleRow({ rule, s, onDone }: { rule: Rule; s: ReturnType<typeof useSave>; onDone?: () => void }) {
  const [r, setR] = useState(rule);
  const [days, setDays] = useState(listText(rule.days));
  useEffect(() => { setR(rule); setDays(listText(rule.days)); }, [rule]);
  const dirty = !rule.id || JSON.stringify({ ...r, days: parseList(days) }) !== JSON.stringify(rule);
  const save = async () => {
    const ok = await s.post(rule.id ? `reminders/${rule.id}` : 'reminders', { ...r, days: parseList(days) }, 'Reminder rule saved.');
    if (ok && onDone) onDone();
  };
  return (
    <tr>
      <td><input className="in sm" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} aria-label="Rule name" placeholder="Rule name" />
        {rule.is_default && <span className="tsub">Default rule</span>}</td>
      <td><input className="in sm" value={days} onChange={(e) => setDays(e.target.value)} aria-label="Days before expiry" /></td>
      <td>{TO.map(([k, l]) => <div key={k}><Check id={`r${rule.id}-${k}`} label={l} checked={r[k] as boolean} onChange={(v) => setR({ ...r, [k]: v })} /></div>)}</td>
      <td>{VIA.map(([k, l]) => <div key={k}><Check id={`r${rule.id}-${k}`} label={l} checked={r[k] as boolean} onChange={(v) => setR({ ...r, [k]: v })} /></div>)}
        <div><Check id={`r${rule.id}-wa`} label="WhatsApp (after integration)" checked={false} onChange={() => undefined} disabled /></div></td>
      <td className="r nowrap">
        <button type="button" className="btn sm" disabled={s.busy || !dirty} onClick={() => void save()}>Save</button>
        {rule.id ? !rule.is_default && <> <button type="button" className="btn sm dng" disabled={s.busy}
          onClick={() => void s.post(`reminders/${rule.id}/remove`, {}, 'Reminder rule removed.')}>Remove</button></>
          : <> <button type="button" className="btn sm ghost" onClick={onDone}>Cancel</button></>}
      </td>
    </tr>
  );
}

// ---------- recovery key holders ----------

function Holders({ data, setData }: P) {
  const s = useSave(setData);
  const current = (data.values['recovery.holders'] as number[]) ?? [];
  const [ids, setIds] = useState<string[]>(() => [0, 1, 2].map((i) => (current[i] ? String(current[i]) : '')));
  const opts = data.people.filter((p) => !p.super).map((p) => ({ value: String(p.id), label: `${p.full_name} · ${p.role_label}` }));
  return (
    <Card title="Recovery key holders">
      <p className="sub">Any 2 of the 3 approve a recovery of a forgotten Vault password. Use management people with Vault accounts. A Super admin, a developer or the AWS admin can't be one (Design D9, D13).</p>
      {[0, 1, 2].map((i) => (
        <Select key={i} id={`kh-${i}`} label={`Holder ${i + 1}`} value={ids[i] ?? ""} placeholder="Choose…" options={opts}
          onChange={(v) => setIds(ids.map((x, j) => (j === i ? v : x)))} />
      ))}
      <Err text={s.err} />
      <div><button type="button" className="btn sm" disabled={s.busy || ids.some((x) => !x)}
        onClick={() => void s.save({ 'recovery.holders': ids.map(Number) })}>Save holders</button></div>
    </Card>
  );
}

// ---------- GitHub ----------

function GitHub({ data, setData }: P) {
  const s = useSave(setData);
  const mode = data.values['github.mode'];
  return (
    <Card title="GitHub">
      <label className="ck" htmlFor="gm-a"><input type="radio" name="gm" id="gm-a" checked={mode === 'auto'} disabled={s.busy}
        onChange={() => void s.save({ 'github.mode': 'auto' })} /> Automatic: a GitHub App adds and removes team members</label>
      <label className="ck" htmlFor="gm-m"><input type="radio" name="gm" id="gm-m" checked={mode === 'manual'} disabled={s.busy}
        onChange={() => void s.save({ 'github.mode': 'manual' })} /> Manual with proof</label>
      <p className="hint">The daily check runs in both modes. GitHub access itself comes in the GitHub phase.</p>
      <Err text={s.err} />
    </Card>
  );
}
