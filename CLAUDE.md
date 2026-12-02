# Asset Vault — notes for Claude Code

Read `README.md` first. This file holds the project decisions and working rules that aren't obvious from the code.
It is kept in git on the D: drive on purpose, so every change to it can be tracked. Don't keep project notes on the C: drive.

## Working rules

- **Documents need the owner's confirmation.** The project documents (Planning, Design, Development, Testing, Deployment) never change without the project owner's explicit confirmation. Propose the change and wait for a yes. Then edit `docs/tools/content/<name>.mjs` (never the generated `.html` or `.docx`), bump the version, add a change-log row, and rebuild with `node build.mjs` in `docs/tools`.
- Documents are delivered as **HTML + Word (.docx)**, built from the one content file.
- Keep temporary and generated files on the D: drive (for example `docs/tools/.tmp/`). The C: drive is nearly full.
- Don't commit without being asked. Work on a branch, merge to `main` after review (README).

## How the Vault is built (owner's answers, 30 Nov 2026)

- **Developer:** Akila (project owner), with an AI coding agent (Claude Code) doing most of the writing.
- **Code reviewer:** Akila. Because one person directs, reviews and approves, the Development document lists compensating controls for segregation of duties (ISO 27001 A.5.3).
- **Tickets:** GitHub Issues.
- **Git status:** the repo is local only (no GitHub remote yet) and has one commit, "Initial import". The `gh` CLI is not installed; GitHub Desktop is.
- Requirements are **frozen**: Design document v1.0 was approved on 28 Nov 2026. Later changes are numbered change requests.

## Constraints (as of 28 Nov 2026)

- AWS **Free plan** account: ends 28 May 2027, US$100 credits. UAT runs there with made-up data only. Production goes into a separate paid account later.
- **No VPN.** The office has a static public IP.
- **2FA** is mandatory from day one. **Password rotation** applies to both asset passwords and each person's Vault login password.
- **No PM sync yet.** Clients come in by CSV/XLSX import, matched on the PM client code. Bulk import of existing assets is deferred.

## Design decisions (Design document, section 16)

| # | Decision |
|---|---|
| D1 | The stack the developers already use: Django 5.2 LTS + DRF, React 19 + Vite + TypeScript, MySQL 8.4, plus libsodium.js for browser encryption |
| D2 | UAT: MySQL in Docker on the UAT server. Production: RDS |
| D3 | UAT runs all hours during development. A **working-hours access rule** is a mandatory feature in Settings (on/off, days and hours), switched on in production, with time-limited emergency access outside hours |
| D4 | All rotation periods are settings (global, per category, per login). Starting values: Vault password 90 days, asset passwords 90, privileged 60 |
| D5 | The office-IP rule is **not hard-wired**: it is a switch in Settings with time-limited exceptions, enforced by the app (see Design document section 7) |
| D6 | DNS: Akila (project owner) points the `vault.` subdomain to Route 53 and adds the SES records |
| D7 | Terraform for the AWS setup |
| D8 | A no-reply sender on the company domain (already available), with SPF and DKIM |
| D9 | Production AWS admin: Akila (project owner), who therefore must not be one of the 3 recovery key holders. Backup admin / emergency root access: decide after development |
| D10 | (CR-1, 1 Dec 2026) Roles and permissions are set on screen. The permission list is in code (`backend/policy/catalog.py`); the ticks are in the `role` table. Built-in **Super admin** has everything. Akila is Super admin |
| D11 | Super admin sees every password (Option A): every login is sealed to every Super admin, with second-person alerts (setting `alerts.super_admin_emails`, filled in before go-live) and a daily reveal summary |
| D12 | Approval steps per category: 1 or 2. Every category starts with 1 step |
| D13 | Recovery key holders: management people with Vault accounts, never a Super admin. Named before go-live |
