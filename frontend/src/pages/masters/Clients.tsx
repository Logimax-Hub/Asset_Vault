import { useState, type FormEvent } from 'react';
import { api, download, errText, upload } from '../../api';
import { Card, Chip, Err, Modal, fmtDate, fmtDateTime, toast, useAction, useLoad } from '../../ui';

interface ClientRow { id: number; code: string; name: string; status: string; source: string; updated_at: string; assets: number }
interface Counts { new: number; update: number; same: number; skip: number }
interface ImportSummary { id: number; file_name: string; uploaded_by: string; uploaded_at: string; status: string; counts: Counts }
interface ImportRow { line: number; code: string; name: string; status: string; action: string; reason: string; changes: string[] }
interface ImportPreview extends ImportSummary { rows: ImportRow[]; not_in_file: number }

const RESULT: Record<string, [string, 'good' | 'acc' | undefined]> = {
  new: ['New', 'good'], update: ['Update', 'acc'], same: ['No change', undefined],
};

export function ClientsTab() {
  const { data, err, reload } = useLoad(() => api<{ clients: ClientRow[]; imports: ImportSummary[] }>('masters/clients'));
  const [picking, setPicking] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const act = useAction();

  async function get(path: string, name: string) {
    try {
      await download(path, name);
    } catch (e) {
      toast(errText(e));
    }
  }

  if (preview) {
    return <PreviewCard imp={preview} onDone={() => { setPreview(null); reload(); }} />;
  }

  return (
    <>
      <div className="acts">
        <button type="button" className="btn pri" onClick={() => setPicking(true)}>Import clients</button>
        <button type="button" className="btn" onClick={() => void get('masters/clients/template.csv', 'vault-clients-template.csv')}>
          Download template
        </button>
        <button type="button" className="btn" onClick={() => void get('masters/clients/export.csv', 'vault-clients.csv')}>
          Export
        </button>
      </div>
      <p className="note acc">
        PM sync is not connected yet, so clients come in by file import. Rows are matched on the PM client code, so the
        PM sync later updates these same clients instead of adding them again. Import never deletes a client; set its
        status to Inactive in the file instead.
      </p>
      <Err text={err ?? act.err} />
      <Card flush title="Clients" count={data?.clients.length}>
        {!data ? <p className="hint" style={{ padding: 18 }}>Loading…</p> : data.clients.length === 0 ? (
          <p className="empty" style={{ padding: '4px 18px 18px' }}>No clients yet. Import the client list from PM.</p>
        ) : (
          <div className="tw">
            <table>
              <thead><tr><th>PM client code</th><th>Client</th><th>Status</th><th className="r">Assets</th><th>Last updated</th></tr></thead>
              <tbody>
                {data.clients.map((c) => (
                  <tr key={c.id}>
                    <td className="mono">{c.code}</td>
                    <td><b>{c.name}</b></td>
                    <td>{c.status === 'active' ? <Chip kind="good">Active</Chip> : <Chip>Inactive</Chip>}</td>
                    <td className="r">{c.assets}</td>
                    <td>{fmtDate(c.updated_at)} · {c.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {data && (
        <Card title="Import history" count={data.imports.length}>
          {data.imports.length === 0 ? <p className="empty">No imports yet.</p> : (
            <div className="tw">
              <table>
                <thead><tr><th>When</th><th>By</th><th>File</th><th className="r">New</th><th className="r">Updated</th><th className="r">No change</th><th className="r">Skipped</th></tr></thead>
                <tbody>
                  {data.imports.map((x) => (
                    <tr key={x.id}>
                      <td className="nowrap">{fmtDateTime(x.uploaded_at)}</td><td>{x.uploaded_by}</td>
                      <td className="mono">{x.file_name}</td><td className="r">{x.counts.new}</td>
                      <td className="r">{x.counts.update}</td><td className="r">{x.counts.same}</td><td className="r">{x.counts.skip}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
      {picking && <ImportModal onClose={() => setPicking(false)} onPreview={(p) => { setPicking(false); setPreview(p); }} />}
    </>
  );
}

function ImportModal({ onClose, onPreview }: { onClose: () => void; onPreview: (p: ImportPreview) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const act = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) return act.setErr('Choose a .csv or .xlsx file.');
    if (file.size > 2 * 1024 * 1024) return act.setErr('The file is over 2 MB.');
    const box: { p: ImportPreview | null } = { p: null };
    const ok = await act.run(async () => { box.p = await upload<ImportPreview>('masters/clients/import', file); });
    if (ok && box.p) onPreview(box.p);
  }

  return (
    <Modal title="Import clients" onClose={onClose}
      sub="A CSV or Excel (.xlsx) file with three columns: client_code (the PM client code), client_name, status (Active or Inactive). Export it from PM's client list, or fill in the template.">
      <form className="form" onSubmit={submit}>
        <label className="fld" htmlFor="impf">
          <span>File (.csv or .xlsx, up to 2 MB and 5,000 rows)</span>
          <input className="in" id="impf" type="file" accept=".csv,.xlsx,text/csv"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <p className="hint">Nothing is saved yet. The next step shows what each row will do.</p>
        <Err text={act.err} />
        <div className="mf">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn pri" disabled={act.busy}>{act.busy ? 'Checking…' : 'Check the file'}</button>
        </div>
      </form>
    </Modal>
  );
}

function PreviewCard({ imp, onDone }: { imp: ImportPreview; onDone: () => void }) {
  const act = useAction();
  const c = imp.counts;
  const go = c.new + c.update;

  async function confirm() {
    const box: { p: ImportPreview | null } = { p: null };
    const ok = await act.run(async () => { box.p = await api<ImportPreview>(`masters/clients/import/${imp.id}/confirm`, {}); });
    if (ok && box.p) {
      const d = box.p.counts;
      toast(`${d.new} new, ${d.update} updated.${d.skip ? ` ${d.skip} skipped: fix them in the file and import again.` : ''}`);
      onDone();
    }
  }

  async function cancel() {
    await act.run(() => api(`masters/clients/import/${imp.id}/cancel`, {}));
    onDone();
  }

  return (
    <Card title={`Check before importing · ${imp.file_name}`}>
      <div className="chips">
        <Chip kind="good">{c.new} new</Chip><Chip kind="acc">{c.update} to update</Chip>
        <Chip>{c.same} no change</Chip><Chip kind="bad">{c.skip} skipped</Chip>
      </div>
      {imp.not_in_file > 0 && (
        <p className="hint">
          {imp.not_in_file} existing client{imp.not_in_file > 1 ? 's are' : ' is'} not in this file and
          stay{imp.not_in_file > 1 ? '' : 's'} as {imp.not_in_file > 1 ? 'they are' : 'it is'}. Import never deletes.
        </p>
      )}
      <div className="tw">
        <table>
          <thead><tr><th className="r">Line</th><th>PM client code</th><th>Client</th><th>Status</th><th>Result</th></tr></thead>
          <tbody>
            {imp.rows.map((r) => {
              const res = RESULT[r.action];
              return (
                <tr key={r.line}>
                  <td className="r muted">{r.line}</td>
                  <td className="mono">{r.code || '—'}</td>
                  <td>{r.name || '—'}</td>
                  <td>{r.status}</td>
                  <td>
                    {res ? <Chip kind={res[1]}>{res[0]}</Chip> : <Chip kind="bad">Skipped</Chip>}{' '}
                    <span className="muted">{r.action === 'skip' ? r.reason : r.changes.join(' · ')}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Err text={act.err} />
      <div className="acts">
        <button type="button" className="btn pri" disabled={!go || act.busy} onClick={() => void confirm()}>
          Import {go} row{go === 1 ? '' : 's'}
        </button>
        <button type="button" className="btn" disabled={act.busy} onClick={() => void cancel()}>Cancel</button>
      </div>
      <p className="hint">Nothing is saved until you press Import. Fix the skipped rows in the file and import it again; rows already imported come back as No change.</p>
    </Card>
  );
}
