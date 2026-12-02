import type { Me } from '../api';
import { go } from '../route';
import { PageHead, Tabs } from '../ui';
import { Builder } from './masters/Builder';
import { CategoriesTab } from './masters/Categories';
import { ClientsTab } from './masters/Clients';
import { CommitteesTab, OptionsTab, TeamsTab } from './masters/Groups';
import './masters/masters.css';

type Tab = 'clients' | 'categories' | 'committees' | 'teams' | 'options';
const TABS: [Tab, string, string][] = [
  ['clients', 'Clients', 'masters.clients'], ['categories', 'Categories & forms', 'masters.categories'],
  ['committees', 'Committees', 'masters.committees'], ['teams', 'Teams', 'masters.teams'],
  ['options', 'Option lists', 'masters.teams'],
];

/** Masters: clients, categories with their forms and screens, committees, teams, option lists. One permission each. */
export function MastersPage({ me, route }: { me: Me; route: string[] }) {
  const tabs = TABS.filter(([, , need]) => me.can.includes(need)).map(([k, label]) => [k, label] as [Tab, string]);
  const tab: Tab = tabs.some(([k]) => k === route[0]) ? (route[0] as Tab) : (tabs[0]?.[0] ?? 'clients');
  const catKey = tab === 'categories' ? route[1] : undefined;

  let body;
  if (catKey) body = <Builder key={catKey} catKey={catKey} tab={route[2] === 'screen' ? 'screen' : 'form'} />;
  else if (tab === 'categories') body = <CategoriesTab />;
  else if (tab === 'committees') body = <CommitteesTab />;
  else if (tab === 'teams') body = <TeamsTab />;
  else if (tab === 'options') body = <OptionsTab />;
  else body = <ClientsTab />;

  return (
    <>
      <PageHead title="Masters"
        sub="Clients, categories, their forms, their menu pages, committees and teams are all set here. Nothing is hard-coded." />
      <Tabs<Tab> tabs={tabs} current={tab} onPick={(k) => go('masters', k)} />
      {body}
    </>
  );
}
