import { useEffect, useState } from 'react';
import { api, canAny, type Me } from './api';
import { AssetForm, AssetList, AssetView } from './pages/assets';
import type { AssetMenu } from './pages/assets/types';
import { AccountPage } from './pages/Account';
import { DashboardPage } from './pages/Dashboard';
import { MastersPage } from './pages/Masters';
import { PeoplePage, PersonPage } from './pages/People';
import { RolesPage } from './pages/Roles';
import { SettingsPage } from './pages/Settings';
import { href, useRoute } from './route';
import { Brand, PageHead } from './ui';

interface NavItem { key: string; label: string; need?: string[]; group?: string }

export const MASTERS_ACTIONS = ['masters.clients', 'masters.categories', 'masters.committees', 'masters.teams'];
export const SETTINGS_ACTIONS = ['settings.rules', 'emergency.grant', 'settings.numbers', 'settings.recovery', 'github.settings', 'roles.manage'];

// A page shows when the person's role has any one of its permissions (CR-1).
const NAV: NavItem[] = [
  { key: '', label: 'Dashboard' },
  { key: 'people', label: 'People & leavers', need: ['people.view'], group: 'Setup' },
  { key: 'masters', group: 'Setup', label: 'Masters', need: MASTERS_ACTIONS },
  { key: 'settings', group: 'Setup', label: 'Settings', need: SETTINGS_ACTIONS },
  { key: 'roles', group: 'Setup', label: 'Roles & permissions', need: ['roles.manage'] },
  { key: 'account', group: 'Setup', label: 'My account' },
];

/** The signed-in app: sidebar menu by permission, and the page for the current route. */
export function Layout({ me, onMe, onSignOut }: { me: Me; onMe: (me: Me) => void; onSignOut: () => void }) {
  const route = useRoute();
  const can = (need?: string[]) => !need || canAny(me, ...need);
  const items = NAV.filter((n) => can(n.need));
  const top = route[0] ?? '';

  // A due Vault password comes before anything else (Design section 9A).
  if (me.password.change_required) {
    return (
      <div className="app">
        <Side items={[]} current="account" me={me} onSignOut={onSignOut} />
        <main className="main">
          <AccountPage me={me} onMe={onMe} forced />
        </main>
      </div>
    );
  }

  let page;
  if (top === '') page = <DashboardPage me={me} />;
  else if (top === 'list' && can(['assets.view'])) page = <AssetList me={me} categoryKey={route[1]} />;
  else if (top === 'new' && can(['assets.edit'])) page = <AssetForm me={me} categoryKey={route[1]} />;
  else if (top === 'item' && /^\d+$/.test(route[1] ?? '') && route[2] === 'edit' && can(['assets.edit'])) {
    page = <AssetForm me={me} assetId={Number(route[1])} key={`edit-${route[1]}`} />;
  } else if (top === 'item' && /^\d+$/.test(route[1] ?? '') && can(['assets.view'])) page = <AssetView me={me} assetId={Number(route[1])} />;
  else if (top === 'account') page = <AccountPage me={me} onMe={onMe} />;
  else if (top === 'people' && can(['people.view'])) {
    page = route[1] ? <PersonPage me={me} username={route[1]} /> : <PeoplePage me={me} />;
  } else if (top === 'masters' && can(MASTERS_ACTIONS)) page = <MastersPage me={me} route={route.slice(1)} />;
  else if (top === 'settings' && can(SETTINGS_ACTIONS)) page = <SettingsPage me={me} />;
  else if (top === 'roles' && can(['roles.manage'])) page = <RolesPage me={me} />;
  else page = <NoAccess />;

  return (
    <div className="app">
      <Side items={items} current={top} sub={route[1]} me={me} onSignOut={onSignOut} />
      <main className="main">
        {me.password.remind && top !== 'account' && (
          <p className="banner warn">
            <span>Your Vault password is due for a change in {me.password.days_left} day{me.password.days_left === 1 ? '' : 's'}.</span>
            <a className="btn sm" href={href('account')}>Change it now</a>
          </p>
        )}
        {page}
      </main>
    </div>
  );
}

function Side({ items, current, sub, me, onSignOut }: {
  items: NavItem[]; current: string; sub?: string; me: Me; onSignOut: () => void;
}) {
  const menu = useAssetMenu(me, current, sub);
  const link = (key: string, label: string, on: boolean, count?: number, indent?: boolean) => (
    <a key={key} href={key} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}
      style={indent ? { paddingLeft: 24, fontSize: 13.5 } : undefined}>
      <span>{label}</span>{count !== undefined && <span className="count">{count}</span>}
    </a>
  );
  const top = items.filter((n) => !n.group);
  const setup = items.filter((n) => n.group);
  return (
    <aside className="side">
      <Brand />
      <nav className="nav" aria-label="Main">
        {top.map((n) => link(href(...(n.key ? [n.key] : [])), n.label, current === n.key))}
        {menu && (
          <>
            <div className="side-h">Assets</div>
            {link(href('list'), 'All assets', current === 'list' && !sub, menu.total)}
            {menu.categories.map((c) => link(href('list', c.key), c.label, current === 'list' && sub === c.key, c.count, true))}
          </>
        )}
        {setup.length > 0 && <div className="side-h">Setup</div>}
        {setup.map((n) => link(href(n.key), n.label, current === n.key))}
      </nav>
      <div className="who">
        <b>{me.full_name}</b><span>{me.role_label}</span>
        <button type="button" onClick={onSignOut}>Sign out</button>
      </div>
    </aside>
  );
}

/** The Assets part of the menu, with counts. Reloaded on every page change so the counts stay right. */
function useAssetMenu(me: Me, current: string, sub?: string): AssetMenu | null {
  const [menu, setMenu] = useState<AssetMenu | null>(null);
  const allowed = canAny(me, 'assets.view');
  useEffect(() => {
    if (!allowed) return;
    api<AssetMenu>('assets/menu', undefined, { quiet: true }).then(setMenu).catch(() => setMenu(null));
  }, [allowed, current, sub]);
  return allowed ? menu : null;
}

function NoAccess() {
  return (
    <>
      <PageHead title="No access" />
      <div className="card">
        <p className="empty">Your role can't open this page. The server checks this too, so hiding the menu is not the only guard.</p>
      </div>
    </>
  );
}
