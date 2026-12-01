#!/usr/bin/env python3
"""Provision the Supabase ``allowlist`` table from access/allowlist.yaml.

This runs in CI (see .github/workflows/provision-access.yml) after a change to
``access/allowlist.yaml`` lands on ``main``. It:

  1. Reads and validates the YAML allowlist.
  2. Upserts every entry into the Supabase ``allowlist`` table
     (insert-or-update, keyed on the ``github_username`` primary key).
  3. Deletes any ``allowlist`` rows whose ``github_username`` is no longer
     present in the YAML — so removing someone from the file revokes access.

Writes use the Supabase REST (PostgREST) endpoint with the service-role key,
which bypasses Row-Level Security. The service-role key is a secret and must
only ever be available inside GitHub Actions — never in the web build.

Implementation uses only the standard library (urllib) so it needs no network
install to run, and fails loudly on any HTTP error. File paths are resolved
relative to the repository root.

Run with ``python -I`` so the interpreter ignores the current directory and
per-user site-packages.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

import yaml

# ---------------------------------------------------------------------------
# Paths & configuration
# ---------------------------------------------------------------------------
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALLOWLIST_PATH = os.path.join(REPO_ROOT, "access", "allowlist.yaml")

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")

TABLE = "allowlist"
REQUIRED_FIELDS = ("github_username", "email")
VALID_ROLES = {"user", "admin"}
TIMEOUT = 30  # seconds


class ProvisionError(RuntimeError):
    """Raised for configuration, validation, or HTTP failures."""


# ---------------------------------------------------------------------------
# HTTP helpers (PostgREST)
# ---------------------------------------------------------------------------
def _endpoint(query: str = "") -> str:
    url = f"{SUPABASE_URL}/rest/v1/{TABLE}"
    return f"{url}?{query}" if query else url


def _base_headers() -> dict[str, str]:
    return {
        "apikey": SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }


def _request(method: str, url: str, headers: dict[str, str], body: bytes | None = None):
    req = urllib.request.Request(url=url, method=method, headers=headers, data=body)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:  # noqa: S310 (trusted URL)
            raw = resp.read().decode("utf-8") or "[]"
            return resp.status, raw
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")
        raise ProvisionError(
            f"HTTP {exc.code} on {method} {url}\n{detail}"
        ) from exc
    except urllib.error.URLError as exc:
        raise ProvisionError(f"Network error on {method} {url}: {exc.reason}") from exc


# ---------------------------------------------------------------------------
# Steps
# ---------------------------------------------------------------------------
def load_allowlist() -> list[dict]:
    with open(ALLOWLIST_PATH, "r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh)

    if data is None:
        data = []
    if not isinstance(data, list):
        raise ProvisionError("access/allowlist.yaml must be a YAML list of entries.")

    entries: list[dict] = []
    for index, entry in enumerate(data):
        where = f"entry #{index + 1}"
        if not isinstance(entry, dict):
            raise ProvisionError(f"{where}: must be a mapping.")
        for field in REQUIRED_FIELDS:
            value = entry.get(field)
            if not isinstance(value, str) or not value.strip():
                raise ProvisionError(f"{where}: missing or empty '{field}'.")
        role = entry.get("role", "user")
        if role not in VALID_ROLES:
            raise ProvisionError(f"{where}: invalid role '{role}'.")
        entries.append(
            {
                "github_username": entry["github_username"].strip(),
                "email": entry["email"].strip(),
                "role": role,
            }
        )
    return entries


def upsert(entries: list[dict]) -> None:
    """Insert-or-update every entry, keyed on the github_username PK."""
    if not entries:
        print("No entries to upsert.")
        return
    headers = _base_headers()
    # merge-duplicates => upsert; representation so we can see what came back.
    headers["Prefer"] = "resolution=merge-duplicates,return=representation"
    body = json.dumps(entries).encode("utf-8")
    status, _ = _request("POST", _endpoint(), headers, body)
    if status not in (200, 201):
        raise ProvisionError(f"Unexpected upsert status {status}.")
    print(f"Upserted {len(entries)} entr{'y' if len(entries) == 1 else 'ies'}.")


def fetch_existing_usernames() -> list[str]:
    headers = _base_headers()
    status, raw = _request("GET", _endpoint("select=github_username"), headers)
    if status != 200:
        raise ProvisionError(f"Unexpected select status {status}.")
    rows = json.loads(raw)
    return [row["github_username"] for row in rows]


def delete_stale(keep: set[str]) -> list[str]:
    """Remove rows whose github_username is no longer in the YAML."""
    existing = fetch_existing_usernames()
    stale = sorted(u for u in existing if u not in keep)
    if not stale:
        print("No stale rows to delete.")
        return []
    headers = _base_headers()
    headers["Prefer"] = "return=minimal"
    # PostgREST `in` filter: github_username=in.("a","b")
    quoted = ",".join('"' + u.replace('"', '\\"') + '"' for u in stale)
    query = "github_username=" + urllib.parse.quote(f"in.({quoted})", safe="=")
    status, _ = _request("DELETE", _endpoint(query), headers)
    if status not in (200, 204):
        raise ProvisionError(f"Unexpected delete status {status}.")
    print(f"Deleted {len(stale)} stale row(s): {', '.join(stale)}")
    return stale


def main() -> int:
    if not SUPABASE_URL or not SERVICE_ROLE_KEY:
        print(
            "ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set "
            "(provide them as GitHub Actions secrets).",
            file=sys.stderr,
        )
        return 2

    try:
        entries = load_allowlist()
        keep = {e["github_username"] for e in entries}

        print("=== Provisioning Supabase allowlist ===")
        print(f"Source : access/allowlist.yaml ({len(entries)} entries)")
        print(f"Target : {SUPABASE_URL}/rest/v1/{TABLE}")

        upsert(entries)
        deleted = delete_stale(keep)

        print("--- Summary ---")
        print(f"  active entries : {len(entries)}")
        print(f"  revoked rows   : {len(deleted)}")
        print("Done.")
        return 0
    except ProvisionError as exc:
        print(f"PROVISIONING FAILED:\n{exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
