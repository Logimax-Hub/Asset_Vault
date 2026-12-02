import { useEffect, useState } from 'react';
import { api, canAny, type AuditRow, type Me } from '../api';
import { fingerprint, fromB64 } from '../crypto/vaultCrypto';
import { href } from '../route';
import { Card, Chip, fmtDate, fmtDateTime, PageHead, useLoad } from '../ui';

interface AccessState { office_ip_rule: boolean; hours_rule: boolean; hours: string; emergency_until: string | null }

export function DashboardPage({ me }: { me: Me }) {
  const [fp, setFp] = useState('');
  const canAudit = me.can.includes('audit.view');
  const rulesAdmin = me.can.includes('settings.rules');
  const setsUp = canAny(me, 'people.manage', 'masters.clients', 'masters.categories', 'settings.rules', 'roles.manage');
  const audit = useLoad(() => (canAudit ? api<{ events: AuditRow[] }>('audit/events?limit=30') : Promise.resolve(null)), [canAudit]);
  const access = useLoad(() => api<AccessState>('auth/access'), []);

  useEffect(() => { void fromB64(me.keys.public_key).then(fingerprint).then(setFp); }, [me]);

  return (
    <>
      <PageHead title={`Welcome, ${me.full_name}`}
        sub="You are signed in with your Vault password and 2FA, and your keys are unlocked in this browser only." />
      {access.data?.emergency_until && (
        <p className="banner warn">You are in through emergency access until {fmtDateTime(access.data.emergency_until)}. The Vault admins and ISO are told each time you sign in with it.</p>
      )}
      {rulesAdmin && access.data && !access.data.office_ip_rule && (
        <p className="banner warn">
          <span>The office-IP rule is off, so the Vault can be reached from any network. Add the office IP and switch it on.</span>
          <a className="btn sm" href={href('settings')}>Open Settings</a>
        </p>
      )}
      <div className="grid">
        <Card title="Your account">
          <dl className="dl">
            <div><dt>Username</dt><dd className="mono">{me.username}</dd></div>
            <div><dt>Role</dt><dd>{me.role_label}</dd></div>
            <div><dt>Email</dt><dd>{me.email}</dd></div>
            <div><dt>2FA</dt><dd><Chip kind="good">On{me.mfa_enabled_at ? ` since ${fmtDate(me.mfa_enabled_at)}` : ''}</Chip></dd></div>
            <div><dt>Vault password</dt><dd>{me.password.expires_on ? `Change by ${fmtDate(me.password.expires_on)}` : 'No change date'}</dd></div>
          </dl>
        </Card>
        <Card title="Your keys">
          <dl className="dl one">
            <div><dt>Status</dt><dd><Chip kind="good">Unlocked in this browser</Chip></dd></div>
            <div><dt>Public key fingerprint</dt><dd className="mono">{fp || '…'}</dd></div>
          </dl>
          <p className="hint">Signs out after {me.idle_minutes} minutes without activity. A reload asks for your password again.</p>
        </Card>
        {access.data && (
          <Card title="Access rules">
            <dl className="dl one">
              <div><dt>Office-IP rule</dt><dd>{access.data.office_ip_rule ? <Chip kind="good">On</Chip> : <Chip kind="warn">Off</Chip>}</dd></div>
              <div><dt>Working-hours rule</dt><dd>{access.data.hours_rule ? <><Chip kind="good">On</Chip> {access.data.hours}</> : <Chip>Off</Chip>}</dd></div>
            </dl>
          </Card>
        )}
      </div>
      {setsUp && <SetupSteps me={me} />}
      {canAudit && (
        <Card title="Recent activity" actions={<button type="button" className="btn sm ghost" onClick={audit.reload}>Refresh</button>}>
          {audit.err && <p className="note bad">{audit.err}</p>}
          {!audit.data ? <p className="hint">Loading…</p> : (
            <div className="tw">
              <table>
                <thead><tr><th>When</th><th>Who</th><th>What</th><th>Target</th><th>Detail</th><th>IP</th></tr></thead>
                <tbody>
                  {audit.data.events.map((e) => (
                    <tr key={e.id}>
                      <td className="nowrap">{fmtDateTime(e.at)}</td><td>{e.who}</td><td>{e.action}</td>
                      <td>{e.target}</td><td>{e.detail}</td><td className="mono">{e.ip}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </>
  );
}

function SetupSteps({ me }: { me: Me }) {
  const all: [string, string, string, string][] = [
    ['Check roles and permissions', 'Roles & permissions. Starting ticks are from CR-1; change them to fit.', href('roles'), 'roles.manage'],
    ['Add the Super admin alert addresses', 'Settings → Super admin alerts. A second person hears about every reveal and rule change.', href('settings'), 'roles.manage'],
    ['Import the client list', 'Masters → Clients. Matched on the PM client code.', href('masters', 'clients'), 'masters.clients'],
    ['Check the categories and their forms', 'Masters → Categories. Fields, default logins, menu pages.', href('masters', 'categories'), 'masters.categories'],
    ['Set up teams and committees', 'Committees need 2 to 3 custodians, each with a signed NDA.', href('masters', 'committees'), 'masters.committees'],
    ['Add Vault users', 'People → Add user. Each gets an invite to set a password and 2FA.', href('people'), 'people.manage'],
    ['Switch on the access rules', 'Settings → add the office IP, then switch the office-IP rule on.', href('settings'), 'settings.rules'],
    ['Name the recovery key holders', 'Settings → 3 management people with Vault accounts, not the Super admin (D9, D13).', href('settings'), 'settings.recovery'],
  ];
  const steps = all.filter(([, , , need]) => me.can.includes(need));
  return (
    <Card title="Setting up the Vault">
      <div className="list">
        {steps.map(([t, s, h]) => (
          <a key={t} className="li" href={h}><span><b>{t}</b><small>{s}</small></span><span className="btn sm">Open</span></a>
        ))}
      </div>
    </Card>
  );
}
