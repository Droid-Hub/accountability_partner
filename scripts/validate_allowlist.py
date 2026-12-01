#!/usr/bin/env python3
"""Validate access/allowlist.yaml.

Checks that:
  * the file is syntactically valid YAML,
  * the top-level document is a list,
  * every entry is a mapping with non-empty ``github_username`` and ``email``,
  * github_username and email values are unique across the file.

Exits non-zero (and prints every problem) when validation fails, so it can
gate a pull request in CI.

Run with ``python -I`` so the interpreter ignores the current directory and
per-user site-packages (defense against a planted module shadowing stdlib).
"""

from __future__ import annotations

import os
import sys

import yaml

# Resolve paths relative to the repository root (this file lives in scripts/).
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALLOWLIST_PATH = os.path.join(REPO_ROOT, "access", "allowlist.yaml")

REQUIRED_FIELDS = ("github_username", "email")
VALID_ROLES = {"user", "admin"}


def main() -> int:
    try:
        with open(ALLOWLIST_PATH, "r", encoding="utf-8") as fh:
            data = yaml.safe_load(fh)
    except FileNotFoundError:
        print(f"ERROR: {ALLOWLIST_PATH} not found.")
        return 1
    except yaml.YAMLError as exc:
        print(f"ERROR: {ALLOWLIST_PATH} is not valid YAML:\n{exc}")
        return 1

    errors: list[str] = []

    # An empty file (no entries yet) is valid.
    if data is None:
        data = []

    if not isinstance(data, list):
        print("ERROR: top-level YAML must be a list of entries.")
        return 1

    seen_usernames: dict[str, int] = {}
    seen_emails: dict[str, int] = {}

    for index, entry in enumerate(data):
        where = f"entry #{index + 1}"
        if not isinstance(entry, dict):
            errors.append(f"{where}: must be a mapping, got {type(entry).__name__}.")
            continue

        for field in REQUIRED_FIELDS:
            value = entry.get(field)
            if not isinstance(value, str) or not value.strip():
                errors.append(f"{where}: missing or empty required field '{field}'.")

        role = entry.get("role", "user")
        if role not in VALID_ROLES:
            errors.append(
                f"{where}: role '{role}' is invalid (expected one of {sorted(VALID_ROLES)})."
            )

        username = entry.get("github_username")
        if isinstance(username, str) and username.strip():
            key = username.strip().lower()
            if key in seen_usernames:
                errors.append(
                    f"{where}: duplicate github_username '{username}' "
                    f"(also entry #{seen_usernames[key] + 1})."
                )
            else:
                seen_usernames[key] = index

        email = entry.get("email")
        if isinstance(email, str) and email.strip():
            key = email.strip().lower()
            if key in seen_emails:
                errors.append(
                    f"{where}: duplicate email '{email}' "
                    f"(also entry #{seen_emails[key] + 1})."
                )
            else:
                seen_emails[key] = index

    if errors:
        print("Allowlist validation FAILED:")
        for err in errors:
            print(f"  - {err}")
        return 1

    print(f"Allowlist OK: {len(data)} entr{'y' if len(data) == 1 else 'ies'} validated.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
