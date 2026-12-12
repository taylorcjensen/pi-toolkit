#!/usr/bin/env python3
"""Inspect an ETC Eos-family CSV export without modifying it."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path
from typing import BinaryIO, TextIO


class StructureError(ValueError):
    """Raised when block markers or records do not form an Eos-style CSV."""


def hash_and_measure(stream: BinaryIO) -> tuple[str, dict[str, int]]:
    digest = hashlib.sha256()
    counts = {"bytes": 0, "lf": 0, "crlf": 0, "cr": 0}
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        digest.update(chunk)
        counts["bytes"] += len(chunk)
        counts["lf"] += chunk.count(b"\n")
        counts["crlf"] += chunk.count(b"\r\n")
        counts["cr"] += chunk.count(b"\r")
    return digest.hexdigest(), counts


def detect_encoding(path: Path) -> str:
    with path.open("rb") as stream:
        prefix = stream.read(4)
    if prefix.startswith(b"\xff\xfe") or prefix.startswith(b"\xfe\xff"):
        return "utf-16"
    if prefix.startswith(b"\xef\xbb\xbf"):
        return "utf-8-sig"
    try:
        with path.open("r", encoding="utf-8") as stream:
            for _ in iter(lambda: stream.read(1024 * 1024), ""):
                pass
        return "utf-8"
    except UnicodeDecodeError:
        return "latin-1"


def open_csv(path: Path, encoding: str) -> TextIO:
    return path.open("r", encoding=encoding, newline="")


def new_section(name: str, record_number: int) -> dict[str, object]:
    return {
        "name": name,
        "start_record": record_number,
        "header": None,
        "data_records": 0,
        "row_widths": Counter(),
        "mismatched_rows": [],
    }


def inspect_file(path: Path, encoding: str | None = None) -> dict[str, object]:
    chosen_encoding = encoding or detect_encoding(path)
    with path.open("rb") as stream:
        initial_hash, byte_counts = hash_and_measure(stream)

    sections: list[dict[str, object]] = []
    current: dict[str, object] | None = None
    total_records = 0

    with open_csv(path, chosen_encoding) as stream:
        reader = csv.reader(stream, strict=True)
        for record_number, row in enumerate(reader, 1):
            total_records = record_number
            marker = row[0] if len(row) == 1 else ""
            if marker.startswith("START_"):
                if current is not None:
                    raise StructureError(f"nested block at CSV record {record_number}")
                current = new_section(marker.removeprefix("START_"), record_number)
                sections.append(current)
                continue
            if marker.startswith("END_"):
                name = marker.removeprefix("END_")
                if current is None or current["name"] != name:
                    raise StructureError(f"unexpected {marker} at CSV record {record_number}")
                current["end_record"] = record_number
                current = None
                continue
            if current is None:
                raise StructureError(f"record outside a block at CSV record {record_number}")
            if current["header"] is None:
                if not row:
                    raise StructureError(f"empty header at CSV record {record_number}")
                current["header"] = row
                continue

            current["data_records"] += 1
            current["row_widths"][len(row)] += 1
            header_width = len(current["header"])
            if len(row) != header_width and len(current["mismatched_rows"]) < 10:
                current["mismatched_rows"].append(
                    {"record": record_number, "width": len(row), "expected": header_width}
                )

    if current is not None:
        raise StructureError(f"unterminated START_{current['name']} block")

    for section in sections:
        section["row_widths"] = dict(sorted(section["row_widths"].items()))

    with path.open("rb") as stream:
        final_hash, _ = hash_and_measure(stream)

    return {
        "path": str(path),
        "encoding": chosen_encoding,
        "sha256_before": initial_hash,
        "sha256_after": final_hash,
        "source_unchanged": initial_hash == final_hash,
        **byte_counts,
        "csv_records": total_records,
        "sections": sections,
    }


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv_path", type=Path)
    parser.add_argument("--encoding", help="Override UTF BOM/UTF-8/Latin-1 detection")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    try:
        report = inspect_file(args.csv_path, args.encoding)
    except (OSError, UnicodeError, csv.Error, StructureError) as error:
        raise SystemExit(f"inspection failed: {error}") from error
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
