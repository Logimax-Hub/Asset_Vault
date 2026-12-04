/** Shapes returned by the masters API (backend/masters/api.py and templates.py). */

export interface Lookups {
  owner_types: { key: string; label: string }[];
  access_types: string[];
  field_types: { key: string; label: string }[];
  option_lists: { key: string; name: string; values: string[] }[];
  committees: { id: number; name: string }[];
  teams: { id: number; name: string }[];
  reminder_rules: { id: number; name: string; is_default: boolean }[];
}

export interface TField {
  id?: number;
  key?: string;
  label: string;
  type: string;
  option_list: string | null;
  required: boolean;
  track_expiry: boolean;
  show_in_list: boolean;
  searchable: boolean;
  active: boolean;
  in_use?: boolean;
  _k?: string; // key for React only, for rows not saved yet
}

export interface TSection {
  id?: number;
  key?: string;
  title: string;
  repeatable: boolean;
  holds_logins: boolean;
  fields: TField[];
  _k?: string;
}

export interface Screen {
  menu: boolean;
  label: string;
  order: number;
  desc: string;
  cols: string[];
  filters: string[];
  group: string;
  sort: string;
  tiles: boolean;
}

export interface CategoryRow {
  id: number;
  key: string;
  name: string;
  owner_type: string;
  access_type: string;
  product_api: boolean;
  active: boolean;
  exit_steps: string[];
  default_committee: number | null;
  default_committee_name: string | null;
  reminder_rule: number | null;
  reminder_rule_name: string | null;
  rotation_days: number | null;
  privileged_rotation_days: number | null;
  approval_steps: number;
  screen: Screen;
  section_count: number;
  field_count: number;
  in_use: boolean;
}

export interface CategoryFull extends CategoryRow {
  sections: TSection[];
  default_logins: { label: string; privileged: boolean; team: number | null }[];
  col_options: { key: string; label: string }[];
  filter_options: { key: string; label: string }[];
  lookups: Lookups;
}

export const SECRET_TYPES = new Set(['secret', 'secretnote']);
export const OWNER_LABEL: Record<string, string> = { client: 'Client', logimax: 'Logimax', both: 'Logimax or client' };

let seq = 0;
export const newKey = () => `n${++seq}`;
