import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { errText } from './api';

export const LockIcon = () => (
  <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

export function Brand() {
  return (
    <div className="brand">
      <span className="logo"><LockIcon /></span>Asset Vault
    </div>
  );
}

export function Card({ title, count, actions, children, flush }: {
  title?: ReactNode; count?: number; actions?: ReactNode; children: ReactNode; flush?: boolean;
}) {
  return (
    <section className={`card${flush ? ' flush' : ''}`}>
      {title && (
        <h2 className="ct" style={flush ? { padding: '14px 18px 4px' } : undefined}>
          {title}{count != null && <span className="count">{count}</span>}
          {actions && <span className="acts">{actions}</span>}
        </h2>
      )}
      {children}
    </section>
  );
}

export function PageHead({ title, sub, actions, crumb }: {
  title: ReactNode; sub?: ReactNode; actions?: ReactNode; crumb?: ReactNode;
}) {
  return (
    <>
      {crumb && <nav className="crumb" aria-label="Breadcrumb">{crumb}</nav>}
      <div className="ph">
        <div><h1>{title}</h1>{sub && <p className="sub">{sub}</p>}</div>
        {actions && <div className="acts">{actions}</div>}
      </div>
    </>
  );
}

export function Field(props: {
  id: string; label: string; type?: string; value: string; onChange: (v: string) => void;
  autoComplete?: string; inputMode?: 'numeric' | 'text'; maxLength?: number; autoFocus?: boolean; disabled?: boolean;
  placeholder?: string; min?: string; hint?: ReactNode;
}) {
  return (
    <label className="fld" htmlFor={props.id}>
      <span>{props.label}</span>
      <input
        className="in" id={props.id} type={props.type ?? 'text'} value={props.value}
        onChange={(e) => props.onChange(e.target.value)} autoComplete={props.autoComplete ?? 'off'}
        inputMode={props.inputMode} maxLength={props.maxLength} autoFocus={props.autoFocus} disabled={props.disabled}
        placeholder={props.placeholder} min={props.min} spellCheck={false}
      />
      {props.hint && <span className="hint">{props.hint}</span>}
    </label>
  );
}

export function Select<T extends string | number>(props: {
  id: string; label?: string; value: T | ''; onChange: (v: string) => void;
  options: { value: T; label: string }[]; placeholder?: string; disabled?: boolean; small?: boolean;
}) {
  const sel = (
    <select className={`in${props.small ? ' sm' : ''}`} id={props.id} value={props.value}
      onChange={(e) => props.onChange(e.target.value)} disabled={props.disabled}
      aria-label={props.label ? undefined : props.placeholder}>
      {props.placeholder !== undefined && <option value="">{props.placeholder}</option>}
      {props.options.map((o) => <option key={String(o.value)} value={o.value}>{o.label}</option>)}
    </select>
  );
  if (!props.label) return sel;
  return <label className="fld" htmlFor={props.id}><span>{props.label}</span>{sel}</label>;
}

export function Check({ id, label, checked, onChange, disabled }: {
  id: string; label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <label className="ck" htmlFor={id}>
      <input type="checkbox" id={id} checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
      {label}
    </label>
  );
}

export function Err({ text }: { text: string | null }) {
  return text ? <p className="note bad" role="alert">{text}</p> : null;
}

export const Chip = ({ kind, children }: { kind?: 'acc' | 'warn' | 'bad' | 'good'; children: ReactNode }) =>
  <span className={`chip ${kind ?? ''}`}>{children}</span>;

export function Tabs<K extends string>({ tabs, current, onPick }: {
  tabs: [K, string][]; current: K; onPick: (k: K) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={k === current} className={`tab${k === current ? ' on' : ''}`}
          onClick={() => onPick(k)}>{l}</button>
      ))}
    </div>
  );
}

export function Modal({ title, sub, onClose, children }: {
  title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="ov" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <h2>{title}</h2>
        {sub && <p className="sub">{sub}</p>}
        {children}
      </div>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="login">
      <div className="lcard">
        <Brand />
        {children}
      </div>
    </div>
  );
}

// ---- toast ----
let toastTimer = 0;
export function toast(text: string) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('show'), 3200);
}

// ---- data loading ----

/** Loads data once and on reload(). Errors are kept as readable text. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const alive = useRef(true);
  const reload = useCallback(() => {
    setErr(null);
    load().then((d) => { if (alive.current) setData(d); }).catch((e: unknown) => { if (alive.current) setErr(errText(e)); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    alive.current = true;
    reload();
    return () => { alive.current = false; };
  }, [reload]);
  return { data, setData, err, reload };
}

/** Runs an action with a busy flag and a readable error. Returns true if it worked. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setErr(errText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, err, setErr, run };
}

export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso.length === 10 ? iso + 'T00:00:00' : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
