"""Loads the starting masters from the approved prototype: teams, option lists, reminder rules and the six
categories with their forms and list screens. Safe to run again: anything that already exists is left alone.

No clients, people or passwords are created. Clients come in by import; people are added in People.
"""

from django.core.management.base import BaseCommand
from django.db import transaction

from audit.log import record
from masters.models import (
    Category,
    OptionList,
    OptionValue,
    Team,
    TemplateDefaultLogin,
    TemplateField,
    TemplateSection,
)
from policy.roles import seed_roles
from vaultsettings.models import ReminderRule

TEAMS = [("Support team", "First-line support for client portals"),
         ("Implementation team", "Go-lives and configuration"),
         ("Development team", "Product developers")]

OPTIONS = {
    "environment": ("Environment", ["Production", "Staging", "Development", "UAT"]),
    "login_role": ("Portal login role", ["Super Admin", "Support", "Implementation", "Development"]),
    "server_login": ("Server login type", ["SSH", "Database", "cPanel", "Hosting panel"]),
    "provider": ("Provider", ["AWS", "GoDaddy", "Hostinger", "Razorpay", "Easebuzz", "Jio DLT", "Airtel DLT",
                              "OneSignal"]),
    "registrar": ("Domain registrar", ["GoDaddy", "Namecheap", "BigRock"]),
}

RULES = [
    dict(name="Default", days=[30, 15, 7, 1], to_owner=True, to_custodians=True, via_vault=True, via_email=True,
         via_pm=True, is_default=True),
    dict(name="Domains and SSL", days=[60, 30, 15, 7, 1], to_owner=True, to_custodians=True, to_iso=True,
         via_vault=True, via_email=True),
]


def F(key, label, type="text", **kw):  # noqa: N802 - reads like the prototype's field list
    return {"key": key, "label": label, "type": type, **kw}


LOGINS = [F("role", "Login", required=True), F("user", "Username"), F("pw", "Password", "secret")]

CATEGORIES = [
    {
        "key": "portal", "name": "Client admin portal", "owner_type": "client", "access_type": "Shared password",
        "product_api": True,
        "exit": ["Change the password through the product API", "End open sessions"],
        "defaults": [("Super Admin", True, None), ("Support", False, "Support team"),
                     ("Implementation", False, "Implementation team"), ("Development", False, "Development team")],
        "sections": [
            ("details", "Portal details", False, False, [
                F("url", "Admin URL", "url", required=True, show_in_list=True, searchable=True),
                F("ver", "Product version"), F("amc", "AMC renewal", "date", track_expiry=True)]),
            ("logins", "Logins", True, True, [
                F("role", "Login", "dropdown", opts="login_role", required=True),
                F("user", "Username", required=True), F("pw", "Password", "secret", required=True)]),
        ],
        "screen": {"menu": True, "label": "Client portals", "order": 1,
                   "desc": "Admin portal of our product at each client, with the logins for each team.",
                   "cols": ["client", "f:details|url", "f:details|ver", "f:details|amc", "logins", "committee"],
                   "filters": ["client", "expiry"], "group": "none", "sort": "client", "tiles": True},
    },
    {
        "key": "server", "name": "Server", "owner_type": "both", "access_type": "Shared password",
        "exit": ["Change the password or remove the SSH key", "End open sessions", "Remove any keys the person added"],
        "sections": [
            ("details", "Server details", False, False, [
                F("prov", "Provider", "dropdown", opts="provider", required=True, show_in_list=True),
                F("host", "IP / Host", searchable=True), F("region", "Region"),
                F("renew", "Plan renewal", "date", track_expiry=True)]),
            ("urls", "URLs", True, False, [F("env", "Environment", "dropdown", opts="environment"),
                                           F("url", "URL", "url")]),
            ("logins", "Logins", True, True, [
                F("role", "Login type", "dropdown", opts="server_login", required=True),
                F("env", "Environment", "dropdown", opts="environment"), F("user", "Username"),
                F("pw", "Password / key", "secret")]),
        ],
        "screen": {"menu": True, "label": "Servers", "order": 2, "desc": "Servers we run for clients and for Logimax.",
                   "cols": ["owner", "name", "f:details|prov", "f:details|host", "f:details|renew", "logins"],
                   "filters": ["owner", "f:details|prov", "expiry"], "group": "owner", "sort": "name", "tiles": True},
    },
    {
        "key": "dlt", "name": "DLT", "owner_type": "client", "access_type": "Shared password",
        "exit": ["Change the DLT portal password", "Check no new users were added"],
        "sections": [
            ("details", "Entity details", False, False, [
                F("entity", "Entity name", required=True, show_in_list=True, searchable=True),
                F("eid", "Entity ID", required=True, searchable=True), F("url", "Portal URL", "url"),
                F("hdr", "Header / Sender IDs"), F("exp", "Registration expiry", "date", track_expiry=True)]),
            ("logins", "Logins", True, True, LOGINS),
        ],
        "screen": {"menu": True, "label": "DLT registrations", "order": 3,
                   "desc": "SMS DLT entity registrations held for clients.",
                   "cols": ["client", "f:details|entity", "f:details|eid", "f:details|hdr", "f:details|exp", "logins"],
                   "filters": ["client", "expiry"], "group": "none", "sort": "expiry", "tiles": True},
    },
    {
        "key": "domain", "name": "Domain", "owner_type": "logimax", "access_type": "Shared password",
        "exit": ["Change the registrar password", "Sign out all sessions"], "rule": "Domains and SSL",
        "sections": [
            ("details", "Domain details", False, False, [
                F("dom", "Domain", required=True, show_in_list=True, searchable=True),
                F("reg", "Registrar", "dropdown", opts="registrar"), F("auto", "Auto-renew", "yesno"),
                F("exp", "Expiry", "date", track_expiry=True)]),
            ("logins", "Logins", True, True, LOGINS),
        ],
        "screen": {"menu": True, "label": "Domains", "order": 4, "desc": "Domains and their registrar accounts.",
                   "cols": ["f:details|dom", "f:details|reg", "f:details|auto", "f:details|exp", "logins"],
                   "filters": ["f:details|reg", "f:details|auto", "expiry"], "group": "none", "sort": "expiry",
                   "tiles": True},
    },
    {
        "key": "pg", "name": "Payment gateway", "owner_type": "client", "access_type": "API key",
        "exit": ["Create a new key", "Update the apps that use it", "Delete the old key"],
        "sections": [
            ("details", "Account", False, False, [
                F("prov", "Provider", "dropdown", opts="provider", show_in_list=True),
                F("mid", "Merchant ID", searchable=True)]),
            ("logins", "Keys", True, True, [F("role", "Key", required=True), F("user", "Key ID"),
                                            F("pw", "Key secret", "secret")]),
        ],
        "screen": {"menu": True, "label": "Payment gateways", "order": 5,
                   "desc": "Payment gateway accounts and API keys.",
                   "cols": ["client", "f:details|prov", "f:details|mid", "logins", "committee"],
                   "filters": ["client", "f:details|prov"], "group": "none", "sort": "client", "tiles": False},
    },
    {
        "key": "ghorg", "name": "GitHub organisation", "owner_type": "logimax", "access_type": "Shared owner account",
        "exit": ["Change the password", "Sign out all sessions", "Remove SSH keys, tokens and apps the person added",
                 "Generate new recovery codes"],
        "sections": [
            ("details", "Organisation", False, False, [
                F("org", "Organisation name", show_in_list=True), F("plan", "Plan renewal", "date",
                                                                    track_expiry=True)]),
            ("logins", "Logins", True, True, LOGINS + [F("codes", "Recovery codes", "secretnote")]),
        ],
        "screen": {"menu": True, "label": "GitHub organisation", "order": 6,
                   "desc": "The company GitHub owner account. Project access is under GitHub access.",
                   "cols": ["f:details|org", "f:details|plan", "logins", "committee"], "filters": [],
                   "group": "none", "sort": "name", "tiles": False},
    },
]


class Command(BaseCommand):
    help = "Load the starting teams, option lists, reminder rules and categories (safe to run again)."

    @transaction.atomic
    def handle(self, *args, **options):
        made = []
        if seed_roles():
            made.append("built-in roles")
        teams = {}
        for name, desc in TEAMS:
            teams[name], c = Team.objects.get_or_create(name=name, defaults={"description": desc})
            made += [f"team {name}"] if c else []
        lists = {}
        for key, (name, values) in OPTIONS.items():
            ol, c = OptionList.objects.get_or_create(key=key, defaults={"name": name})
            lists[key] = ol
            if c:
                made.append(f"option list {name}")
                for i, v in enumerate(values, start=1):
                    OptionValue.objects.create(option_list=ol, value=v, sort=i)
        rules = {}
        for r in RULES:
            rules[r["name"]], c = ReminderRule.objects.get_or_create(name=r["name"], defaults=r)
            made += [f"reminder rule {r['name']}"] if c else []
        for spec in CATEGORIES:
            if Category.objects.filter(key=spec["key"]).exists():
                continue
            cat = Category.objects.create(
                key=spec["key"], name=spec["name"], owner_type=spec["owner_type"], access_type=spec["access_type"],
                product_api=spec.get("product_api", False), exit_steps=spec["exit"], screen=spec["screen"],
                reminder_rule=rules.get(spec.get("rule", "")),
            )
            for si, (skey, title, repeat, logins, fields) in enumerate(spec["sections"], start=1):
                s = TemplateSection.objects.create(category=cat, key=skey, title=title, sort=si, repeatable=repeat,
                                                   holds_logins=logins)
                for fi, f in enumerate(fields, start=1):
                    TemplateField.objects.create(
                        section=s, key=f["key"], label=f["label"], type=f["type"], sort=fi,
                        option_list=lists[f["opts"]] if f.get("opts") else None,
                        required=f.get("required", False), track_expiry=f.get("track_expiry", False),
                        show_in_list=f.get("show_in_list", False), searchable=f.get("searchable", False),
                    )
            for i, (label, priv, team) in enumerate(spec.get("defaults", []), start=1):
                TemplateDefaultLogin.objects.create(category=cat, label=label, privileged=priv,
                                                    team=teams.get(team) if team else None, sort=i)
            made.append(f"category {spec['name']}")
        if made:
            record("Starting masters loaded", actor_name="system (seed_defaults)", target="masters",
                   detail=", ".join(made)[:500])
        self.stdout.write(self.style.SUCCESS("Loaded: " + (", ".join(made) if made else "nothing new")))
