/** Shapes returned by the assets API (backend/assets/api_json.py) and small helpers shared by the asset pages. */
import type { CategoryFull, TField } from '../masters/types';

export type Values = Record<string, unknown>;

export interface AssetRow {
  id: number;
  name: string;
  owner: 'client' | 'logimax';
  client: { id: number; code: string; name: string } | null;
  category: { key: string; name: string };
  committee: string | null;
  values: Record<string, Values>;
  summary: string[]; // values of the fields marked "Summary on All assets"
  search: string; // lower-case text the search box looks in
  next_expiry: string | null;
  status: 'active' | 'archived';
  logins: number;
  held: number;
}

export interface LoginInfo {
  id: number;
  uid: string;
  label: string;
  section: string;
  values: Values;
  privileged: boolean;
  key_version: number;
  secret_fields: string[];
  password_changed_at: string | null;
  i_hold: boolean;
  can_reveal: boolean;
  holders: number;
}

export interface AssetDetail extends AssetRow {
  rows: Record<string, Values[]>;
  template: CategoryFull;
  login_list: LoginInfo[];
  can_edit: boolean;
  can_archive: boolean;
  recipients: Recipient[];
  created_at: string; created_by: string | null;
  updated_at: string; updated_by: string | null;
  archived_at: string | null; archived_by: string | null; archive_reason: string;
}

export interface Recipient { username: string; full_name: string; public_key: string; reason: 'super_admin' | 'custodian' }

export interface FormOptions {
  categories: CategoryFull[];
  clients: { id: number; code: string; name: string }[];
  logimax: boolean;
  options: Record<string, string[]>;
  people: { username: string; full_name: string }[];
  recipients: Record<string, Recipient[]>;
}

export interface AssetMenu {
  total: number;
  can_add?: boolean;
  categories: { key: string; label: string; count: number }[];
}

export const ownerName = (a: AssetRow) => (a.owner === 'logimax' ? 'Logimax' : a.client?.name ?? 'Client');

/** Days from today to an ISO date (negative when past). */
export function daysTo(iso: string): number {
  const d = new Date(iso + 'T00:00:00');
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - t.getTime()) / 86_400_000);
}

/** The prototype's expiry chip: text and colour by how close the date is. */
export function expiry(iso: string | null): { text: string; kind?: 'bad' | 'warn' } | null {
  if (!iso) return null;
  const n = daysTo(iso);
  if (n < 0) return { text: `Expired ${-n} d ago`, kind: 'bad' };
  if (n === 0) return { text: 'Expires today', kind: 'bad' };
  if (n <= 60) return { text: `In ${n} days`, kind: n <= 7 ? 'bad' : n <= 30 ? 'warn' : undefined };
  return null;
}

/** A non-secret value as text, for lists and the asset page. */
export function show(f: TField | undefined, v: unknown): string {
  if (v === undefined || v === null || v === '') return '—';
  if (f?.type === 'yesno') return v ? 'Yes' : 'No';
  if (f?.type === 'date' && typeof v === 'string') {
    return new Date(v + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  return String(v);
}

/** The field a "f:<section>|<field>" column or filter points to. */
export function fieldOf(t: CategoryFull | undefined, key: string): { section: string; field?: TField } {
  const [sec, fk] = key.slice(2).split('|');
  const field = t?.sections.find((s) => s.key === sec)?.fields.find((f) => f.key === fk);
  return { section: sec ?? '', field };
}
