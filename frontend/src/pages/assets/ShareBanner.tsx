/**
 * Super admin only: logins saved before someone became a Super admin or joined a committee have no sealed copy
 * for them yet (decision D11). This browser opens its own copy of each item key and seals it to them.
 * The server never sees an item key; it only checks each copy goes to a person who must hold one.
 */
import { useState, type FormEvent } from 'react';
import { api } from '../../api';
import { fromB64, sealTo, toB64, wipe } from '../../crypto/vaultCrypto';
import { openItemKey } from '../../keys';
import { Err, Field, Modal, toast, useAction, useLoad } from '../../ui';

interface ShareItem {
  login: number; uid: string; label: string; asset: string; key_version: number; sealed_key: string;
  missing: { username: string; full_name: string; public_key: string; reason: string }[];
}

export function ShareBanner() {
  const { data, reload } = useLoad(() => api<{ items: ShareItem[]; total: number }>('assets/share', undefined, { quiet: true }), []);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const act = useAction();
  if (!data || !data.total) return null;
  const people = [...new Set(data.items.flatMap((i) => i.missing.map((m) => m.full_name)))];

  async function share(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(async () => {
      const copies: { login: number; username: string; key_version: number; sealed_key: string }[] = [];
      for (const it of data!.items) {
        const item = await openItemKey(await fromB64(it.sealed_key));
        try {
          for (const m of it.missing) {
            copies.push({ login: it.login, username: m.username, key_version: it.key_version,
              sealed_key: await toB64(await sealTo(item, await fromB64(m.public_key))) });
          }
        } finally {
          await wipe(item);
        }
      }
      const r = await api<{ shared: number }>('assets/share', { code: code.trim(), copies });
      toast(`Shared ${r.shared} login key(s). The change is in the audit log.`);
    });
    if (ok) {
      setOpen(false);
      setCode('');
      reload();
    }
  }

  return (
    <>
      <p className="banner warn">
        <span>{data.total} login{data.total === 1 ? '' : 's'} can't be opened yet by {people.join(', ')}
          {' '}(new Super admin or custodian). Share them from your browser.</span>
        <button type="button" className="btn sm" onClick={() => setOpen(true)}>Share now</button>
      </p>
      {open && (
        <Modal title="Share logins" onClose={() => setOpen(false)}
          sub={`Your browser opens each login's key and locks a copy to ${people.join(', ')}. Enter a fresh 2FA code.`}>
          <form className="form" onSubmit={share}>
            <Field id="sh-code" label="2FA code" value={code} onChange={setCode} inputMode="numeric" maxLength={6}
              autoComplete="one-time-code" autoFocus />
            {data.total > data.items.length && <p className="hint">This shares the first {data.items.length}. Run it again for the rest.</p>}
            <Err text={act.err} />
            <div className="mf">
              <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
              <button type="submit" className="btn pri" disabled={act.busy || code.trim().length !== 6}>
                {act.busy ? 'Sharing…' : 'Share'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
