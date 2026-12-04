# Asset Vault

Asset Vault stores the logins of our organisation's service assets and our clients' assets in one place. It covers admin portals, servers, DLT, domains, payment gateways and the GitHub organisation.

- Its secrets are zero-knowledge encrypted, so they are hidden even from developers and server admins.
- Every grant and every removal goes through ISO approval.
- It keeps the ISO reports.

This is a **separate system**. It shares no code, menus, database, login or deployment with PM. The only links to PM are:

- Vault → PM: asset name, category, client and expiry date. Never URLs, usernames or passwords.
- Vault ← PM: the client list, read only.

## What is in this repository today

| Path | What it is |
|---|---|
| `prototype/index.html` | Clickable prototype with sample data. It has 5 logins (User, Committee, ISO, Management, Vault admin) and 31 screens, including client import and user creation, and opens on a guide page. |
| `docs/asset-vault-plan.html` | The agreed plan: encryption, dynamic templates, committees, ISO approvals, the GitHub rules, the AWS setup and the separate codebase. |
| `docs/design-document.html` / `.docx` | Design document **v2.0, approved 1 Dec 2026** (v1.0 froze the requirements on 28 Nov; v2.0 adds change request CR-1): architecture, technology, AWS free-plan setup, office-IP and working-hours rules, 2FA, password rotation, encryption, permissions, data, and the decisions taken. |
| `docs/development-document.html` / `.docx` | Development document v0.1 (draft for review): roles, segregation of duties, Git and pull request rules, automatic checks, secure coding, the AI-agent rules, and the records kept for ISO. |
| `docs/cr-1-roles-permissions.html` / `.docx` | Change request CR-1 v1.0, approved 1 Dec 2026: roles and permissions set on screen, the Super admin role, approval steps per category, and the default permission checklist. |
| `docs/tools/` | Builds each document as HTML and Word from one content file. See "Project documents" below. |

## Run the real app on your laptop

The real app lives in `backend/` (Django API) and `frontend/` (React). Tools and caches stay inside the project in `.dev/` (git-ignored), on the D: drive.

1. **Once:** double-click `setup-local-db.bat` and type your MySQL root password. It creates the local database `asset_vault_dev` and its own MySQL user. The user's password is in `backend/.env`, which is git-ignored.
2. **Each time:** double-click `start-dev.bat`. Two windows open (API and app), then the browser opens http://localhost:5173. Close the two windows to stop.
3. **First Super admin, once:** in `backend/`, run `manage.bat create_admin --username <you> --email <your email> --name "<Your name>"`. Open the link it prints, set your Vault password, and scan the QR code with an authenticator app.
4. **Starting masters, once:** in `backend/`, run `manage.bat seed_defaults`. It loads the prototype's teams, option lists, reminder rules and six categories with their forms and list screens. It is safe to run again, and it adds no clients, people or passwords.

What the app does so far:
- **Slice 1:** invite, first sign-in with 2FA, sign-in, lockout, idle sign-out, and the audit log.
- **Slice 2 (admin foundation):**
  - **People:** add users with an emailed invite, set role, teams or committees, scope and end date, resend an invite, unlock, mark inactive.
  - **Masters:** client import (CSV/XLSX, check then confirm), categories with the template builder and list-screen setup, committees with NDAs, teams, and option lists.
  - **Settings:** the office-IP and working-hours rules, emergency access, lockout and session times, Vault password rotation, asset rotation defaults, ISO alert days, reminder rules, recovery key holders, and GitHub mode.
  - **My account:** change your Vault password.
- **CR-1 (roles and permissions):** roles are set on the **Roles & permissions** screen (tick boxes per role, add or switch off roles). The built-in **Super admin** has every permission and can't be changed; only a Super admin gives that role or changes a Super admin's account. Settings has **Super admin alerts**: the addresses that hear about every Super admin reveal, role change and access-rule change. The menu shows a page only when the role has a permission for it.

- **Slice 3 (assets):**
  - **Assets menu:** All assets, plus one page per category with counts. Each category's list uses its list-screen setup (columns, filters, sort, grouping, tiles), with search and an archived toggle.
  - **Add and edit an asset** from its category's form, owned by a client or by Logimax. Passwords and other secrets are encrypted in the browser with a new key per login. That key is sealed to every active Super admin and every member of the asset's committee (D11). The server refuses a save that leaves anyone out.
  - **Reveal:** for Super admins and the category's custodians. It needs a fresh 2FA code and a reason, and hides itself after the time set in Settings. A Super admin reveal emails the Super admin alert addresses. A reveal of a privileged login tells the ISO manager.
  - **Archive** with a reason. When someone's role changes, they leave a committee or they are marked inactive, their sealed copies end.
  - A banner tells a Super admin when some logins have no copy for a Super admin yet (for example a new Super admin). The banner seals those copies in their browser.
  - **Approval steps (1 or 2)** per category in the template builder (D12). The approval flow itself comes with the access slice.

The office-IP rule starts **off**, so a new Vault can't lock everyone out. Add the office IP in Settings, then switch the rule on.

Useful commands, run in `backend/`:
- `manage.bat invite --username <name>` prints a new first sign-in link.
- `manage.bat unlock --username <name>` unlocks an account after failed sign-ins.
- `manage.bat audit_verify` checks that no audit event was changed.
- `manage.bat seed_defaults` loads the starting masters (see above), and adds any missing built-in role.
- `manage.bat end_closed_sessions` ends open sessions at closing time when the working-hours rule is on. It is the scheduled "Working hours" job.
- `manage.bat super_reveal_summary` emails the Super admin alert addresses the last 24 hours of Super admin reveals. Schedule it daily.

Tests:
- Backend: `..\.dev\venv-backend\Scripts\python.exe -m pytest` in `backend/`.
- Frontend: `npm test` in `frontend/`.
- End to end in Chrome, in `frontend/`, each with the invite link of a new admin:
  - `node e2e/slice1-signin.mjs "<invite link>" <username>`
  - `node e2e/slice2-admin.mjs "<invite link>" <username>` (needs `seed_defaults`; leaves made-up test records in the local database)
  - `node e2e/slice3-assets.mjs "<invite link of a new Super admin>"` (needs `seed_defaults`; adds a made-up client and asset, then archives the asset). Afterwards, mark the test Super admin inactive.

## Set up on a new developer's laptop

The steps above use tools that live only on the first laptop (`.dev/`, `manage.bat`, `start-dev.bat`). On any other machine (Windows, macOS or Linux), set up like this:

1. **Install:** Git, Python **3.12**, [uv](https://docs.astral.sh/uv/), Node.js **22 or newer**, and MySQL **8.4**.
2. **Clone** the repository and open it.
3. **Local database, once.** In a MySQL client as root, choose your own password and run:
   ```sql
   CREATE DATABASE IF NOT EXISTS asset_vault_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
   CREATE USER IF NOT EXISTS 'vault_dev'@'localhost' IDENTIFIED BY '<your password>';
   CREATE USER IF NOT EXISTS 'vault_dev'@'127.0.0.1' IDENTIFIED BY '<your password>';
   GRANT ALL PRIVILEGES ON asset_vault_dev.* TO 'vault_dev'@'localhost', 'vault_dev'@'127.0.0.1';
   GRANT ALL PRIVILEGES ON test_asset_vault_dev.* TO 'vault_dev'@'localhost', 'vault_dev'@'127.0.0.1';
   FLUSH PRIVILEGES;
   ```
4. **Settings file, once.** Copy `backend/.env.example` to `backend/.env` (never commit it). Set `DB_PASSWORD`, and make two fresh random values:
   - `DJANGO_SECRET_KEY`: `python -c "import secrets; print(secrets.token_urlsafe(50))"`
   - `VAULT_APP_KEY`: `python -c "import os, base64; print(base64.b64encode(os.urandom(32)).decode())"`
5. **Backend**, in `backend/`:
   ```bash
   uv sync
   uv run python manage.py migrate
   uv run python manage.py seed_defaults
   uv run python manage.py create_admin --username <you> --email <your email> --name "<Your name>"
   uv run python manage.py runserver 127.0.0.1:8000
   ```
   Open the link `create_admin` prints, after the frontend is running.
6. **Frontend**, in `frontend/`: `npm ci`, then `npm run dev`, and open http://localhost:5173.
7. **Checks before every pull request:** in `backend/`, `uv run pytest` and `uv run ruff check .`; in `frontend/`, `npx tsc --noEmit -p .`, `npx vitest run` and `npm run build`.

Email: in development, emails (invites, alerts) are printed in the API window instead of being sent.

## Handover: where the build is (3 Dec 2026)

- **Done:** Slice 1 (sign-in, 2FA, sessions, audit log), Slice 2 (people, masters, settings, Vault password change), and CR-1 (roles and permissions on screen, Super admin). The owner has accepted the requirements as built.
- **Built, waiting for review:** Slice 3 on branch `feature/slice-3-assets`. It covers assets per client, encrypted logins sealed to Super admins and custodians, reveal, archive, approval steps per category, and the Super admin reveal alerts with the daily summary.
- **Next code:** access requests and approvals (including team default access), leavers' exit tasks, reports, and GitHub access.
- **Environments:** see the Design document sections 5 (environments and releases), 6 (AWS free plan), 14 (backups) and 15 (moving to the paid account), and decisions D2 (UAT database in Docker, RDS in production) and D7 (Terraform). The Testing and Deployment documents are still to be written, and they come before UAT is built.
- **Rules:** the Development document sets the way of working: ticket, branch, pull request, review, checks. No real client data or real passwords anywhere except production. A change to the requirements is a numbered change request that the project owner approves first.

## Project documents

The project keeps five documents: Planning, Design, Development, Testing and Deployment. Each one is an HTML page and a Word file, built from a single content file so the two never differ.

- Edit `docs/tools/content/<name>.mjs`, never the generated `.html` or `.docx`.
- Rebuild: `cd docs/tools`, `npm install` (first time only), then `node build.mjs`. It needs Google Chrome to draw the diagrams for Word; set `CHROME_PATH` if Chrome is installed somewhere else.
- **Change control:** a change is proposed first and the project owner confirms it. Then the content file gets the change, a new version number and a change-log row. Small corrections go 1.0 → 1.1; scope, architecture or security changes go to 2.0. Git keeps every version.

No real data is in this repository. The sample clients, people and passwords are made up. Never import the old spreadsheet.

## See the UI locally

**Option 1:** double-click `prototype/index.html`. It opens in your browser.

**Option 2:** run a local web server. This is closer to how the real app will run.

```bash
cd "D:/Antigravity/Logimax System/asset-vault"
python -m http.server 5500 --directory prototype
```

Then open http://localhost:5500. Press Ctrl+C to stop the server.

Each option needs internet only for the fonts. Everything else is in the one file. If you want a fresh start, use "Reset demo" in the yellow bar. The data resets on every page reload.

## Plan of work

1. **Local folder + git** (done)
2. **Review the UI locally.** Note the corrections, and get management approval on the prototype.
3. **Corrections** in the prototype until the screens are final.
4. **Choose the stack** for the real app, and set up `backend/` and `frontend/` folders.
5. **Build the real app** screen by screen, against the plan.
6. **Security review**: encryption, 2FA, permissions checked on the server, audit log, the OWASP Top 10, and a dependency scan.
7. **Testing**: unit tests, a permission test for every role, and the end-to-end flows (request → approve → reveal, leaver, GitHub check).
8. **Deploy** to the separate AWS account (Mumbai) at the `vault.` subdomain, behind the VPN.

## Rules for this repository

- Never commit a password, key, token, `.env` file or real client data. `.gitignore` blocks the common ones; check `git status` before every commit anyway.
- Work on a branch, merge to `main` only after review. `main` is what gets deployed.
- One change per commit, with a message that says why.
