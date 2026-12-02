// Asset Vault — Change request CR-1: roles and permissions you set on screen, and a Super admin role.
// One source for both outputs: build.mjs turns this into docs/cr-1-roles-permissions.html and .docx.
// Inline markup in strings: **bold** and `code`.
// Change rule: nothing here changes without the project owner's confirmation; every change adds a row to `changelog`.
// Once approved, the agreed parts move into the Design document v2.0 (sections 9, 10, 11, 16).

export const meta = {
  file: 'cr-1-roles-permissions',
  title: 'CR-1 Roles and Permissions',
  short: 'CR-1 Roles and permissions',
  eyebrow: 'Asset Vault · Change request CR-1',
  subtitle: 'Roles and permissions set on screen, a Super admin role, and approval steps per category',
  lede: 'The checklist of every permission in the Vault and which role gets it by default. Tick or untick each box, then confirm the decisions in section 8. After your yes, the agreed parts go into the Design document as v2.0 and the code is changed to match.',
  version: '1.0',
  status: 'Approved',
  date: '1 Dec 2026',
  owner: 'Akila, project owner, Logimax',
  approvedBy: 'Akila, project owner · 1 Dec 2026',
  audience: 'The project owner, who decides the permissions, and ISO auditors, who check them',
};

export const changelog = [
  ['0.1', '1 Dec 2026', 'First draft. Owner answers so far: Super admin role with roles set on screen = yes; Super admin sees every password (Option A) = yes; approval steps per category = explained again in section 5.', 'Pending'],
  ['1.0', '1 Dec 2026', 'Approved. Approval steps per category = yes, 1 step to start. Default ticks in section 3 = as shown. Super admin alert email addresses are added in Settings later. Recovery key holders are management people with Vault accounts. Carried into the Design document v2.0 (D10–D13).', 'Akila (project owner)'],
];

export const related = [
  ['Design', 'design-document v1.0, approved 28 Nov 2026. CR-1 changes sections 9 (people), 10 (encryption, who receives sealed keys), 11 (permissions) and 16 (decisions). Becomes v2.0 after approval.'],
  ['Development', 'development-document v0.1. Section 3 (segregation of duties) gains the Super admin controls in section 6 of this request.'],
  ['Testing', 'Not yet written. Will test the default permission table below, and that the fixed rules in section 4 cannot be switched off.'],
];

/* ---------- the permission checklist ---------- */
// One row per permission: [name, what it allows, Super admin, Vault admin, ISO manager, Committee member, Management, User]
const Y = '✓', N = '—';
const SA = '✓ fixed';
const cols = ['Permission', 'What it allows', 'Super admin', 'Vault admin', 'ISO', 'Committee', 'Mgmt', 'User'];
const widths = [17, 31, 9, 9, 8, 10, 8, 8];
const tbl = rows => ({ table: { cols, widths, rows } });

const pagesRows = [
  ['Dashboard', 'Home page. Shows only the cards the person\'s other permissions allow.', SA, Y, Y, Y, Y, Y],
  ['My account', 'Change own Vault password, see own 2FA and key details.', SA, Y, Y, Y, Y, Y],
];

const assetRows = [
  ['View assets', 'Open asset and category pages. Everyone except Super admin sees only what is in their scope.', 'All', 'View', 'View', 'In scope', 'View', 'Own'],
  ['Add and edit assets', 'Add an asset for a client or for Logimax, fill its form, edit its details.', SA, N, N, 'In scope', N, N],
  ['Archive assets', 'Retire an asset that is no longer used. It stays in the audit log.', SA, N, N, 'In scope', N, N],
  ['Reveal own logins', 'Reveal a password that was given to this person. Always needs a fresh 2FA code and a reason.', SA, N, N, Y, N, Y],
  ['Reveal any login in scope', 'Reveal every password in the person\'s scope without it being given to them (custodian rule).', 'All', N, N, 'In scope', N, N],
  ['Change a password', 'Record a new password after changing it at the provider (rotation, leaver).', SA, N, N, 'In scope', N, N],
];

const accessRows = [
  ['Request access', 'Ask for a login, or ask to extend one that is ending.', SA, N, N, N, N, Y],
  ['Give or remove access', 'Give a login to a person, or take it away. Goes through the approval steps of the category.', SA, N, N, 'In scope', N, N],
  ['Approve (first step)', 'Approve or refuse a request in the first approval step.', SA, N, N, 'In scope', N, N],
  ['Approve (final step)', 'Give the final approval when the category uses two steps.', SA, N, Y, N, N, N],
  ['Quarterly access review', 'Keep or remove each person\'s logins every quarter.', SA, N, N, 'In scope', N, N],
];

const githubRows = [
  ['Request GitHub access', 'Developers ask for access to a GitHub project team.', SA, N, N, N, N, Y],
  ['Approve GitHub access', 'Approve or refuse a GitHub access request.', SA, N, N, Y, N, N],
  ['GitHub daily check', 'See the approved register against the real GitHub teams.', SA, N, Y, N, 'View', N],
  ['GitHub settings', 'Organisation name, sync mode, teams to watch.', SA, Y, N, N, N, N],
];

const peopleRows = [
  ['View people', 'See the People & leavers list and each person\'s page.', SA, Y, Y, Y, N, N],
  ['Add and edit people', 'Add a user, change their role, teams, committees and scope, resend the invite, unlock.', SA, Y, N, N, N, N],
  ['Mark a leaver inactive', 'End a person\'s Vault access at once and start their exit tasks.', SA, Y, N, N, N, N],
  ['Run exit tasks', 'Change the leaver\'s passwords and close their exit checklist.', SA, N, N, 'In scope', N, N],
];

const mastersRows = [
  ['Clients', 'Client list, import from CSV or Excel, export.', SA, Y, N, N, N, N],
  ['Categories and templates', 'Categories, their forms, default logins and screen setup.', SA, Y, N, N, N, N],
  ['Committees', 'Committees, their members and NDA records.', SA, Y, N, N, N, N],
  ['Teams and option lists', 'Teams and drop-down values.', SA, Y, N, N, N, N],
];

const settingsRows = [
  ['Access rules', 'Office-IP rule and its address list, working-hours rule.', SA, Y, N, N, N, N],
  ['Emergency access', 'Give a person time-limited access outside the office-IP or working-hours rule.', SA, Y, N, N, N, N],
  ['Password and alert settings', 'Password length and rotation days, reveal timer, alert days, reminder rules.', SA, Y, N, N, N, N],
  ['Recovery key holders', 'Choose the 3 people who hold the recovery key shares.', SA, N, N, N, N, N],
];

const reportRows = [
  ['Compliance tiles', 'KPI tiles and compliance checks on the dashboard.', SA, N, Y, N, Y, N],
  ['ISO reports', 'Register, grants and removals, exit tasks, manual removals, access review, reveal log.', SA, N, Y, N, 'View', N],
  ['Board report', 'Download the management overview: counts, risks, renewals, escalations.', SA, N, Y, N, Y, N],
  ['Audit log', 'Read the full audit log.', SA, N, Y, N, N, N],
  ['Export audit evidence', 'Download audit and report data for an auditor.', SA, N, Y, N, N, N],
];

export const sections = [
 { id: 'summary', title: '1 · What this change does', blocks: [
  { p: 'In Design v1.0 the five roles and their permissions are fixed in the code. In Logimax one person is the Vault admin, the ISO manager and the AWS, domain and Google account owner, so fixed roles do not fit. This change makes three things settable on screen:' },
  { ol: [
   '**Roles and permissions.** A new "Roles & permissions" screen. Each role has a tick box for every permission in section 3. You can change the ticks, add a role (for example "Support lead") or switch a role off.',
   '**A built-in Super admin role.** It has every permission, can reveal every password (Option A, section 6) and cannot be edited or deleted.',
   '**Approval steps per category.** Each category says how many approvals a request needs (section 5), so a one-person organisation does not have to approve the same request twice.',
  ]},
  { p: 'The menu is built from the permissions: a page shows only if the person\'s role has at least one permission for it. Nothing about who can do what stays hard-coded, except the safety rules in section 4.' },
 ]},

 { id: 'roles', title: '2 · The roles', blocks: [
  { table: { cols: ['Role', 'Meant for', 'At Logimax today', 'Can be changed?'], widths: [18, 37, 25, 20], rows: [
   ['**Super admin**', 'The overall controller. Every permission, every password.', 'Akila', 'No. Built in.'],
   ['Vault admin', 'Sets up the Vault: people, masters, settings. No passwords.', 'Not needed while Akila is Super admin', 'Yes'],
   ['ISO manager', 'Final approvals, reports, audit log. No passwords.', 'Not needed while Akila is Super admin', 'Yes'],
   ['Committee member', 'Custodian of a group of clients or categories. Adds assets, gives access, sees passwords in scope.', 'Later, when custodians are named', 'Yes'],
   ['Management', 'Directors. Overview and board report. No passwords.', 'A director, if the second-person alerts in section 6 should reach them in the Vault', 'Yes'],
   ['User', 'Support, Implementation and Development staff. Sees only logins given to them.', 'Staff', 'Yes'],
  ]}},
  { note: 'The five roles from Design v1.0 stay as the starting set, with the ticks in section 3 as their defaults. You can rename them and change every tick except the Super admin column.', kind: 'acc' },
 ]},

 { id: 'checklist', title: '3 · Permission checklist', blocks: [
  { p: 'Read each row and change the ticks you disagree with. **✓** = allowed. **—** = not allowed. **In scope** = only for the clients, categories or Logimax assets in the person\'s scope. **Own** = only logins given to the person. **View** = read only. **All** = everything, no scope. **✓ fixed** = Super admin always has it.' },
  { h3: '3.1 Pages everyone has' },
  tbl(pagesRows),
  { h3: '3.2 Assets and passwords' },
  tbl(assetRows),
  { h3: '3.3 Access and approvals' },
  tbl(accessRows),
  { h3: '3.4 GitHub access' },
  tbl(githubRows),
  { h3: '3.5 People and leavers' },
  tbl(peopleRows),
  { h3: '3.6 Masters' },
  tbl(mastersRows),
  { h3: '3.7 Settings' },
  tbl(settingsRows),
  { h3: '3.8 Reports and audit' },
  tbl(reportRows),
  { note: 'A new screen or action added later must get a row here first. The automatic test fails if any screen or API action has no permission, so nothing new is ever open by accident.', kind: 'acc' },
 ]},

 { id: 'fixed', title: '4 · Rules that are not settings', blocks: [
  { p: 'These stay fixed in the code on purpose. If they were tick boxes, anyone with admin rights could switch them off quietly, and an auditor could no longer trust the Vault.' },
  { table: { cols: ['Rule', 'Why it stays fixed'], widths: [45, 55], rows: [
   ['2FA is always on for every person.', 'A stolen password alone must never open the Vault.'],
   ['Every password reveal needs a fresh 2FA code and a reason, and is written to the audit log.', 'Each reveal is proven and explained, including the Super admin\'s.'],
   ['The audit log cannot be switched off, edited or deleted.', 'ISO 27001 evidence (A.8.15).'],
   ['Only a Super admin opens "Roles & permissions" and gives the Super admin role.', 'Otherwise a Vault admin could tick every box for their own role.'],
   ['There is always at least one active Super admin, and nobody removes their own Super admin role.', 'The Vault can never be left without a controller.'],
   ['Nobody approves their own request, and nobody approves the same request twice.', 'An approval must be a real second look (section 5).'],
   ['The Super admin is never one of the 3 recovery key holders.', 'Design decision D9. One person must not hold every key.'],
   ['Scope still applies to every role except Super admin.', 'A committee member for client A never sees client B.'],
  ]}},
 ]},

 { id: 'approvals', title: '5 · Approval steps per category (explained)', blocks: [
  { p: 'An **approval** is the "yes" a request needs before a person can see a password. In Design v1.0 every request needs **three** yeses:' },
  { ol: [
   'A committee member approves.',
   'For a privileged login (for example a server root login), a **second** committee member approves.',
   'The ISO manager gives the final approval.',
  ]},
  { h3: 'An example' },
  { p: 'Arun from Support asks for the Aurum client portal login. Under v1.0 the request goes to a committee member, then to the ISO manager. At Logimax both are Akila. So Akila would approve the same request twice, and the "second look" is not real. And the Vault would refuse the second click anyway, because the same person cannot approve twice (section 4).' },
  { h3: 'The proposal' },
  { p: 'Each category gets a setting **"Approval steps"**, with two choices:' },
  { table: { cols: ['Choice', 'What happens', 'When to use it'], widths: [20, 45, 35], rows: [
   ['**1 step**', 'Anyone with "Approve (first step)" in scope approves, and the access goes live. Super admin can approve alone.', 'Now, while one person runs the Vault. Recommended start for every category.'],
   ['**2 steps**', 'First step as above, then a different person with "Approve (final step)" gives the final approval.', 'Later, when there is a separate ISO manager or a second custodian.'],
  ]}},
  { p: 'Either way, every approval is in the audit log, and the person who asked can never approve their own request. Because the Super admin already sees every password (section 6), the Super admin never needs to send a request; approvals are only for other people.' },
  { note: 'The question for you is simply: **may each category choose 1 step or 2 steps, starting with 1 step for all?** Yes means Akila can approve alone today, and you switch a category to 2 steps when a second person joins.', kind: 'warn' },
 ]},

 { id: 'super', title: '6 · Super admin sees every password (Option A, agreed)', blocks: [
  { p: 'The Vault is zero-knowledge: a password opens only for a person whose key it was locked to. With Option A, every login is also locked to the key of every active Super admin when it is saved or changed. So the Super admin can reveal any password, always with 2FA, a reason and an audit-log entry.' },
  { p: 'Because one compromised Super admin account would expose everything, these controls come with it:' },
  { ul: [
   '**A second person is told.** Every reveal by a Super admin, every change on "Roles & permissions", every change to the access rules and every emergency access sends an email to a second person (proposed: a director). The second person does not need to sign in to the Vault to receive it.',
   '**Daily summary.** The same second person gets one email a day listing the Super admin\'s reveals, so a quiet misuse cannot go unnoticed.',
   '**Not a recovery key holder** (D9). Recovery still needs 2 of 3 other people.',
   '**Giving the Super admin role to a new person** locks every existing login to their key too. It is done in the browser of an existing Super admin, needs their 2FA code, and the second person is told.',
   '**Removing the Super admin role** takes the person\'s copies of every login away at once, unless they hold the login another way.',
  ]},
  { p: 'This replaces the v1.0 rule "ISO, management and Vault admins never receive sealed keys unless a custodian has given them a login" (Design section 11) for the Super admin role only. Every other role keeps the v1.0 rule.' },
 ]},

 { id: 'impact', title: '7 · What changes', blocks: [
  { table: { cols: ['Where', 'Change'], widths: [25, 75], rows: [
   ['Design document', 'v1.0 → v2.0. Section 9 (people and roles), 10 (who receives sealed keys), 11 (permissions from a roles table, fixed rules), 16 (new decisions D10–D12 for the items in section 8).'],
   ['Development document', 'Section 3 adds the Super admin controls of section 6 as compensating controls (ISO 27001 A.5.3).'],
   ['Code: roles', 'New roles and role-permission tables, seeded with the defaults in section 3. The policy module reads them instead of the fixed list. A "Roles & permissions" screen under Settings. The menu is built from permissions.'],
   ['Code: tests', 'The role matrix test checks the default table. A new test checks that every API action has a permission, and that the fixed rules in section 4 hold whatever the ticks say.'],
   ['Code: assets slice (next)', 'Sealing to every Super admin (Option A), the approval-steps setting per category, and the second-person alerts are built into Slice 3 (add asset per client) and the access slice.'],
   ['Existing data', 'Each current person keeps their role. Akila becomes Super admin.'],
  ]}},
 ]},

 { id: 'decisions', title: '8 · Decisions to confirm', blocks: [
  { table: { cols: ['#', 'Decision', 'Proposed', 'Your answer'], widths: [6, 44, 32, 18], rows: [
   ['1', 'A Super admin role, and roles and permissions set on screen', 'Yes', '**Yes** (1 Dec 2026)'],
   ['2', 'Super admin sees every password', 'Option A, with the controls in section 6', '**A** (1 Dec 2026)'],
   ['3', 'Approval steps per category: 1 or 2 steps', 'Yes, 1 step for every category to start', '**Yes** (1 Dec 2026)'],
   ['4', 'The default ticks in section 3', 'As shown', '**As shown** (1 Dec 2026)'],
   ['5', 'Second person for Super admin alerts (section 6)', 'A director, by email', '**Email addresses added in Settings later** (1 Dec 2026)'],
   ['6', 'The 3 recovery key holders. They need a Vault account (the User role is enough) and cannot include Akila (D9).', 'Three directors or senior staff', '**Management people, given Vault accounts** (1 Dec 2026)'],
  ]}},
  { note: 'Approved on 1 Dec 2026. The Design document is now v2.0 (decisions D10–D13). Both the alert addresses and the recovery key holders must be set in Settings before go-live; the Vault shows them as open setup steps until then.', kind: 'acc' },
 ]},
];
