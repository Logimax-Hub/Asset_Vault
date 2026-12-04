"""Teams, committees and option lists. Every change is audited."""

from datetime import date

from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify

from audit.log import record
from common.errors import VaultError

from .models import Committee, CommitteeMember, OptionList, OptionValue, Team

MIN_COMMITTEE = 2


def _text(d: dict, key: str, label: str, max_len: int, required: bool = True) -> str:
    v = d.get(key)
    v = v.strip() if isinstance(v, str) else ""
    if required and not v:
        raise VaultError(f"{label} is missing.")
    if len(v) > max_len:
        raise VaultError(f"{label}: up to {max_len} characters.")
    return v


# ---------- teams ----------


def save_team(data: dict, *, pk: int | None, by, request=None) -> Team:
    name = _text(data, "name", "Team name", 80)
    desc = _text(data, "description", "Description", 200, required=False)
    clash = Team.objects.filter(name__iexact=name)
    if pk:
        clash = clash.exclude(pk=pk)
    if clash.exists():
        raise VaultError("Another team already has this name.")
    if pk:
        team = Team.objects.filter(pk=pk).first()
        if team is None:
            raise VaultError("That team no longer exists.", 404)
        before = (team.name, team.active)
        team.name, team.description = name, desc
        if "active" in data:
            team.active = data.get("active") is True
        team.save()
        detail = f"{before[0]} → {name}" if before[0] != name else ""
        if before[1] != team.active:
            detail = (detail + "; " if detail else "") + ("switched on" if team.active else "switched off")
        record("Team changed", actor=by, target=name, detail=detail, request=request)
    else:
        team = Team.objects.create(name=name, description=desc)
        record("Team added", actor=by, target=name, request=request)
    return team


# ---------- committees ----------


def save_committee(data: dict, *, pk: int | None, by, request=None) -> Committee:
    name = _text(data, "name", "Committee name", 80)
    note = _text(data, "scope_note", "What it looks after", 200, required=False)
    clash = Committee.objects.filter(name__iexact=name)
    if pk:
        clash = clash.exclude(pk=pk)
    if clash.exists():
        raise VaultError("Another committee already has this name.")
    if pk:
        c = Committee.objects.filter(pk=pk).first()
        if c is None:
            raise VaultError("That committee no longer exists.", 404)
        c.name, c.scope_note = name, note
        if "active" in data:
            c.active = data.get("active") is True
        c.save()
        record("Committee changed", actor=by, target=name, detail=note, request=request)
    else:
        c = Committee.objects.create(name=name, scope_note=note)
        record("Committee added", actor=by, target=name, detail=note, request=request)
    return c


def add_member(c: Committee, user, *, by, request=None) -> CommitteeMember:
    from policy.roles import is_custodian_role

    if not is_custodian_role(user.role):
        raise VaultError(f"{user.full_name} is not a committee member. Change their role first, in People.")
    if not user.is_active:
        raise VaultError(f"{user.full_name} can't sign in, so can't be added.")
    if user.teams.exists():
        raise VaultError(f"{user.full_name} is in a team. Committee members are not in teams.")
    m, created = CommitteeMember.objects.get_or_create(committee=c, user=user)
    if not created:
        raise VaultError(f"{user.full_name} is already a member.")
    record("Committee member added", actor=by, target=c.name, detail=user.username, request=request)
    return m


def remove_member(c: Committee, user, *, by, request=None, checked: bool = True) -> None:
    with transaction.atomic():
        members = list(CommitteeMember.objects.select_for_update().filter(committee=c))
        m = next((x for x in members if x.user_id == user.pk), None)
        if m is None:
            raise VaultError(f"{user.full_name} is not a member of {c.name}.")
        if checked and len(members) <= MIN_COMMITTEE:
            raise VaultError(f"{c.name} needs at least {MIN_COMMITTEE} members. Add someone else to it first.")
        m.delete()
    record("Committee member removed", actor=by, target=c.name, detail=user.username, request=request)
    from assets.services import sync_user

    sync_user(user, by=by, request=request)  # their sealed copies for this committee's logins end at once


def record_nda(c: Committee, user, signed_on: str, *, by, request=None) -> CommitteeMember:
    m = CommitteeMember.objects.filter(committee=c, user=user).first()
    if m is None:
        raise VaultError(f"{user.full_name} is not a member of {c.name}.")
    try:
        d = date.fromisoformat(str(signed_on or ""))
    except ValueError:
        raise VaultError("Enter the date the NDA was signed.") from None
    if d > timezone.localdate():
        raise VaultError("The NDA date can't be in the future.")
    m.nda_signed_on, m.nda_recorded_by = d, by
    m.save(update_fields=["nda_signed_on", "nda_recorded_by"])
    record("NDA recorded", actor=by, target=user.username, detail=f"{c.name}, signed {d.isoformat()}",
           request=request)
    return m


# ---------- option lists ----------


def add_list(data: dict, *, by, request=None) -> OptionList:
    name = _text(data, "name", "List name", 80)
    key = slugify(name).replace("-", "_")[:40]
    if not key:
        raise VaultError("Use letters or numbers in the list name.")
    if OptionList.objects.filter(key=key).exists() or OptionList.objects.filter(name__iexact=name).exists():
        raise VaultError("A list with this name already exists.")
    ol = OptionList.objects.create(key=key, name=name)
    record("Option list added", actor=by, target=name, request=request)
    return ol


def add_value(ol: OptionList, data: dict, *, by, request=None) -> OptionValue:
    value = _text(data, "value", "Value", 80)
    if ol.values.filter(value__iexact=value).exists():
        raise VaultError("That value is already in the list.")
    last = ol.values.order_by("-sort").first()
    v = OptionValue.objects.create(option_list=ol, value=value, sort=(last.sort + 1) if last else 1)
    record("Option value added", actor=by, target=ol.name, detail=value, request=request)
    return v


def change_value(v: OptionValue, data: dict, *, by, request=None) -> OptionValue:
    """Values can be switched off or moved, not renamed: assets keep the text they were saved with."""
    if "active" in data:
        v.active = data.get("active") is True
        v.save(update_fields=["active"])
        record("Option value switched " + ("on" if v.active else "off"), actor=by, target=v.option_list.name,
               detail=v.value, request=request)
    move = data.get("move")
    if move in (-1, 1):
        values = list(v.option_list.values.all())
        i = next(i for i, x in enumerate(values) if x.pk == v.pk)
        j = i + move
        if 0 <= j < len(values):
            values[i], values[j] = values[j], values[i]
            for n, x in enumerate(values, start=1):
                if x.sort != n:
                    x.sort = n
                    x.save(update_fields=["sort"])
    return v
