// Asset Vault — Development document (secure development procedure).
// One source for both outputs: build.mjs turns this into docs/development-document.html and .docx.
// Inline markup in strings: **bold** and `code`.
// Change rule: nothing here changes without the project owner's confirmation; every change adds a row to `changelog`.

export const meta = {
  file: 'development-document',
  title: 'Asset Vault Development Document',
  short: 'Development document',
  eyebrow: 'Asset Vault · Development document',
  subtitle: 'How the Vault is developed, reviewed and changed',
  lede: 'The procedure every change to the Asset Vault follows, from ticket to sign-off: who does what, the Git and pull request rules, the automatic checks, the coding and secure-coding rules, the rules for the AI coding agent, and the records kept for the ISO audit.',
  version: '0.1',
  status: 'Draft for review',
  date: '30 Nov 2026',
  owner: 'Akila, project owner, Logimax',
  approvedBy: 'Pending',
  audience: 'Anyone who writes or reviews code for the Vault, the AI coding agent, and ISO auditors',
};

export const changelog = [
  ['0.1', '30 Nov 2026', 'First draft for review.', 'Pending'],
];

export const related = [
  ['Planning', 'asset-vault-plan.html (agreed plan, 27 Nov 2026). To be issued as Planning document v1.0.'],
  ['Design', 'design-document v1.0, approved 28 Nov 2026. What is built.'],
  ['Development', 'This document. How it is built and changed.'],
  ['Testing', 'Next: test levels, UAT/IAT checklists per flow, role permission matrix, security tests, sign-off form.'],
  ['Deployment', 'After that: environments, UAT setup, release approval, rollback, backups, move to production.'],
];

const M = id => `<defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah"/></marker></defs>`;
const box = (x, y, t1, t2, cls = 'bx') => `<rect x="${x}" y="${y}" width="140" height="64" rx="10" class="${cls}"/><text x="${x + 70}" y="${y + 27}" class="t tb c">${t1}</text><text x="${x + 70}" y="${y + 46}" class="ts c">${t2}</text>`;

const figCycle = `<svg class="dg" viewBox="0 0 960 300" role="img" aria-label="The change cycle. A GitHub Issue ticket, then a branch, then code and tests written with the AI agent, then a pull request opened by the bot account, then automatic checks, then Akila's review. After approval the change is merged and deployed to UAT automatically, Akila tests it with the checklist, and signs it off. A defect found in testing becomes a new ticket and goes round the same loop.">
${M('c1')}
<text x="10" y="24" class="lbl">THE CHANGE CYCLE</text>
${box(10, 40, '1 · Ticket', 'GitHub Issue')}
${box(170, 40, '2 · Branch', 'one per ticket')}
${box(330, 40, '3 · Code + tests', 'AI agent, guided', 'bx-acc')}
${box(490, 40, '4 · Pull request', 'by the bot account')}
${box(650, 40, '5 · Checks', 'tests, scans, build')}
${box(810, 40, '6 · Review', 'Akila approves', 'bx-sec')}
<line x1="152" y1="72" x2="166" y2="72" class="ar" marker-end="url(#c1)"/>
<line x1="312" y1="72" x2="326" y2="72" class="ar" marker-end="url(#c1)"/>
<line x1="472" y1="72" x2="486" y2="72" class="ar" marker-end="url(#c1)"/>
<line x1="632" y1="72" x2="646" y2="72" class="ar" marker-end="url(#c1)"/>
<line x1="792" y1="72" x2="806" y2="72" class="ar" marker-end="url(#c1)"/>
<line x1="880" y1="106" x2="880" y2="166" class="ar" marker-end="url(#c1)"/>
${box(810, 170, '7 · Merge', 'auto-deploy to UAT')}
${box(650, 170, '8 · UAT / IAT', 'Akila tests', 'bx-acc')}
${box(490, 170, '9 · Sign-off', 'ticket closed')}
<line x1="808" y1="202" x2="794" y2="202" class="ar" marker-end="url(#c1)"/>
<line x1="648" y1="202" x2="634" y2="202" class="ar" marker-end="url(#c1)"/>
<path d="M720 236 V276 H80 V110" class="ar" marker-end="url(#c1)"/>
<text x="400" y="268" class="ts c">Defect found → new ticket → same loop</text>
<text x="100" y="186" class="ts">High-risk code (encryption, sign-in, permissions,</text>
<text x="100" y="204" class="ts">audit log, Terraform) also needs an independent</text>
<text x="100" y="222" class="ts">review before it reaches production (section 3).</text>
</svg>`;

export const sections = [
 { id: 'purpose', title: '1 · Purpose and scope', blocks: [
  { p: 'This is the Vault\'s **secure development procedure**. It applies to all application code, tests, infrastructure code (Terraform), deployment files and configuration, whether a person or an AI agent writes them.' },
  { p: 'What is built is fixed by the Design document v1.0. This document fixes **how** it is built, so that every change can be traced from its ticket to its sign-off.' },
  { table: { cols: ['ISO 27001:2022 control', 'Where it is covered'], widths: [45, 55], rows: [
   ['A.5.3 Segregation of duties', 'Section 3'],
   ['A.5.8 Information security in project management', 'Sections 7, 14, 15'],
   ['A.8.4 Access to source code', 'Sections 4, 13'],
   ['A.8.25 Secure development life cycle', 'This whole document'],
   ['A.8.26 / A.8.27 Security requirements and secure architecture', 'Design document v1.0'],
   ['A.8.28 Secure coding', 'Sections 10, 11'],
   ['A.8.29 Security testing in development and acceptance', 'Section 9, and the Testing document'],
   ['A.8.31 Separation of development, test and production', 'Section 12, and the Deployment document'],
   ['A.8.32 Change management', 'Sections 7, 8, 15'],
   ['A.8.33 Test information', 'Section 12'],
  ]}},
 ]},

 { id: 'roles', title: '2 · Roles', blocks: [
  { table: { cols: ['Role', 'Who', 'Does', 'Does not'], widths: [17, 17, 40, 26], rows: [
   ['Project owner', 'Akila', 'Owns the requirements and tickets. Guides the AI agent. Reviews and approves every pull request. Tests on UAT and signs off. Approves releases. Production AWS admin.', 'Hold a recovery key share (Design D9)'],
   ['AI coding agent', 'Claude Code, under its own GitHub account', 'Writes code and tests on a branch. Opens pull requests. Explains its changes.', 'Merge, push to `main`, touch production, see real data or secrets'],
   ['Independent reviewer', 'To be named (decision V3)', 'Reviews high-risk changes before they reach production, and the full security review before go-live.', 'Write the code they review'],
   ['ISO manager', 'ISO / information security manager', 'Signs off each production release and the go-live security review.', 'Write or merge code'],
  ]}},
 ]},

 { id: 'sod', title: '3 · Segregation of duties', blocks: [
  { p: 'Normally the person who writes a change is not the person who approves it. Here one person guides the AI, reviews and approves. ISO 27001 (A.5.3) accepts this when segregation is not practical, **provided compensating controls are written down and followed**. These are ours:' },
  { ol: [
   '**The AI agent has its own GitHub account** (for example `logimax-vault-bot`). Every AI-written change is recorded under that account, and GitHub does not let an author approve their own pull request, so Akila\'s approval is a real, separate step.',
   '**Automatic checks must pass before anything merges** (section 9). Nobody can skip or switch them off for a single change, including admins.',
   '**An automated AI code review runs on every pull request** and its findings stay in the pull request. It is a second opinion, not a replacement for Akila\'s review.',
   '**High-risk code gets an independent review before production.** High risk means: the encryption module, sign-in and 2FA, the permission (policy) module, the audit log, the office-IP and working-hours rules, and Terraform security settings. The independent reviewer approves these before the release is approved.',
   '**A full independent security review before go-live**, signed off by the ISO manager (Testing document).',
   '**Production releases need two approvals**: Akila and the ISO manager (Deployment document).',
  ]},
  { note: 'GitHub can enforce controls 1 and 2 (branch protection) on a **private** repository only on a paid plan: GitHub Team for an organisation (about US$4 per user per month) or the plan the company already has. Check this before setup (decision V2).', kind: 'warn' },
 ]},

 { id: 'tools', title: '4 · Repository and tools', blocks: [
  { ul: [
   '**Repository:** one private repository, `asset-vault`, in the company GitHub organisation. Only Akila (admin) and the AI agent\'s account (write, no admin) have access. Access is reviewed every quarter.',
   '**Tickets:** GitHub Issues in the same repository, so every ticket links to its branches and pull requests.',
   '**Automatic checks:** GitHub Actions.',
   '**Dependency alerts:** Dependabot, weekly.',
   '**Secret scanning:** GitHub secret scanning and push protection, plus `gitleaks` in the checks.',
  ]},
  { h3: 'Folder structure' },
  { table: { cols: ['Folder', 'What is in it'], widths: [28, 72], rows: [
   ['`backend/`', 'Django project. One app per area: `accounts`, `clients`, `catalog` (categories, templates), `assets`, `access` (grants, approvals, exit tasks), `audit`, `notify`, `settings_app`, `policy` (permissions).'],
   ['`frontend/`', 'React + Vite + TypeScript. `src/features/` per screen area; `src/crypto/` is the only place that calls libsodium.'],
   ['`infra/terraform/`', 'AWS setup: `modules/` shared, `uat/` and `prod/` with their own sizes and state.'],
   ['`deploy/`', 'Docker Compose, Nginx and systemd timer files.'],
   ['`.github/`', 'Workflows, pull request template, issue templates, CODEOWNERS (marks the high-risk paths).'],
   ['`docs/`', 'The project documents and their build tools. `docs/records/` holds sign-offs and release records.'],
   ['`prototype/`', 'The frozen clickable prototype, kept as the screen reference.'],
  ]}},
 ]},

 { id: 'tickets', title: '5 · Tickets (GitHub Issues)', blocks: [
  { table: { cols: ['Type', 'Label', 'Used for'], widths: [20, 22, 58], rows: [
   ['Feature', '`feature`', 'One slice of the build plan (Design document), or part of one'],
   ['Defect', '`defect`', 'Something that does not match the ticket, the design or the prototype. Found in UAT or later'],
   ['Change request', '`change-request`', 'Anything that changes the frozen requirements (section 15)'],
   ['Security', '`security`', 'A vulnerability, a dependency alert, or a finding from a review'],
  ]}},
  { p: 'Every ticket has: what is needed, **acceptance criteria** (testable statements, taken from the Design document section or the prototype screen), and links. The ticket number is the reference everywhere: VAULT-12 means GitHub issue #12.' },
 ]},

 { id: 'git', title: '6 · Branches and commits', blocks: [
  { ul: [
   '`main` is protected: changes arrive only through an approved pull request with passing checks. No direct pushes, no force-pushes, no deleting it.',
   'One branch per ticket, made from the latest `main`: `feature/12-client-import`, `fix/31-import-duplicate-code`, `cr/40-extra-client-field`, `hotfix/55-session-timeout`.',
   'Commit messages start with the ticket and say why: `VAULT-12: Check client codes case-insensitively, so re-imports never duplicate`.',
   'Commits by the AI agent are made under its own account. Commits Akila makes alongside are under Akila\'s account.',
   'No secrets, real data or `.env` files in any commit. `gitleaks` runs before every commit on the laptop and again in the checks.',
   'Pull requests are merged with **squash merge**, so `main` has one commit per ticket.',
  ]},
 ]},

 { id: 'cycle', title: '7 · The change cycle', blocks: [
  { p: 'Every change follows these steps. Each step leaves a record (section 16).' },
  { fig: 'cycle', svg: figCycle, caption: 'One loop per ticket. Production releases follow the Deployment document.' },
  { table: { cols: ['#', 'Step', 'Who', 'Done when'], widths: [5, 35, 20, 40], rows: [
   ['1', 'Ticket with acceptance criteria', 'Akila', 'Labelled, criteria written, linked to its Design section or prototype screen'],
   ['2', 'Branch from `main`', 'AI agent', 'Named after the ticket'],
   ['3', 'Code and unit tests, together', 'AI agent, guided by Akila', 'Tests pass on the laptop; tests cover the acceptance criteria'],
   ['4', 'Pull request, using the template', 'AI agent', 'Template filled in completely (section 8)'],
   ['5', 'Automatic checks', 'GitHub Actions', 'All checks green (section 9)'],
   ['6', 'Review', 'Akila (+ independent reviewer for high-risk code)', 'Diff and AI review read, questions answered, approved'],
   ['7', 'Merge, automatic deploy to UAT', 'Akila merges', 'UAT shows the new version'],
   ['8', 'UAT / IAT test', 'Akila', 'Checklist run on UAT (Testing document); defects raised as tickets'],
   ['9', 'Sign-off', 'Akila', 'Sign-off recorded on the ticket; ticket closed'],
  ]}},
 ]},

 { id: 'pr', title: '8 · Pull requests', blocks: [
  { p: 'The pull request template has these parts. A pull request with an empty part is not reviewed.' },
  { ol: [
   '**Ticket:** link (VAULT-n).',
   '**What and why:** in plain words.',
   '**How it was tested:** which tests were added, and what was checked by hand. Screenshots use made-up data only.',
   '**Security checklist:** does it touch encryption, sign-in/2FA, permissions, the audit log, the access rules, or Terraform? Add or change a dependency? Change the database? Handle secrets or files?',
   '**AI assistance:** which agent, and anything it could not check.',
   '**Removed or weakened tests:** listed with the reason, or "none".',
  ]},
  { ul: [
   'Keep a pull request small: one ticket, ideally under about 400 changed lines, so it can be reviewed properly.',
   'A pull request touching a high-risk path (marked in CODEOWNERS) waits for the independent review before it can be released to production.',
  ]},
 ]},

 { id: 'checks', title: '9 · Automatic checks', blocks: [
  { p: 'All of these run on every pull request. A red check blocks the merge.' },
  { table: { cols: ['Check', 'Tools', 'Blocks merge'], widths: [36, 44, 20], rows: [
   ['Backend unit and API tests', '`pytest`', 'Yes'],
   ['Frontend tests', '`vitest`', 'Yes'],
   ['Role permission matrix: every role against every API action', '`pytest` (own test)', 'Yes'],
   ['Encryption tests with fixed test vectors', '`vitest`', 'Yes'],
   ['Code style and types', '`ruff`, `mypy`, `eslint`, `tsc --strict`', 'Yes'],
   ['Test coverage', '80% overall; 95% for `crypto`, `policy`, `accounts`, `audit`', 'Yes'],
   ['Database migration check', '`manage.py makemigrations --check`', 'Yes'],
   ['Django deployment settings', '`manage.py check --deploy`', 'Yes'],
   ['Dependency vulnerabilities', '`pip-audit`, `npm audit`', 'Yes, for high and critical'],
   ['Code security scan', '`bandit`, `semgrep`', 'Yes, for high'],
   ['Secrets', '`gitleaks`', 'Yes'],
   ['Terraform', '`terraform fmt`, `validate`, `checkov`', 'Yes'],
   ['Build', 'Docker images for backend and frontend', 'Yes'],
   ['AI code review', 'Automated reviewer on the pull request', 'No: findings must be answered in the PR'],
  ]}},
 ]},

 { id: 'coding', title: '10 · Coding and secure-coding rules', blocks: [
  { h3: 'Backend (Python, Django)' },
  { ul: [
   'Every API view asks the policy module, `can(user, action, object)`, and every list query is filtered by it. Nothing is allowed by default.',
   'Database access through the Django ORM only. No SQL built from strings.',
   'Serializers list their fields explicitly; never "all fields".',
   'Settings come from environment variables or Parameter Store. `DEBUG` is off everywhere except a laptop.',
   'No secrets, passwords, tokens, keys or personal data in logs. The log filter (Design section 12) is not bypassed.',
   'The server never fetches a URL a user typed in (asset URLs are stored, never opened by the server).',
  ]},
  { h3: 'Frontend (React, TypeScript)' },
  { ul: [
   'TypeScript strict mode. No `dangerouslySetInnerHTML`.',
   'Only `src/crypto/` calls libsodium, and only with the methods in Design section 10. No home-made cryptography.',
   'Keys live in memory only: never in localStorage, sessionStorage, IndexedDB or cookies.',
   'No third-party scripts, fonts or analytics loaded at run time.',
  ]},
  { h3: 'OWASP Top 10 (2021): how each risk is handled' },
  { table: { cols: ['Risk', 'Our control'], widths: [36, 64], rows: [
   ['A01 Broken access control', 'Policy module + role permission matrix test'],
   ['A02 Cryptographic failures', 'libsodium only, as in Design section 10; test vectors'],
   ['A03 Injection', 'ORM only; React escaping; no `dangerouslySetInnerHTML`'],
   ['A04 Insecure design', 'Approved Design document; independent review of high-risk code'],
   ['A05 Security misconfiguration', '`check --deploy`, `checkov`, strict security headers'],
   ['A06 Vulnerable components', 'Pinned versions, Dependabot, `pip-audit`, `npm audit`'],
   ['A07 Identification and authentication failures', '2FA, lockout, rate limits, server-side sessions'],
   ['A08 Software and data integrity failures', 'Reviewed and approved releases, lock files, no run-time CDNs'],
   ['A09 Logging and monitoring failures', 'Append-only audit log, alarms (Design section 12)'],
   ['A10 Server-side request forgery', 'The server never fetches user-supplied URLs'],
  ]}},
 ]},

 { id: 'deps', title: '11 · Dependencies', blocks: [
  { ul: [
   'Exact versions, with lock files committed (`uv.lock` or `requirements.txt` with hashes for Python, `package-lock.json` for the frontend).',
   'Adding a dependency is ticked in the pull request\'s security checklist, with the reason. Prefer well-known, maintained packages.',
   'Licences allowed without asking: MIT, BSD, Apache-2.0, ISC. Anything else needs Akila\'s approval in the pull request.',
   'Dependabot pull requests go through the same cycle as any other change.',
  ]},
 ]},

 { id: 'data', title: '12 · Environments, secrets and test data', blocks: [
  { ul: [
   'Three environments, kept apart: laptop, UAT, production (Deployment document). Code reaches production only through the release process.',
   '**Made-up data only** on laptops and UAT. A command, `manage.py seed_demo`, creates the same sample clients, people and assets as the prototype.',
   'Real data, real passwords and production backups are **never** copied to a laptop or to UAT, not even to reproduce a defect.',
   'Secrets are never in the repository. A `.env.example` lists the names with dummy values; real values live in Parameter Store.',
  ]},
 ]},

 { id: 'ai', title: '13 · Rules for the AI coding agent', blocks: [
  { ol: [
   'The agent runs on Akila\'s laptop, inside this repository, and follows `CLAUDE.md` and these documents. Changes to `CLAUDE.md` go through a pull request like any other file.',
   'It works only on a branch named after a ticket, pushes under its own GitHub account, and opens a pull request. It **never merges, never pushes to `main`**, and never changes branch protection, check settings or CODEOWNERS.',
   'It has **no access** to production AWS, real data or production secrets. On UAT it may read logs only.',
   'It writes tests with the code. It **must not delete, skip or weaken a test** to make checks pass; any test change is listed in the pull request.',
   'It states in the pull request what it changed, why, and anything it could not check.',
   'Akila reads the diff and the AI review before approving. **Akila is accountable for every merged change.**',
  ]},
 ]},

 { id: 'done', title: '14 · Definition of done', blocks: [
  { p: 'A ticket is done only when all of these are true:' },
  { ul: [
   'Every acceptance criterion is met.',
   'Unit tests written and passing; the role permission matrix updated if an action was added.',
   'All automatic checks green; no open high or critical finding.',
   'Pull request approved (and independently reviewed, for high-risk code).',
   'Deployed to UAT, tested with the checklist, and signed off.',
   'Documents updated if behaviour changed, after the owner\'s confirmation.',
  ]},
 ]},

 { id: 'cr', title: '15 · Changes after the freeze', blocks: [
  { ol: [
   'Raise a ticket labelled `change-request`: what, why, and who asked.',
   'Write the impact: which documents, screens and security rules change, and the effort and cost.',
   'Akila approves or rejects it in a ticket comment. Nothing is built before approval.',
   'The affected documents are updated first (new version and change-log row), then the change goes through the normal cycle.',
  ]},
  { p: '**Urgent fixes** (`hotfix/` branches) follow the same cycle and the same checks, only faster. No step is skipped; the reason for urgency is written on the ticket.' },
 ]},

 { id: 'records', title: '16 · Records kept for the ISO audit', blocks: [
  { table: { cols: ['Record', 'Where', 'Kept'], widths: [36, 40, 24], rows: [
   ['Tickets, acceptance criteria, change requests, approvals', 'GitHub Issues', 'Life of the system'],
   ['Code changes, reviews, AI review findings', 'GitHub pull requests', 'Life of the system'],
   ['Check results', 'GitHub Actions; summary copied into each release record', 'Actions logs 90 days; release record for life'],
   ['UAT sign-offs', 'Ticket comment, and `docs/records/` per release', 'Life of the system'],
   ['Release and deployment records', '`docs/records/` and GitHub Releases', 'Life of the system'],
   ['Repository access reviews', '`docs/records/access-reviews/`', 'Life of the system'],
  ]}},
  { note: 'GitHub keeps check logs for only 90 days by default, so each release record copies the summary of the checks for every change in that release.', kind: 'acc' },
 ]},

 { id: 'decide', title: '17 · Decisions needed from you', blocks: [
  { table: { cols: ['#', 'Decision', 'Recommendation'], widths: [7, 43, 50], rows: [
   ['V1', 'A separate GitHub account for the AI agent', 'Yes, for example `logimax-vault-bot`: write access to this repository only, no admin'],
   ['V2', 'GitHub plan for branch protection on a private repository', 'Check the company plan; if it is Free, upgrade to GitHub Team'],
   ['V3', 'Independent reviewer for high-risk code and the go-live security review', 'A developer from another Logimax team, or an outside security firm for the go-live review'],
   ['V4', 'Repository', 'Private repository `asset-vault` in the company GitHub organisation'],
   ['V5', 'Automated AI code review on every pull request', 'Yes; it may have a small usage cost'],
  ]}},
 ]},
];
