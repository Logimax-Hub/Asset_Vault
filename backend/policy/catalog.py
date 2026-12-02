"""Every permission in the Vault, and the starting ticks for each built-in role (CR-1, section 3).

The list of permissions lives here, in code, because each one is a real screen or API action.
Which role has which permission is data (the `role` table), changed on the Roles & permissions screen.
"""

SUPER = "super"

# (key, group, label, what it allows). Order is the order on screen.
PERMISSIONS: list[tuple[str, str, str, str]] = [
    ("assets.view", "Assets and passwords", "View assets",
     "Open asset and category pages, inside the person's scope."),
    ("assets.edit", "Assets and passwords", "Add and edit assets",
     "Add an asset for a client or for Logimax, fill its form, edit its details."),
    ("assets.archive", "Assets and passwords", "Archive assets",
     "Retire an asset that is no longer used. It stays in the audit log."),
    ("secrets.reveal_own", "Assets and passwords", "Reveal own logins",
     "Reveal a password given to this person, with a fresh 2FA code and a reason."),
    ("secrets.reveal_scope", "Assets and passwords", "Reveal any login in scope",
     "Reveal every password in the person's scope without it being given to them."),
    ("secrets.change", "Assets and passwords", "Change a password",
     "Record a new password after changing it at the provider."),
    ("access.request", "Access and approvals", "Request access",
     "Ask for a login, or ask to extend one that is ending."),
    ("access.give", "Access and approvals", "Give or remove access",
     "Give a login to a person, or take it away, through the category's approval steps."),
    ("approve.first", "Access and approvals", "Approve (first step)",
     "Approve or refuse a request in the first approval step."),
    ("approve.final", "Access and approvals", "Approve (final step)",
     "Give the final approval when the category uses two steps."),
    ("access.review", "Access and approvals", "Quarterly access review",
     "Keep or remove each person's logins every quarter."),
    ("github.request", "GitHub access", "Request GitHub access",
     "Developers ask for access to a GitHub project team."),
    ("github.approve", "GitHub access", "Approve GitHub access",
     "Approve or refuse a GitHub access request."),
    ("github.check", "GitHub access", "GitHub daily check",
     "See the approved register against the real GitHub teams."),
    ("github.settings", "GitHub access", "GitHub settings",
     "Organisation name, sync mode, teams to watch."),
    ("people.view", "People and leavers", "View people",
     "See the People & leavers list and each person's page."),
    ("people.manage", "People and leavers", "Add and edit people",
     "Add a user, change their role, teams, committees and scope, resend the invite, unlock."),
    ("people.deactivate", "People and leavers", "Mark a leaver inactive",
     "End a person's Vault access at once and start their exit tasks."),
    ("exit.run", "People and leavers", "Run exit tasks",
     "Change the leaver's passwords and close their exit checklist."),
    ("masters.clients", "Masters", "Clients", "Client list, import from CSV or Excel, export."),
    ("masters.categories", "Masters", "Categories and templates",
     "Categories, their forms, default logins and screen setup."),
    ("masters.committees", "Masters", "Committees", "Committees, their members and NDA records."),
    ("masters.teams", "Masters", "Teams and option lists", "Teams and drop-down values."),
    ("settings.rules", "Settings", "Access rules",
     "Office-IP rule and its address list, working-hours rule."),
    ("emergency.grant", "Settings", "Emergency access",
     "Give a person time-limited access outside the office-IP or working-hours rule."),
    ("settings.numbers", "Settings", "Password and alert settings",
     "Password length and rotation days, reveal timer, alert days, reminder rules."),
    ("settings.recovery", "Settings", "Recovery key holders",
     "Choose the 3 people who hold the recovery key shares."),
    ("reports.compliance", "Reports and audit", "Compliance tiles",
     "KPI tiles and compliance checks on the dashboard."),
    ("reports.iso", "Reports and audit", "ISO reports",
     "Register, grants and removals, exit tasks, manual removals, access review, reveal log."),
    ("reports.board", "Reports and audit", "Board report",
     "Download the management overview: counts, risks, renewals, escalations."),
    ("audit.view", "Reports and audit", "Audit log", "Read the full audit log."),
    ("audit.export", "Reports and audit", "Export audit evidence", "Download audit and report data for an auditor."),
]

# Only a Super admin has these. They are never tick boxes (CR-1, section 4).
SUPER_ONLY: dict[str, str] = {
    "roles.manage": "Roles & permissions, giving the Super admin role, and the Super admin alert addresses",
}

TICKABLE: frozenset[str] = frozenset(p[0] for p in PERMISSIONS)
ALL_ACTIONS: frozenset[str] = TICKABLE | frozenset(SUPER_ONLY)
LABELS: dict[str, str] = {p[0]: p[2] for p in PERMISSIONS}

# What the people form shows for a role, worked out from its permissions (not from its name).
CUSTODIAN_PERMS = frozenset({"secrets.reveal_scope", "assets.edit", "access.give", "approve.first",
                             "access.review", "exit.run"})
TEAM_PERMS = frozenset({"access.request"})
GITHUB_PERMS = frozenset({"github.request", "github.approve"})

# Built-in roles: (key, name, description). Super admin first. Starting ticks as approved in CR-1 v1.0.
BUILTIN_ROLES: list[tuple[str, str, str]] = [
    (SUPER, "Super admin", "The overall controller. Every permission and every password, always with 2FA, "
                           "a reason and the audit log. Can't be edited or deleted."),
    ("admin", "Vault admin", "Sets up the Vault: people, masters and settings. No passwords."),
    ("iso", "ISO manager", "Final approvals, reports and the audit log. Never reveals a password."),
    ("custodian", "Committee member", "Custodian of a group of clients or categories. Adds assets, gives "
                                      "access and reveals every login in scope."),
    ("mgmt", "Management", "Read-only overview and the board report. Never reveals a password."),
    ("member", "User", "Sees only the logins given to them."),
]

DEFAULTS: dict[str, frozenset[str]] = {
    SUPER: TICKABLE,
    "admin": frozenset({
        "assets.view", "github.settings", "people.view", "people.manage", "people.deactivate",
        "masters.clients", "masters.categories", "masters.committees", "masters.teams",
        "settings.rules", "emergency.grant", "settings.numbers",
    }),
    "iso": frozenset({
        "assets.view", "approve.final", "github.check", "people.view",
        "reports.compliance", "reports.iso", "reports.board", "audit.view", "audit.export",
    }),
    "custodian": frozenset({
        "assets.view", "assets.edit", "assets.archive", "secrets.reveal_own", "secrets.reveal_scope",
        "secrets.change", "access.give", "approve.first", "access.review", "github.approve",
        "people.view", "exit.run",
    }),
    "mgmt": frozenset({"assets.view", "github.check", "reports.compliance", "reports.iso", "reports.board"}),
    "member": frozenset({"assets.view", "secrets.reveal_own", "access.request", "github.request"}),
}

# Permission groups that make a menu page appear.
MASTERS_PERMS = frozenset({"masters.clients", "masters.categories", "masters.committees", "masters.teams"})
SETTINGS_PERMS = frozenset({"settings.rules", "emergency.grant", "settings.numbers", "settings.recovery",
                            "github.settings", "roles.manage"})


def groups() -> list[dict]:
    out: list[dict] = []
    for key, group, label, help_text in PERMISSIONS:
        if not out or out[-1]["group"] != group:
            out.append({"group": group, "items": []})
        out[-1]["items"].append({"key": key, "label": label, "help": help_text})
    return out
