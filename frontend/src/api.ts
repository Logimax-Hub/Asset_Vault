/** Small API client: same-origin JSON, CSRF header on every POST, readable errors. */

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly reason?: string) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Called for answers that change the whole page rather than one form: the session ended (401), an
 * office-IP or working-hours rule closed the Vault (403 "network"/"hours"), or the Vault password is due.
 */
type GlobalHandler = (e: ApiError) => void;
let onGlobal: GlobalHandler | null = null;
export const setGlobalErrorHandler = (h: GlobalHandler | null) => { onGlobal = h; };
const GLOBAL_REASONS = new Set(['network', 'hours', 'password_expired', 'idle']);

function readCookie(...names: string[]): string | null {
  for (const part of document.cookie.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k && names.includes(k)) return decodeURIComponent(v.join('='));
  }
  return null;
}

const csrfToken = () => readCookie('csrftoken', '__Host-vault_csrf');

async function ensureCsrf(): Promise<string> {
  let token = csrfToken();
  if (!token) {
    await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
    token = csrfToken();
  }
  if (!token) throw new ApiError('The Vault could not start a secure session. Reload the page.', 0);
  return token;
}

async function send<T>(path: string, init: RequestInit, quiet: boolean): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/${path}`, { credentials: 'same-origin', ...init });
  } catch {
    throw new ApiError("Can't reach the Vault. Check that it is running.", 0);
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = new ApiError(String(data.error ?? `Request failed (${res.status}).`), res.status, data.reason as string);
    if (!quiet && onGlobal && (res.status === 401 || GLOBAL_REASONS.has(err.reason ?? ''))) onGlobal(err);
    throw err;
  }
  return data as T;
}

/** GET when there is no body, POST with a JSON body otherwise. `quiet` skips the global handler. */
export async function api<T>(path: string, body?: unknown, opts: { quiet?: boolean } = {}): Promise<T> {
  const init: RequestInit = { headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    init.method = 'POST';
    init.headers = { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRFToken': await ensureCsrf() };
    init.body = JSON.stringify(body);
  }
  return send<T>(path, init, opts.quiet ?? false);
}

export async function upload<T>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.append('file', file);
  return send<T>(path, {
    method: 'POST', body: form, headers: { Accept: 'application/json', 'X-CSRFToken': await ensureCsrf() },
  }, false);
}

/** Downloads a file the API sends (CSV), without opening a new page. */
export async function download(path: string, fallbackName: string): Promise<void> {
  const res = await fetch(`/api/v1/${path}`, { credentials: 'same-origin' });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(String(data.error ?? `Download failed (${res.status}).`), res.status);
  }
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallbackName;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const errText = (e: unknown, fallback = 'Something went wrong. Try again.') =>
  e instanceof ApiError ? e.message : fallback;

// ---- shapes returned by the API ----

export interface KeyBundle {
  salt: string;
  ops: number;
  mem: number;
  public_key: string;
  enc_private_key: string;
  nonce: string;
  key_version: number;
}

export interface PasswordState {
  min_length: number;
  rotation_days: number;
  expires_on: string | null;
  days_left: number | null;
  change_required: boolean;
  remind: boolean;
}

export interface Me {
  username: string;
  full_name: string;
  email: string;
  role: string;
  role_label: string;
  super: boolean;
  mfa_enabled_at: string | null;
  idle_minutes: number;
  reveal_hide_seconds: number;
  can: string[];
  password: PasswordState;
  keys: KeyBundle;
}

export interface AuditRow {
  id: number;
  at: string;
  who: string;
  action: string;
  target: string;
  detail: string;
  ip: string | null;
}

export interface PersonRow {
  username: string;
  full_name: string;
  title: string;
  email: string;
  role: string;
  role_label: string;
  super: boolean;
  status: 'invited' | 'active' | 'locked' | 'ended' | 'inactive';
  status_label: string;
  groups: string[];
  mfa: boolean;
  account_ends_on: string | null;
  last_login: string | null;
}

export interface Scope {
  logimax: boolean;
  all_clients: boolean;
  clients: number[];
  all_categories: boolean;
  categories: number[];
}

export interface PersonDetail extends PersonRow {
  teams: number[];
  committees: { id: number; name: string; nda_signed_on: string | null }[];
  scope: Scope;
  scope_text: string;
  github_username: string;
  mfa_enabled_at: string | null;
  password_changed_at: string | null;
  password_expires_on: string | null;
  public_key: string | null;
  left_reason: string;
  created_at: string;
  created_by: string;
  emergency_until: string | null;
  warnings?: string[];
}

/** A role offered in the people form, with what the form shows for it (worked out from its permissions). */
export interface RoleOption {
  key: string; label: string; hint: string;
  super: boolean; scoped: boolean; teams: boolean; committees: boolean; github: boolean;
}

/** True when the person has any one of the actions. */
export const canAny = (me: Me, ...actions: string[]) => actions.some((a) => me.can.includes(a));

export interface PeopleOptions {
  roles: RoleOption[];
  teams: { id: number; name: string }[];
  committees: { id: number; name: string }[];
  clients: { id: number; name: string; code: string }[];
  categories: { id: number; name: string }[];
}
