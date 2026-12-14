from __future__ import annotations

import csv
import hashlib
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


REFERENCE = Path(__file__).parents[1] / "references" / "safe-editing.md"


def extract_recipe(destination: Path) -> None:
    reference = REFERENCE.read_text()
    start = reference.index("import csv, hashlib, json, os")
    end = reference.index("\nPY\n```", start)
    destination.write_text(reference[start:end] + "\n")


class SafeEditingRecipeTests(unittest.TestCase):
    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.recipe = self.root / "recipe.py"
        extract_recipe(self.recipe)

    def run_recipe(self, source_bytes: bytes, encoding: str = "utf-8") -> tuple[subprocess.CompletedProcess[str], Path, str]:
        source = self.root / "source.csv"
        output = self.root / "output.csv"
        source.write_bytes(source_bytes)
        source_hash = hashlib.sha256(source_bytes).hexdigest()
        environment = os.environ.copy()
        environment.update(
            {
                "EOS_INPUT": str(source),
                "EOS_OUTPUT": str(output),
                "EOS_ENCODING": encoding,
                "EOS_NEW_LABEL": "Changed label",
            }
        )
        result = subprocess.run(
            [sys.executable, str(self.recipe)],
            env=environment,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(), source_hash)
        return result, output, source_hash

    def test_malformed_unknown_row_is_rejected_without_output(self) -> None:
        result, output, _ = self.run_recipe(
            b'START_FUTURE\nA,B\n1,"two"x\nEND_FUTURE\n'
            b'START_TARGETS\n'
            b'TARGET_TYPE_AS_TEXT,TARGET_LIST_NUMBER,TARGET_ID,PART_NUMBER,LABEL\n'
            b'Cue,1,88,,Old label\nEND_TARGETS\n'
        )

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("input validation failed before output creation", result.stderr)
        self.assertFalse(output.exists())

    def test_utf16_big_endian_crlf_is_rejected_without_output(self) -> None:
        text = (
            "START_TARGETS\r\n"
            "TARGET_TYPE_AS_TEXT,TARGET_LIST_NUMBER,TARGET_ID,PART_NUMBER,LABEL\r\n"
            "Cue,1,88,,Old label\r\n"
            "END_TARGETS\r\n"
        )
        result, output, _ = self.run_recipe(
            b"\xfe\xff" + text.encode("utf-16-be"), encoding="utf-16"
        )

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("supports only BOM-less UTF-8 or Latin-1", result.stderr)
        self.assertFalse(output.exists())

    def test_mixed_newlines_are_rejected_without_output(self) -> None:
        result, output, _ = self.run_recipe(
            b"START_TARGETS\r\n"
            b"TARGET_TYPE_AS_TEXT,TARGET_LIST_NUMBER,TARGET_ID,PART_NUMBER,LABEL\n"
            b"Cue,1,88,,Old label\r\n"
            b"END_TARGETS\n"
        )

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("does not support mixed or bare-CR newlines", result.stderr)
        self.assertFalse(output.exists())

    def test_utf8_crlf_edit_preserves_record_newlines(self) -> None:
        source = (
            b"START_TARGETS\r\n"
            b"TARGET_TYPE_AS_TEXT,TARGET_LIST_NUMBER,TARGET_ID,PART_NUMBER,LABEL\r\n"
            b"Cue,1,88,,Old label\r\n"
            b"END_TARGETS\r\n"
        )
        result, output, source_hash = self.run_recipe(source)

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(source_hash, result.stdout)
        output_bytes = output.read_bytes()
        self.assertEqual(output_bytes.count(b"\r\n"), 4)
        self.assertEqual(output_bytes.replace(b"\r\n", b"").count(b"\n"), 0)
        with output.open(encoding="utf-8", newline="") as stream:
            rows = list(csv.reader(stream, strict=True))
        self.assertEqual(rows[2][-1], "Changed label")


if __name__ == "__main__":
    unittest.main()
