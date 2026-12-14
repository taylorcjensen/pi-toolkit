from __future__ import annotations

import csv
import hashlib
import importlib.util
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).parents[1] / "scripts" / "inspect_eos_csv.py"
SPEC = importlib.util.spec_from_file_location("inspect_eos_csv", SCRIPT)
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class InspectEosCsvTests(unittest.TestCase):
    def write_fixture(self, content: bytes) -> Path:
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        path = Path(directory.name) / "show.csv"
        path.write_bytes(content)
        return path

    def test_reports_unknown_blocks_mixed_widths_and_quoted_newlines(self) -> None:
        path = self.write_fixture(
            b'START_FUTURE\r\nA,B\r\n1,"two\r\nlines"\r\n3,4,5\r\nEND_FUTURE\r\n'
        )

        report = MODULE.inspect_file(path)

        self.assertEqual(report["encoding"], "utf-8")
        self.assertEqual(report["csv_records"], 5)
        self.assertEqual(report["lf"], 6)
        self.assertTrue(report["source_unchanged"])
        self.assertEqual(report["sections"][0]["name"], "FUTURE")
        self.assertEqual(report["sections"][0]["row_widths"], {2: 1, 3: 1})
        self.assertEqual(
            report["sections"][0]["mismatched_rows"],
            [{"record": 4, "width": 3, "expected": 2}],
        )

    def test_rejects_malformed_quoting_without_changing_source(self) -> None:
        path = self.write_fixture(
            b'START_FUTURE\nA,B\n1,"two"x\nEND_FUTURE\n'
        )
        source_hash = hashlib.sha256(path.read_bytes()).hexdigest()

        with self.assertRaises(csv.Error):
            MODULE.inspect_file(path)

        self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), source_hash)

    def test_falls_back_to_latin_1(self) -> None:
        path = self.write_fixture(b"START_TARGETS\nLABEL\nPreset\xb2\nEND_TARGETS\n")

        report = MODULE.inspect_file(path)

        self.assertEqual(report["encoding"], "latin-1")
        self.assertEqual(report["sections"][0]["data_records"], 1)

    def test_rejects_unterminated_block(self) -> None:
        path = self.write_fixture(b"START_LEVELS\nLEVEL\n1\n")

        with self.assertRaisesRegex(MODULE.StructureError, "unterminated"):
            MODULE.inspect_file(path)


if __name__ == "__main__":
    unittest.main()
