"""Client import, in place of the PM sync for now (Design section 13).

1. The admin uploads a CSV or .xlsx file (up to 2 MB and 5,000 rows): client_code, client_name, status.
2. Every row is checked and shown as New, Update, No change or Skipped, with the reason. Nothing is saved.
3. The admin confirms. All rows are saved in one transaction, with the import history and the audit log.

Clients are matched on the PM client code, ignoring capitals, so importing the same file twice changes
nothing. Import never deletes. Cells that start with =, +, - or @ are kept as text and escaped on export.
"""

import csv
import io
import re
from datetime import date, datetime

from django.db import IntegrityError, transaction
from django.utils import timezone

from audit.log import record
from common.errors import VaultError

from .models import Client, ClientImport, ClientImportRow

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 5000
MAX_COLS = 30
CODE_HEADERS = {"clientcode", "code", "pmclientcode", "clientid"}
NAME_HEADERS = {"clientname", "name", "client"}
TEMPLATE_CSV = "client_code,client_name,status\r\nLMX-C010,Example Jewellers,Active\r\n"
_FORMULA = ("=", "+", "-", "@", "\t", "\r")


def _cell(v) -> str:
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    if isinstance(v, (datetime, date)):
        return v.isoformat()[:10]
    return str(v)


def read_table(file_name: str, data: bytes) -> list[list[str]]:
    """Returns the rows of the first sheet as text. Raises VaultError for files the Vault won't read."""
    if len(data) > MAX_BYTES:
        raise VaultError("The file is over 2 MB.")
    if not data:
        raise VaultError("The file is empty.")
    ext = file_name.lower().rsplit(".", 1)[-1] if "." in file_name else ""
    if ext in ("csv", "txt"):
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("cp1252", errors="replace")
        rows = []
        for i, row in enumerate(csv.reader(io.StringIO(text, newline=""))):
            if i > MAX_ROWS + 1:
                raise VaultError("Up to 5,000 rows per file.")
            rows.append([c for c in row[:MAX_COLS]])
        return rows
    if ext == "xlsx":
        return _read_xlsx(data)
    raise VaultError("Use a .csv or .xlsx file. Older .xls files: save them as .xlsx or CSV first.")


def _read_xlsx(data: bytes) -> list[list[str]]:
    from openpyxl import load_workbook

    try:
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception:  # noqa: BLE001 - any parse failure means the same thing to the person
        raise VaultError("The Excel file could not be read. Save it again as .xlsx or CSV.") from None
    try:
        ws = wb.worksheets[0]
        rows = []
        for i, row in enumerate(ws.iter_rows(max_col=MAX_COLS, values_only=True)):
            if i > MAX_ROWS + 1:
                raise VaultError("Up to 5,000 rows per file.")
            rows.append([_cell(v) for v in row])
        return rows
    finally:
        wb.close()


def _norm_header(h: str) -> str:
    return re.sub(r"[^a-z]", "", h.strip().lower())


def classify(rows: list[list[str]]) -> list[dict]:
    """Checks each row against the clients in the database now. Saves nothing."""
    rows = [r for r in rows if any(c.strip() for c in r)]
    if not rows:
        raise VaultError("The file is empty.")
    header = [_norm_header(h) for h in rows[0]]
    ci = next((i for i, h in enumerate(header) if h in CODE_HEADERS), -1)
    ni = next((i for i, h in enumerate(header) if h in NAME_HEADERS), -1)
    si = header.index("status") if "status" in header else -1
    if ci < 0 or ni < 0:
        raise VaultError("The first row must hold the column names: client_code, client_name, status.")
    body = rows[1:]
    if not body:
        raise VaultError("There are no rows under the column names.")
    if len(body) > MAX_ROWS:
        raise VaultError("Up to 5,000 rows per file.")

    by_code = {c.code_key: c for c in Client.objects.all()}
    by_name = {c.name_key: c for c in by_code.values()}
    seen_code: dict[str, int] = {}
    new_name: dict[str, int] = {}
    out = []
    for i, r in enumerate(body):
        line = i + 2

        def get(idx, r=r):
            return r[idx].strip() if 0 <= idx < len(r) else ""

        code = get(ci)
        name = re.sub(r"\s+", " ", get(ni))
        status_raw = get(si) if si >= 0 else ""
        status = status_raw.lower() or "active"
        x = {"line": line, "code": code[:200], "name": name[:300], "status": status_raw[:40] or "Active",
             "action": "skip", "reason": "", "changes": [], "client": None}
        k, nk = code.lower(), name.lower()
        if not code:
            x["reason"] = "No client code"
        elif not name:
            x["reason"] = "No client name"
        elif len(code) > 30 or len(name) > 120:
            x["reason"] = "Code (30) or name (120 characters) too long"
        elif status not in ("active", "inactive"):
            x["reason"] = "Status must be Active or Inactive"
        elif k in seen_code:
            x["reason"] = f"Code repeated in this file (line {seen_code[k]})"
        else:
            seen_code[k] = line
            existing, other = by_code.get(k), by_name.get(nk)
            if other is not None and other is not existing:
                x["reason"] = f"Name already used by {other.code}"
            elif existing is None and nk in new_name:
                x["reason"] = f"Name repeated in this file (line {new_name[nk]})"
            elif existing is None:
                x["action"] = "new"
                new_name[nk] = line
            else:
                ch = []
                if existing.code != code:
                    ch.append(f"Code: {existing.code} → {code}")
                if existing.name != name:
                    ch.append(f"Name: {existing.name} → {name}")
                if existing.status != status:
                    ch.append(f"Status: {existing.status.title()} → {status.title()}")
                x["action"] = "update" if ch else "same"
                x["changes"] = ch
                x["client"] = existing
        x["status_clean"] = status
        out.append(x)
    return out


def counts(rows) -> dict:
    c = {"new": 0, "update": 0, "same": 0, "skip": 0}
    for r in rows:
        c[r["action"] if isinstance(r, dict) else r.action] += 1
    return c


@transaction.atomic
def preview(file_name: str, data: bytes, *, by, request=None) -> ClientImport:
    rows = classify(read_table(file_name, data))
    batch = ClientImport.objects.create(file_name=file_name[:200], uploaded_by=by)
    ClientImportRow.objects.bulk_create(
        [
            ClientImportRow(
                batch=batch, line=r["line"], code=r["code"], name=r["name"], status=r["status"],
                action=r["action"], reason=r["reason"], changes=r["changes"], client=r["client"],
            )
            for r in rows
        ]
    )
    c = counts(rows)
    batch.added, batch.updated, batch.unchanged, batch.skipped = c["new"], c["update"], c["same"], c["skip"]
    batch.save(update_fields=["added", "updated", "unchanged", "skipped"])
    return batch


def confirm(batch_id: int, *, by, request=None) -> ClientImport:
    batch = ClientImport.objects.filter(pk=batch_id, status="preview").first()
    if batch is None:
        raise VaultError("This import was already finished or cancelled. Upload the file again.", 409)
    if batch.uploaded_by_id != by.pk:
        raise VaultError("Only the person who uploaded the file can confirm it.", 403)
    stored = list(batch.rows.all())
    # Check again against the clients as they are now, in case something changed since the preview.
    raw = [["client_code", "client_name", "status"]] + [[r.code, r.name, r.status] for r in stored]
    now = timezone.now()
    try:
        with transaction.atomic():
            fresh = classify(raw)
            for row, x in zip(stored, fresh, strict=True):
                client = x["client"]
                if x["action"] == "new":
                    client = Client.objects.create(
                        code=x["code"], code_key=x["code"].lower(), name=x["name"], name_key=x["name"].lower(),
                        status=x["status_clean"], source="Import", updated_by=by, created_at=now, updated_at=now,
                    )
                elif x["action"] == "update":
                    client.code, client.code_key = x["code"], x["code"].lower()
                    client.name, client.name_key = x["name"], x["name"].lower()
                    client.status, client.source, client.updated_by, client.updated_at = (
                        x["status_clean"], "Import", by, now)
                    client.save()
                row.action, row.reason, row.changes, row.client = x["action"], x["reason"], x["changes"], client
                row.save(update_fields=["action", "reason", "changes", "client"])
            c = counts(fresh)
            batch.added, batch.updated, batch.unchanged, batch.skipped = c["new"], c["update"], c["same"], c["skip"]
            batch.status, batch.done_at = "done", now
            batch.save()
            record(
                "Clients imported", actor=by, target=batch.file_name,
                detail=f"{c['new']} new, {c['update']} updated, {c['same']} no change, {c['skip']} skipped",
                request=request,
            )
    except IntegrityError:
        raise VaultError("Clients changed while you were importing. Upload the file again to check it.", 409) from None
    return batch


def cancel(batch_id: int, *, by) -> None:
    ClientImport.objects.filter(pk=batch_id, status="preview", uploaded_by=by).update(status="cancelled")


def safe_cell(value: str) -> str:
    """Escapes text a spreadsheet would run as a formula."""
    return "'" + value if value.startswith(_FORMULA) else value


def export_csv() -> str:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\r\n")
    w.writerow(["client_code", "client_name", "status"])
    for c in Client.objects.order_by("code_key"):
        w.writerow([safe_cell(c.code), safe_cell(c.name), c.status.title()])
    return buf.getvalue()
