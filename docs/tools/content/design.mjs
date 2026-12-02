// Asset Vault — Design document (architecture and security).
// One source for both outputs: build.mjs turns this into docs/design-document.html and .docx.
// Inline markup in strings: **bold** and `code`.
// Change rule: nothing here changes without the project owner's confirmation; every change adds a row to `changelog`.

export const meta = {
  file: 'design-document',
  title: 'Asset Vault Design Document',
  short: 'Design document',
  eyebrow: 'Asset Vault · Design document',
  subtitle: 'Architecture, technology and security design',
  lede: 'How the Asset Vault will be built and secured: the architecture, the technology, the AWS free-plan setup, login and 2FA, password rotation, encryption, permissions and data. It follows the agreed plan (asset-vault-plan.html) and the clickable prototype.',
  version: '2.0',
  status: 'Approved',
  date: '1 Dec 2026',
  owner: 'Akila, project owner, Logimax',
  approvedBy: 'Akila, project owner · 1 Dec 2026',
  audience: 'Developers who will build the Vault, and the project owner who approves it',
};

export const changelog = [
  ['0.1', '28 Nov 2026', 'First draft for review.', 'Pending'],
  ['0.2', '28 Nov 2026', 'D6 and D9 decided: the project owner manages the company DNS and is the production AWS admin. D9 now also states the plan rule that the AWS admin is not a recovery key holder, and asks for a backup AWS admin.', 'Project owner'],
  ['0.3', '28 Nov 2026', 'D1–D8 decided; D9 backup deferred until development is complete. Office-IP and working-hours access became switches in Settings with time-limited emergency access, enforced by the Vault (sections 2, 5, 7, 8, 13, 16). Rotation periods are settings (section 9). UAT runs all hours during development, so the credit forecast changed (section 6).', 'Project owner'],
  ['1.0', '28 Nov 2026', 'Approved. Requirements frozen as the baseline for development. Later changes come as numbered change requests and follow the change rule above.', 'Akila (project owner)'],
  ['2.0', '1 Dec 2026', 'Change request CR-1. Roles and permissions are set on screen, with a built-in Super admin role that sees every password under extra controls; approval steps are set per category (1 or 2); recovery key holders are management people with Vault accounts (sections 8, 10, 11, 16: D10–D13).', 'Akila (project owner)'],
];

export const related = [
  ['Planning', 'asset-vault-plan.html (agreed plan, 27 Nov 2026). To be issued as Planning document v1.0.'],
  ['Design', 'This document.'],
  ['CR-1', 'cr-1-roles-permissions v1.0, approved 1 Dec 2026. The permission checklist with each role\'s defaults.'],
  ['Development', 'Next: code structure, coding and security rules, code review, local setup.'],
  ['Testing', 'After that: UAT server, test cases per flow, role permission matrix, security tests, sign-off.'],
  ['Deployment', 'After that: free-plan setup runbook, release approval, backups, move to the paid account.'],
];

/* ---------- diagrams (inline SVG, styled by the page CSS) ---------- */
const M = id => `<defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah"/></marker></defs>`;

const figArch = `<svg class="dg" viewBox="0 0 960 384" role="img" aria-label="Users in the office, on the office static IP, reach the AWS free-plan account over HTTPS. A security group lets in port 443 from the office IP only. One EC2 server runs Nginx, the Django API with scheduled jobs, and MySQL in Docker. The API uses Amazon SES for email, S3 for backups, Parameter Store for app secrets and CloudWatch for logs. AWS Budgets watches the credits.">
${M('a1')}
<text x="16" y="84" class="lbl">USERS</text>
<rect x="16" y="96" width="220" height="150" rx="10" class="bx-acc"/>
<text x="126" y="122" class="t tb c">Office · static IP</text>
<text x="126" y="148" class="ts c">Browser: React app</text>
<text x="126" y="168" class="ts c">Encrypts and decrypts</text>
<text x="126" y="186" class="ts c">secrets here only</text>
<text x="126" y="212" class="ts c">Vault password + 2FA</text>
<line x1="238" y1="171" x2="291" y2="171" class="ar" marker-end="url(#a1)"/>
<text x="257" y="162" class="ts c">HTTPS</text>
<rect x="280" y="20" width="666" height="352" rx="14" class="zone"/>
<text x="296" y="42" class="lbl">AWS FREE PLAN ACCOUNT · MUMBAI · UAT</text>
<rect x="296" y="96" width="136" height="150" rx="10" class="bx-sec"/>
<text x="364" y="124" class="t tb c">Security group</text>
<text x="364" y="150" class="ts c">Lets in HTTPS (443)</text>
<text x="364" y="168" class="ts c">and nothing else</text>
<text x="364" y="192" class="ts c">No SSH port</text>
<text x="364" y="210" class="ts c">No port 80</text>
<line x1="432" y1="119" x2="475" y2="119" class="ar" marker-end="url(#a1)"/>
<rect x="460" y="58" width="316" height="244" rx="12" class="zone2"/>
<text x="476" y="80" class="lbl">EC2 · t4g.small · DOCKER</text>
<rect x="480" y="94" width="276" height="50" rx="8" class="bx"/>
<text x="618" y="114" class="t tb c">Nginx</text>
<text x="618" y="133" class="ts c">TLS, rate limits, security headers</text>
<line x1="618" y1="146" x2="618" y2="160" class="ar" marker-end="url(#a1)"/>
<rect x="480" y="164" width="276" height="50" rx="8" class="bx-acc"/>
<text x="618" y="184" class="t tb c">Django API + scheduled jobs</text>
<text x="618" y="203" class="ts c">Access, office-IP and hours rules</text>
<line x1="618" y1="216" x2="618" y2="230" class="ar" marker-end="url(#a1)"/>
<rect x="480" y="234" width="276" height="50" rx="8" class="bx"/>
<text x="618" y="254" class="t tb c">MySQL 8.4</text>
<text x="618" y="273" class="ts c">Holds only encrypted text for secrets</text>
<line x1="758" y1="189" x2="790" y2="189" class="ar"/>
<line x1="790" y1="88" x2="790" y2="244" class="ar"/>
<line x1="790" y1="88" x2="802" y2="88" class="ar" marker-end="url(#a1)"/>
<line x1="790" y1="140" x2="802" y2="140" class="ar" marker-end="url(#a1)"/>
<line x1="790" y1="192" x2="802" y2="192" class="ar" marker-end="url(#a1)"/>
<line x1="790" y1="244" x2="802" y2="244" class="ar" marker-end="url(#a1)"/>
<rect x="806" y="66" width="124" height="44" rx="8" class="bx"/><text x="868" y="84" class="t tb c">Amazon SES</text><text x="868" y="100" class="ts c">Emails</text>
<rect x="806" y="118" width="124" height="44" rx="8" class="bx"/><text x="868" y="136" class="t tb c">Amazon S3</text><text x="868" y="152" class="ts c">Daily backups</text>
<rect x="806" y="170" width="124" height="44" rx="8" class="bx"/><text x="868" y="188" class="t tb c">Parameter Store</text><text x="868" y="204" class="ts c">App secrets</text>
<rect x="806" y="222" width="124" height="44" rx="8" class="bx"/><text x="868" y="240" class="t tb c">CloudWatch</text><text x="868" y="256" class="ts c">Logs and alarms</text>
<rect x="806" y="286" width="124" height="44" rx="8" class="bx-sec"/><text x="868" y="304" class="t tb c">AWS Budgets</text><text x="868" y="320" class="ts c">Credit alerts</text>
<text x="296" y="330" class="ts">Admins reach the server through AWS Session Manager, never SSH.</text>
<text x="296" y="352" class="ts twarn">Made-up data only. Real passwords go only into the paid production account.</text>
</svg>`;

const figKeys = `<svg class="dg" viewBox="0 0 960 350" role="img" aria-label="The Vault password goes through Argon2id to make a master key in the browser. The master key splits into an auth key, sent at login and stored by the server only as a hash, and a wrap key that never leaves the browser. The wrap key unlocks the person's private key. The private key opens their sealed copy of an item key, and the item key decrypts the login password. Every private key also has a sealed copy for the recovery key, which is split 2 of 3 between the key holders.">
${M('a2')}
<rect x="20" y="30" width="150" height="56" rx="10" class="bx-sec"/><text x="95" y="54" class="t tb c">Vault password</text><text x="95" y="73" class="ts c">only in your head</text>
<line x1="172" y1="58" x2="196" y2="58" class="ar" marker-end="url(#a2)"/>
<rect x="200" y="30" width="150" height="56" rx="10" class="bx"/><text x="275" y="54" class="t tb c">Argon2id</text><text x="275" y="73" class="ts c">slow on purpose</text>
<line x1="352" y1="58" x2="376" y2="58" class="ar" marker-end="url(#a2)"/>
<rect x="380" y="30" width="150" height="56" rx="10" class="bx-acc"/><text x="455" y="54" class="t tb c">Master key</text><text x="455" y="73" class="ts c">browser memory only</text>
<line x1="532" y1="58" x2="576" y2="58" class="ar" marker-end="url(#a2)"/>
<rect x="580" y="30" width="170" height="56" rx="10" class="bx"/><text x="665" y="54" class="t tb c">Auth key</text><text x="665" y="73" class="ts c">sent at sign-in</text>
<line x1="752" y1="58" x2="786" y2="58" class="ar" marker-end="url(#a2)"/>
<rect x="790" y="30" width="150" height="56" rx="10" class="bx"/><text x="865" y="54" class="t tb c">Server keeps</text><text x="865" y="73" class="ts c">only a hash of it</text>
<path d="M455 88 V148 H576" class="ar" marker-end="url(#a2)"/>
<rect x="580" y="120" width="170" height="56" rx="10" class="bx-acc"/><text x="665" y="144" class="t tb c">Wrap key</text><text x="665" y="163" class="ts c">never leaves the browser</text>
<line x1="752" y1="148" x2="786" y2="148" class="ar" marker-end="url(#a2)"/>
<rect x="790" y="120" width="150" height="56" rx="10" class="bx"/><text x="865" y="144" class="t tb c">Your private key</text><text x="865" y="163" class="ts c">stored encrypted</text>
<line x1="865" y1="178" x2="865" y2="214" class="ar" marker-end="url(#a2)"/>
<rect x="790" y="218" width="150" height="56" rx="10" class="bx"/><text x="865" y="242" class="t tb c">Sealed item key</text><text x="865" y="261" class="ts c">one copy per holder</text>
<line x1="788" y1="246" x2="754" y2="246" class="ar" marker-end="url(#a2)"/>
<rect x="580" y="218" width="170" height="56" rx="10" class="bx-acc"/><text x="665" y="242" class="t tb c">Item key</text><text x="665" y="261" class="ts c">one per login</text>
<line x1="578" y1="246" x2="534" y2="246" class="ar" marker-end="url(#a2)"/>
<rect x="380" y="218" width="150" height="56" rx="10" class="bx-sec"/><text x="455" y="242" class="t tb c">Login password</text><text x="455" y="261" class="ts c">XChaCha20-Poly1305</text>
<text x="20" y="232" class="ts">Saving: the browser makes a new item key,</text>
<text x="20" y="250" class="ts">encrypts the secret, and seals the item key</text>
<text x="20" y="268" class="ts">to each holder's public key.</text>
<rect x="20" y="296" width="920" height="40" rx="8" class="band"/>
<text x="480" y="321" class="ts c">Recovery: every private key also has a sealed copy for the recovery key, split 2 of 3 between the key holders and kept offline.</text>
</svg>`;

const figEnv = `<svg class="dg" viewBox="0 0 950 226" role="img" aria-label="Release path: developer laptop, then a pull request reviewed by a second person, then CI checks, then automatic deployment to the UAT server on the free plan where you test, then production in a separate paid account after admin approval. The first four steps use made-up data only; production holds real data.">
${M('a3')}
<rect x="14" y="40" width="160" height="112" rx="10" class="bx"/><text x="94" y="68" class="t tb c">Developer laptop</text><text x="94" y="94" class="ts c">Docker, same versions</text><text x="94" y="112" class="ts c">Made-up seed data</text><text x="94" y="130" class="ts c">Runs all tests</text>
<line x1="176" y1="96" x2="200" y2="96" class="ar" marker-end="url(#a3)"/>
<rect x="204" y="40" width="160" height="112" rx="10" class="bx"/><text x="284" y="68" class="t tb c">Pull request</text><text x="284" y="94" class="ts c">Second person reviews</text><text x="284" y="112" class="ts c">Main branch protected</text><text x="284" y="130" class="ts c">No direct pushes</text>
<line x1="366" y1="96" x2="390" y2="96" class="ar" marker-end="url(#a3)"/>
<rect x="394" y="40" width="160" height="112" rx="10" class="bx"/><text x="474" y="68" class="t tb c">CI checks</text><text x="474" y="94" class="ts c">Tests, role matrix</text><text x="474" y="112" class="ts c">Security scans</text><text x="474" y="130" class="ts c">Builds the release</text>
<line x1="556" y1="96" x2="580" y2="96" class="ar" marker-end="url(#a3)"/>
<rect x="584" y="40" width="160" height="112" rx="10" class="bx-acc"/><text x="664" y="68" class="t tb c">UAT · free plan</text><text x="664" y="94" class="ts c">Deploys on merge</text><text x="664" y="112" class="ts c">Fixed web address</text><text x="664" y="130" class="ts c">You test here</text>
<line x1="746" y1="96" x2="770" y2="96" class="ar" marker-end="url(#a3)"/>
<rect x="774" y="40" width="160" height="112" rx="10" class="bx-sec"/><text x="854" y="68" class="t tb c">Production · later</text><text x="854" y="94" class="ts c">Admin approves</text><text x="854" y="112" class="ts c">Separate paid account</text><text x="854" y="130" class="ts c">No developer login</text>
<text x="14" y="24" class="lbl">RELEASE PATH</text>
<rect x="14" y="172" width="730" height="34" rx="8" class="band"/><text x="379" y="194" class="ts c">Made-up data only</text>
<rect x="774" y="172" width="160" height="34" rx="8" class="band-bad"/><text x="854" y="194" class="ts c">Real data</text>
</svg>`;

/* ---------- sections ---------- */
export const sections = [
 { id: 'purpose', title: '1 · What this document decides', blocks: [
  { p: 'The plan says **what** the Vault does. This document says **how** it is built: the parts of the system, the technology, where it runs, and how each security rule in the plan is enforced in code and on the server.' },
  { p: 'Developers build from this document. Anything that changes it later is proposed first, confirmed by the project owner, and then recorded in the change log above.' },
  { p: 'Out of scope here: code structure and coding rules (Development document), test cases (Testing document), and step-by-step server setup (Deployment document).' },
 ]},

 { id: 'start', title: '2 · Starting conditions', blocks: [
  { p: 'These facts, confirmed on 28 Nov 2026, shape the design for the current stage:' },
  { kv: [
   ['Hosting', 'AWS **Free plan** account: 182 days left (ends **28 May 2027**) and **US$100 credits**. Build and test there; move to a paid account when development is complete.'],
   ['Network', 'No company VPN yet. The office has a **static public IP**, used by the office-IP rule in Settings.'],
   ['Access rules', 'An office-IP rule and a working-hours rule, each a switch in Settings, with time-limited emergency access (decisions D3, D5).'],
   ['2FA', 'Required from day one: at sign-in, and again for every reveal.'],
   ['Password rotation', 'Required for **both** asset passwords and each person\'s own Vault login password.'],
   ['Client list', 'No PM sync yet. Clients come in by **file import**, matched on the PM client code.'],
   ['Asset import', 'Bulk import of existing assets is deferred.'],
   ['Team skills', 'PM, Lead and CIM are built with Django + DRF, MySQL and React.'],
   ['Separate system', 'Own code, database, login and deployment. Nothing shared with PM.'],
  ]},
 ]},

 { id: 'arch', title: '3 · Architecture', blocks: [
  { p: 'The Vault is a web app with three parts: a React app that runs in the browser, a Django API, and a MySQL database. Secrets are encrypted and decrypted **only in the browser**, so the API and the database only ever see encrypted text.' },
  { fig: 'arch', svg: figArch, caption: 'UAT setup on the free plan. The office-IP and working-hours rules are checked by the Vault itself (section 7). Production later uses the same parts, with a load balancer, firewall (WAF) and RDS database in a separate paid account (section 15).' },
  { table: { cols: ['Part', 'What it does'], widths: [26, 74], rows: [
   ['React app (browser)', 'All screens. Derives keys from the Vault password, encrypts secrets before saving, decrypts them on reveal. Keys live only in memory.'],
   ['Nginx', 'HTTPS, security headers, request size and rate limits. Serves the React app as static files and passes `/api/` to Django.'],
   ['Django API', 'Sign-in and 2FA, the office-IP and working-hours rules, permissions, templates, assets, approvals, audit log, imports. Never receives a readable secret.'],
   ['Scheduled jobs', 'Emails, reminders, ending access on the end date, rotation-due checks, backups (section 13).'],
   ['MySQL 8.4', 'All records. Secret fields hold encrypted text only.'],
   ['AWS services', 'SES for email, S3 for backups, Parameter Store for app secrets, CloudWatch for logs and alarms, Budgets for credit alerts.'],
  ]}},
 ]},

 { id: 'stack', title: '4 · Technology choices', blocks: [
  { p: 'The rule for choosing: use what the team already knows, unless security needs something else.' },
  { table: { cols: ['Part', 'Choice', 'Why', 'Considered instead'], widths: [15, 25, 36, 24], rows: [
   ['Backend', 'Python 3.12, **Django 5.2 LTS**, Django REST Framework', 'The team builds PM, Lead and CIM this way. Django has built-in protection against SQL injection, CSRF and clickjacking, and Argon2 password hashing. 5.2 is supported until April 2028.', 'NestJS (Meeting app), Laravel (expense app): fine, but less team experience.'],
   ['Frontend', '**React 19**, Vite, TypeScript', 'Same as PM. A plain single-page app is enough; no server rendering means a simpler, stricter Content Security Policy.', 'Next.js (Lead): adds a Node server we don\'t need.'],
   ['Browser crypto', '**libsodium.js** (libsodium-wrappers-sumo), version pinned and bundled', 'Well-reviewed library with Argon2id, X25519 sealed boxes and XChaCha20-Poly1305, all hard to misuse. Same results in every browser.', 'WebCrypto only: no Argon2id, so a weaker password-to-key step.'],
   ['Database', '**MySQL 8.4 LTS**', 'Team knows it; its JSON columns handle dynamic template fields. MySQL 8.0 reached end of life in April 2026, so we start on 8.4.', 'PostgreSQL: good too, but new to the team.'],
   ['2FA', 'TOTP authenticator apps (RFC 6238), via django-otp', 'Works with Google or Microsoft Authenticator, no SMS cost, no phone-number risks.', 'SMS codes: weaker and costs money. Hardware keys: later, for people outside the office.'],
   ['Jobs', 'Django management commands run by systemd timers', 'No extra queue server on a 2 GB machine. An email outbox table makes sending reliable.', 'Celery + Redis: more moving parts than needed now.'],
   ['Web server', 'Nginx + Gunicorn, in Docker', 'The same container images run on a laptop, on UAT and in production, which makes the later move to paid simple.', '—'],
   ['AWS setup', 'Terraform', 'The free-plan setup is written once as code; production reuses it with bigger sizes.', 'Clicking in the console: hard to repeat the same way.'],
  ]}},
 ]},

 { id: 'env', title: '5 · Environments and releases', blocks: [
  { p: 'This fixes the problem from earlier projects where features could only be shown on a developer\'s laptop. Every approved change goes to a **UAT server with a fixed web address**, which you can open at any time from the office to test with persistent data.' },
  { fig: 'env', svg: figEnv, caption: 'Every change follows this path. Production comes later and receives only releases that passed UAT.' },
  { table: { cols: ['', 'Local', 'UAT (free plan)', 'Production (later)'], widths: [16, 25, 30, 29], rows: [
   ['Where', 'Developer laptop, Docker Compose', 'AWS free-plan account, Mumbai', 'New paid AWS account, Mumbai'],
   ['Data', 'Made-up seed data', 'Made-up data only, kept between releases', 'Real data'],
   ['Who can reach it', 'The developer', 'Office-IP rule on; working-hours rule off during development', 'Office-IP and working-hours rules on (VPN range later)'],
   ['How it is updated', 'By the developer', 'Automatically after each merge to `main`', 'Manually, after admin approval of a tested release'],
   ['AWS console access', '—', 'AWS admin; developers read-only to logs', 'AWS admin only. No developer login'],
  ]}},
  { note: 'No real password ever goes onto the free-plan UAT server: developers have access to it, it is a test machine, and a free-plan account is closed if it is not upgraded in time.', kind: 'warn' },
  { h3: 'Checks on every pull request' },
  { ul: [
   'All unit tests and the **role permission matrix** (section 11) must pass.',
   'Dependency checks (`pip-audit`, `npm audit`), code security scan (`bandit`, `semgrep`) and secret scan (`gitleaks`).',
   'A second person reviews and approves. Nobody merges their own change.',
   'For production, an admin also approves the release, because the browser code protects the encryption (plan, section 2).',
  ]},
 ]},

 { id: 'aws', title: '6 · AWS free plan: setup and credits', blocks: [
  { p: 'On the free plan, AWS takes usage from the US$100 credits. The plan ends on **28 May 2027** or when the credits run out, whichever comes first. After that the account must be upgraded to the paid plan, or AWS closes it.' },
  { table: { cols: ['Item (UAT, running all day)', 'About per month'], widths: [70, 30], rows: [
   ['EC2 t4g.small server (2 vCPU, 2 GB), "Free tier eligible" in the console', 'US$12–14'],
   ['30 GB disk (gp3)', 'US$2.5–3'],
   ['Public IPv4 address', 'US$3.6'],
   ['S3 backups, SES email, Parameter Store, CloudWatch (small use)', 'US$1–3'],
   ['Route 53 zone for the vault subdomain (section 7)', 'US$0.5'],
   ['**Total**', '**About US$20–24**'],
  ]}},
  { p: 'UAT runs all hours during development (decision D3). At that rate the credits last about 4 to 5 months, so they run out around **April 2027, before** 28 May 2027. Plan for it:' },
  { ul: [
   'When the credits are close to zero, **upgrade the account to the paid plan**. UAT then costs about US$20–24 a month, and the resources stay as they are.',
   'Check **Billing → Credits** for AWS\'s getting-started activities. Some free-plan accounts can earn extra credits by completing them.',
   'If money gets tight, the server can be stopped at night with EventBridge Scheduler (about US$14–16 a month). This is not planned now.',
  ]},
  { p: 'Also from day one: AWS Budgets alerts at 50%, 75% and 90% of the credits; every Vault resource tagged `Project=asset-vault`, so its cost shows separately from other projects in the account; and MFA on the root user.' },
  { note: 'Prices are estimates for the Mumbai region. Confirm them in the AWS Pricing Calculator before setup. If a service turns out to be blocked on the free plan, we upgrade the account early rather than change the design.', kind: 'acc' },
 ]},

 { id: 'network', title: '7 · Office-IP and working-hours rules', blocks: [
  { p: 'Two access rules live in **Settings**, so the Vault admin can switch them on or off without a developer (decisions D3 and D5). The Vault enforces them on every request: at sign-in, on every API call, and on every reveal.' },
  { table: { cols: ['Rule', 'What it does', 'UAT (development)', 'Production'], widths: [18, 46, 18, 18], rows: [
   ['Office-IP rule', 'Only requests from the allowed IP list get in: the office static IP now, the VPN range later. Others see a plain "not available from this network" page.', 'On', 'On'],
   ['Working-hours rule', 'The Vault opens only on the set days and hours, for example Monday to Saturday, 8:00–20:00 India time. At closing time open sessions end. Scheduled jobs keep running.', 'Off', 'On'],
  ]}},
  { h3: 'Emergency access' },
  { ul: [
   'A Vault admin can let one named person in **outside the office network, outside working hours, or both**, for a set time (up to 24 hours) and with a reason.',
   'The person still needs their password and 2FA, and all their normal permissions still apply. Emergency access only lifts the network or time rule.',
   'It ends by itself. Every grant is in the audit log, and the Vault admins and ISO are alerted when it is given and each time it is used.',
   'This replaces the plan\'s fixed "allowed outside the VPN" list with a time-limited one.',
  ]},
  { h3: 'Changing the rules' },
  { ul: [
   'Only a Vault admin can change the rules, the IP list or the hours. Every change is in the audit log.',
   'Switching a rule off, or adding an IP, alerts ISO at once.',
  ]},
  { h3: 'What this means for the server' },
  { ul: [
   'Because the rules are in the Vault, the AWS security group lets in **HTTPS (443) from anywhere**. No SSH port and no port 80 are open. Admins use AWS Session Manager.',
   'Nginx passes the real client IP to the Vault and rate-limits sign-in attempts. In production, **AWS WAF** in front adds managed attack rules and rate limits (plan).',
   'HTTPS certificates come from Let\'s Encrypt using a DNS check, with the `vault.` subdomain in Route 53 (decision D6).',
   'If the office internet provider changes the IP, a Vault admin updates the IP list in Settings. No AWS change is needed.',
  ]},
  { note: 'The trade-off: the sign-in page can be reached from the internet, and the office-IP rule is a setting rather than a firewall. 2FA, lockout, rate limits and (in production) WAF carry that weight. **Recommendation: keep the office-IP rule on, and use emergency access instead of switching it off.** If guests use the office Wi-Fi, put them on a separate network that does not leave through the same IP.', kind: 'warn' },
 ]},

 { id: 'auth', title: '8 · Sign-in, 2FA and sessions', blocks: [
  { h3: 'New user' },
  { ol: [
   'A person whose role has "Add and edit people" creates the user: role (from the roles table, section 11), teams or committees, scope, optional end date (as in the prototype). Only a Super admin gives the Super admin role.',
   'The Vault emails a **single-use invite link**. It is valid for 48 hours and stored only as a hash.',
   'At first sign-in the person sets a Vault password, and the browser creates their key pair (section 10).',
   'They set up 2FA by scanning a QR code and entering one code. **This step can\'t be skipped.** There are no self-service recovery codes: a lost phone goes through the recovery process in the plan.',
  ]},
  { h3: 'Every sign-in' },
  { ol: [
   'The person enters a username. The server returns that user\'s salt; for an unknown username it returns a fake salt that looks the same, so usernames can\'t be guessed.',
   'The browser turns the password into the auth key (section 10) and sends only that. **The Vault password itself never leaves the browser.**',
   'The person enters the 6-digit 2FA code. A code works once, within ±30 seconds.',
   'The server starts a session. The browser unlocks the person\'s private key in memory.',
  ]},
  { table: { cols: ['Rule', 'Setting'], widths: [45, 55], rows: [
   ['Wrong password or wrong 2FA code, 5 times', 'Locked for 15 minutes; Vault admins alerted'],
   ['10 failures in one day', 'Locked until a Vault admin unlocks it'],
   ['Session cookie', 'HttpOnly, Secure, SameSite=Strict; server-side sessions, so access can be ended instantly'],
   ['Idle time-out / longest session', '15 minutes (Settings) / 10 hours'],
   ['Reveal', 'Fresh 2FA code and a reason, every time (plan)'],
   ['Page reload', 'Asks for the Vault password again to unlock keys; 2FA is not asked again within the session'],
   ['Marked inactive, role changed, or password changed', 'Signed out on every device at once'],
   ['Outside the office-IP or working-hours rule', 'Refused and logged, unless the person has emergency access (section 7)'],
  ]}},
 ]},

 { id: 'rotation', title: '9 · Password rotation', blocks: [
  { p: 'Rotation covers both kinds of password, as decided. **Every period below is a setting** (decision D4): a default in Settings, an override per category, and an override per login. The numbers are only the starting values.' },
  { h3: 'A · Each person\'s Vault login password' },
  { table: { cols: ['Rule', 'Proposed default'], widths: [45, 55], rows: [
   ['Minimum length', '12 characters'],
   ['Not allowed', 'Common passwords (block list), the username, the company name'],
   ['Must be changed every', '**90 days** (Settings; 0 turns it off)'],
   ['Reminders', '14, 7 and 1 days before; at sign-in after the date, the change is required before anything else'],
   ['Reuse', 'The last 5 passwords can\'t be used again'],
   ['What a change does', 'The browser re-locks the person\'s private key with the new password. Nothing else is re-encrypted, so it takes a second.'],
   ['Forgotten password', 'Recovery: admin check plus 2 of the 3 key holders (plan, section 2b)'],
  ]}},
  { note: 'NIST guidance (SP 800-63B) advises against forced periodic changes, because people then choose weaker patterns. ISO 27001 accepts either approach if it is written down. Because you asked for rotation, it is on by default, together with the length rule and the block list. It is a setting, so it can be changed later without code changes.', kind: 'acc' },
  { h3: 'B · Asset passwords (portals, servers, DLT, domains and so on)' },
  { ul: [
   'Each category has a rotation period: **90 days** by default, **60 days** for privileged logins (Super Admin, root, owner). A single login can override it.',
   'The Vault tracks each login\'s **password age** (the plan\'s password age report). When a login is due, the custodians get a rotation task and reminders. If it is overdue, ISO is alerted under the existing alert-day settings.',
   'Rotation is also required after events: a leaver or a removed access (already in the plan), a suspected leak, and every password moved from the old spreadsheet.',
   'To rotate, the custodian\'s browser can generate a strong password. They change it at the provider and save it. The browser encrypts it with a **new item key** and seals that key only to the people who still hold the login, so removed people can\'t use an old key.',
   'For our own product portals, the password-change API (plan, product phase 1) does this in one click.',
  ]},
 ]},

 { id: 'crypto', title: '10 · Encryption design (Level 2)', blocks: [
  { p: 'This is the technical form of the plan\'s Level 2 encryption: the server and the database never see a readable secret or the keys that open it.' },
  { fig: 'keys', svg: figKeys, caption: 'From the Vault password to a login password. Every arrow that opens something happens in the browser.' },
  { table: { cols: ['Purpose', 'Method', 'Where'], widths: [30, 46, 24], rows: [
   ['Vault password → master key', 'Argon2id, 64 MB memory, 3 passes, random 16-byte salt per person. Settings stored per person so they can be raised later.', 'Browser (libsodium `crypto_pwhash`)'],
   ['Master key → auth key + wrap key', 'Key derivation (BLAKE2b) into two separate keys', 'Browser (`crypto_kdf`)'],
   ['Auth key at the server', 'Hashed again with Argon2id before storing', 'Server (Django Argon2 hasher)'],
   ['Personal key pair', 'X25519. Public key stored openly; private key stored encrypted with the wrap key (XChaCha20-Poly1305)', 'Created in the browser'],
   ['Item key', '256-bit random, one per login, replaced at every password change', 'Browser'],
   ['Secret fields', 'XChaCha20-Poly1305. The login ID, field ID and key version are bound in, so encrypted text can\'t be moved to another login.', 'Browser'],
   ['Sharing a login', 'Item key sealed to the holder\'s public key (sealed box). One copy per holder. Every login is also sealed to every active Super admin (section 11).', 'Custodian\'s browser'],
   ['Approval hold', 'A custodian\'s approval creates the sealed copy. The server releases it only after the category\'s approval steps are complete (1 or 2, section 11) and only until the end date (plan, section 5).', 'Server enforces'],
   ['Recovery key', 'X25519 key pair. The private part is split 2 of 3 (Shamir) between the key holders and kept offline. Each person\'s private key also has a sealed copy for it.', 'Created once at setup'],
   ['Server-side layer', 'Disk, database and backups encrypted with AWS KMS. 2FA secrets encrypted with an app key from Parameter Store.', 'AWS'],
  ]}},
  { h3: 'Limits we accept, and how we cover them' },
  { ul: [
   '**The server sends the browser code.** A changed release could leak secrets, so releases need a second-person review and admin approval, and developers get no production AWS access (plan).',
   '**A server could hand out a fake public key** to collect a sealed key. Each person\'s key fingerprint is shown on their page, and any key change is logged and alerted.',
   '**A compromised laptop** can see what its user reveals. Revealed passwords hide after 30 seconds, and the clipboard is cleared where the browser allows it.',
   '**Names, URLs and who holds what are not end-to-end encrypted.** They are protected by permissions, the IP allowlist and disk encryption, so search and reports keep working.',
  ]},
  { h3: 'Browser hardening' },
  { ul: [
   'Strict Content Security Policy: scripts only from the Vault itself, no inline scripts, Trusted Types, and no framing (`frame-ancestors \'none\'`).',
   '**No third-party code at run time**: no CDNs, no analytics, fonts hosted by the Vault.',
   'HSTS, `Referrer-Policy: no-referrer`, and a Permissions-Policy that turns off camera, microphone and location.',
   'Keys are kept in memory only, never in localStorage or cookies.',
  ]},
 ]},

 { id: 'perm', title: '11 · Permissions', blocks: [
  { p: 'Changed by CR-1 (1 Dec 2026). Roles and their permissions are data, set on the **Roles & permissions** screen. The default ticks for each role are in CR-1, section 3.' },
  { ul: [
   'One policy module decides every action: `can(user, action, object)`. Every API view calls it, and every list query is filtered by it. **Anything not allowed is denied.**',
   'The **list of permissions** is defined in the code, one per screen or action. **Which role has which permission** is stored in the database and changed on screen. The menu shows a page only if the person\'s role has a permission for it.',
   'The checks follow the plan\'s order: signed in with 2FA → the role allows the action → the object is in the person\'s scope (client, category, Logimax) → the person holds the login or is its custodian → a fresh 2FA code for a reveal.',
   'Scope is enforced on the server when access is given. A grant outside the person\'s scope is refused, as in the prototype. Scope applies to every role except Super admin.',
   'Where this document says "a Vault admin", it means any person whose role has the matching permission.',
  ]},
  { h3: 'Super admin' },
  { ul: [
   'A built-in role with every permission. It cannot be edited or deleted. There is always at least one active Super admin, nobody removes their own Super admin role, and only a Super admin opens Roles & permissions or gives the Super admin role.',
   'Every login is also sealed to every active Super admin, so a Super admin can reveal any password, always with a fresh 2FA code, a reason and an audit-log entry. Giving the role seals every existing login to the new Super admin in an existing Super admin\'s browser; removing it withdraws those copies.',
   'Every other role keeps the v1.0 rule: ISO, management and Vault admins never receive sealed keys unless a custodian has given them a login.',
   '**Second-person alerts.** Every reveal by a Super admin, every change to roles and permissions, every change to the access rules and every emergency access is emailed to the addresses in the setting "Super admin alerts", plus one daily summary of the Super admin\'s reveals. The addresses are added in Settings before go-live.',
   'A Super admin is never one of the 3 recovery key holders (D9).',
  ]},
  { h3: 'Approval steps' },
  { ul: [
   'Each category sets its approval steps: **1 step** (a person with "Approve (first step)" in scope approves, and access goes live) or **2 steps** (then a different person with "Approve (final step)" gives the final approval). Every category starts with 1 step.',
   'Nobody approves their own request, and nobody approves the same request twice. Every approval is in the audit log.',
  ]},
  { h3: 'Fixed rules (not settings)' },
  { p: '2FA for everyone; a fresh 2FA code and a reason for every reveal; the audit log cannot be switched off, edited or deleted; the Super admin rules above. These are in the code on purpose, so no permission can switch them off.' },
  { p: 'An automated test checks the default permissions of every role against every action, and that the fixed rules hold whatever the ticks say. **A new API endpoint without a permission fails CI.**' },
 ]},

 { id: 'audit', title: '12 · Audit log and monitoring', blocks: [
  { ul: [
   '**Logged:** sign-ins (success and failure, with IP), reveals with their reason, requests, approvals, grants and removals, user, role and scope changes, client imports, template and settings changes, office-IP and working-hours rule changes, emergency access, exports, and recovery. Secret values are never logged.',
   '**Append-only:** the app\'s database user may only add and read audit rows, not change or delete them. Each row stores a hash of the previous one, so any edit shows. A copy goes to S3 every day; in production with S3 Object Lock.',
   '**App logs** go to CloudWatch as JSON, with a request ID. A filter removes passwords, tokens and keys before anything is written.',
   '**Alarms:** server down, error rate, disk over 80%, a spike in failed sign-ins, a missed scheduled job, and credit use (Budgets).',
   'Production adds CloudTrail and GuardDuty, as in the plan.',
  ]},
 ]},

 { id: 'data', title: '13 · Data model, imports and jobs', blocks: [
  { h3: 'Main tables' },
  { table: { cols: ['Area', 'Tables', 'Notes'], widths: [16, 40, 44], rows: [
   ['Clients', '`client`, `client_import`, `client_import_row`', 'PM client code is unique, ignoring capitals. Clients are never deleted; they become inactive.'],
   ['People', '`user`, `user_scope`, `team`, `team_member`, `committee`, `committee_member`', 'User holds role, status, end date, password-changed date, key-derivation salt and settings, public key, encrypted private key, recovery copy, 2FA secret (encrypted).'],
   ['Templates', '`category`, `template_section`, `template_field`, `option_list`, `option_value`, `reminder_rule`', 'Fields in use can only be switched off, never deleted. The category holds its rotation period and exit checklist.'],
   ['Assets', '`asset`, `asset_row`, `login`', 'Non-secret values in a JSON column, checked against the template. A login holds encrypted text per secret field, its key version, password-changed date and rotation period.'],
   ['Access', '`key_grant`, `access_request`, `approval_step`, `exit_task`, `access_review`', 'A key grant holds the sealed item key, its status (held, active or ended), its dates and who gave it.'],
   ['System', '`audit_event`, `notification`, `setting`, `recovery_request`', 'GitHub tables come with the GitHub phase.'],
  ]}},
  { h3: 'Client import (in place of the PM sync for now)' },
  { ol: [
   'The Vault admin uploads a CSV or Excel (.xlsx) file: up to 2 MB and 5,000 rows, with columns `client_code`, `client_name` and `status`.',
   'The server checks every row and shows each one as **New, Update, No change or Skipped**, with the reason. Nothing is saved yet.',
   'The admin confirms. All rows are saved in one transaction and written to the import history and the audit log.',
  ]},
  { ul: [
   'Clients are matched on the **PM client code**, so importing the same file twice changes nothing. When the PM sync comes, it reads PM\'s list with the same code and updates the same clients.',
   'Import never deletes. A name already used by another code is skipped, and so is a code repeated in the file.',
   'Cells that start with `=`, `+`, `-` or `@` are stored as text and escaped on export, so a spreadsheet can\'t run them as formulas.',
  ]},
  { h3: 'Scheduled jobs' },
  { table: { cols: ['Job', 'When', 'What it does'], widths: [22, 22, 56], rows: [
   ['Send emails', 'Every minute', 'Sends from the outbox through SES, with retries. Messages carry names, dates and a Vault link only.'],
   ['End access', 'Every 15 minutes', 'Ends grants past their end date, withdraws the sealed keys, opens exit tasks.'],
   ['Reminders', 'Daily 09:00', 'Expiry dates, rotation due, Vault passwords about to expire, accounts about to end.'],
   ['ISO alerts', 'Daily 09:30', 'Overdue exit tasks and rotations, using the alert-day settings.'],
   ['Backup + audit copy', 'Daily 19:30', 'Encrypted database dump and audit copy to S3.'],
   ['Working hours', 'At closing time', 'When the working-hours rule is on, ends open sessions. Emergency access ends at its own end time.'],
   ['GitHub check', 'Daily', 'Later, with the GitHub phase.'],
  ]}},
  { p: 'All times are India time. Each job records a heartbeat, and a missed one raises an alarm.' },
 ]},

 { id: 'backup', title: '14 · Backups and recovery', blocks: [
  { table: { cols: ['', 'UAT (free plan)', 'Production'], widths: [20, 38, 42], rows: [
   ['Backup', 'Daily encrypted database dump to S3, kept 14 days', 'RDS automatic backups kept 14 days, plus weekly AWS Backup copies'],
   ['Restore test', 'Monthly', 'Monthly, recorded as ISO evidence'],
   ['Target', 'Best effort', 'Lose at most 24 hours of data; back up within 4 hours (proposed)'],
  ]}},
  { note: 'Backups hold only encrypted text for secrets. If people forget their passwords and two of the three recovery shares are lost, those secrets can\'t be recovered by anyone. Store each recovery share offline, in a separate place.', kind: 'warn' },
 ]},

 { id: 'paid', title: '15 · Moving from the free plan to paid', blocks: [
  { p: 'When development is complete, or when the free plan is about to end, whichever comes first:' },
  { ol: [
   'Create a **separate production AWS account** under AWS Organizations, with MFA on the root user and no developer users (plan).',
   'Run the same Terraform with production sizes: RDS MySQL 8.4, a load balancer with WAF and a free ACM certificate, CloudTrail and GuardDuty. The plan estimates about US$90–150 a month.',
   'Deploy the exact release that passed UAT, and switch on the working-hours rule (decision D3).',
   'Start empty, with no data copied from UAT (it is made-up). Import clients, create users, record NDAs, then enter assets client by client, **changing each spreadsheet password as it is entered** (plan).',
   'Keep UAT for testing future releases. If its free plan ends first, upgrade that account (about US$15–25 a month), or stop it between test rounds.',
  ]},
  { p: 'If development is not finished by 28 May 2027, upgrade the UAT account to the paid plan before then. Its resources stay as they are.' },
 ]},

 { id: 'decide', title: '16 · Decisions', blocks: [
  { p: 'D1–D9 answered by the project owner on 28 Nov 2026; D10–D13 on 1 Dec 2026 (CR-1). The backup question in D9 is deferred until development is complete.' },
  { table: { cols: ['#', 'Question', 'Decided'], widths: [7, 30, 63], rows: [
   ['D1', 'Technology', 'The stack the developers already use: Django 5.2 LTS + DRF, React 19 + Vite + TypeScript, MySQL 8.4. Plus libsodium.js for the browser encryption.'],
   ['D2', 'UAT database', 'MySQL in Docker on the UAT server; RDS only in production.'],
   ['D3', 'Working hours', 'UAT runs all hours during development. A working-hours access rule is a **mandatory feature in Settings**: off during development, on in production, with time-limited emergency access outside hours (section 7).'],
   ['D4', 'Rotation periods', 'All periods are settings: a default, per category and per login. Starting values: Vault password 90 days, asset passwords 90, privileged 60 (section 9).'],
   ['D5', 'Access from outside the office', 'Not hard-wired. The office-IP rule is a switch in Settings with time-limited emergency access, enforced by the Vault (section 7). Recommended: keep it on.'],
   ['D6', 'Company DNS', 'Akila (project owner). Points the `vault.` subdomain to Route 53 (US$0.50 a month) and adds the SES email records.'],
   ['D7', 'AWS setup written as code', 'Yes, Terraform.'],
   ['D8', 'Email sender', 'A no-reply address on the company domain (already available), with SPF and DKIM records; ask AWS for SES production access.'],
   ['D9', 'Production AWS admin', 'Akila (project owner). Plan rule: the AWS admin is not one of the 3 recovery key holders. **Deferred:** a backup AWS admin or sealed emergency root access, decided after development.'],
   ['D10', 'Roles and permissions', 'Set on screen (Roles & permissions), starting from the defaults in CR-1. A built-in Super admin role has every permission (section 11).'],
   ['D11', 'Super admin and passwords', 'Option A: every login is sealed to every Super admin, with second-person alerts and a daily summary. The alert email addresses are added in Settings before go-live.'],
   ['D12', 'Approval steps', 'Set per category: 1 or 2 steps. Every category starts with 1 step, so the Super admin can approve alone; switch to 2 when a second person joins.'],
   ['D13', 'Recovery key holders', 'Management people, each with a Vault account (the User or Management role is enough). Not the Super admin (D9). Named in Settings before go-live.'],
  ]}},
 ]},

 { id: 'next', title: '17 · What comes next', blocks: [
  { ol: [
   'Approved and frozen as v1.0 on 28 Nov 2026; v2.0 on 1 Dec 2026 through CR-1. Any later change is raised as a change request, confirmed by the project owner, and recorded as a new version.',
   'The prototype gets the new Settings: rotation periods and a rotation-due list (section 9), and the office-IP rule, working-hours rule and emergency access (section 7).',
   'Development document: code structure, coding and security rules, review checklist, local setup.',
   'Testing document: UAT test checklists for every flow, the role permission matrix, security tests and sign-off.',
   'Deployment document: free-plan setup steps, release approval, backups, and the move to the paid account.',
  ]},
 ]},
];
