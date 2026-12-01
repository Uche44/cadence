"""Shipped copy must not carry the design persona into the product.

The reference screens use a named persona. A name that appears in a placeholder
or a status line makes the app feel like a mock-up, so the shipped source is
scanned for the names the reference introduced. Tests and design artifacts are
excluded: they are allowed to name their fixtures.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SHIPPED_DIRECTORIES = (REPO_ROOT / "backend" / "app", REPO_ROOT / "frontend" / "src")
SCANNED_SUFFIXES = {".py", ".ts", ".tsx", ".html", ".css", ".json"}
SKIPPED_DIRECTORIES = {"__pycache__", "test", "tests", "node_modules", "dist"}

PERSONA_NAMES = (
    re.compile(r"\bSandra\b", re.IGNORECASE),
    re.compile(r"\bJenkins\b", re.IGNORECASE),
    re.compile(r"\bAris\b", re.IGNORECASE),
)


def iter_shipped_files() -> Iterator[Path]:
    for root in SHIPPED_DIRECTORIES:
        for path in root.rglob("*"):
            if not path.is_file():
                continue
            if any(part in SKIPPED_DIRECTORIES for part in path.parts):
                continue
            if path.suffix not in SCANNED_SUFFIXES:
                continue
            if ".test." in path.name:
                continue
            yield path


def test_no_persona_names_appear_in_shipped_strings() -> None:
    offenders: list[str] = []

    for path in iter_shipped_files():
        text = path.read_text(encoding="utf-8")
        if any(pattern.search(text) for pattern in PERSONA_NAMES):
            offenders.append(str(path.relative_to(REPO_ROOT)))

    assert offenders == [], f"design persona name found in shipped source: {offenders}"
