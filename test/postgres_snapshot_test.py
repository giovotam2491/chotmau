import io
import json
from contextlib import redirect_stdout
from pathlib import Path
import shutil
import sqlite3
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src" / "postgres"))
from import_snapshot import literal
from verify_snapshot import compare


class SnapshotTests(unittest.TestCase):
    def test_sql_literals_round_trip_types(self):
        self.assertEqual(literal("Mây's\\in"), "'Mây''s\\in'")
        self.assertEqual(literal(b"\x00\xff"), "decode('00ff','hex')")
        self.assertEqual(literal(None), "NULL")
        with self.assertRaises(ValueError):
            literal("a\x00b")

    def test_verifier_checks_values_and_files(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            snapshot = root / "test.sqlite"
            db = sqlite3.connect(snapshot)
            for table in ["versions", "version_pages"]:
                db.execute(f"CREATE TABLE {table}(id TEXT PRIMARY KEY, image_path TEXT, sample BLOB)")
            db.execute("INSERT INTO versions VALUES ('v','/uploads/a',?)", (b'\x00\xff',))
            db.commit()
            db.close()
            (root / "uploads").mkdir()
            (root / "uploads/a").write_bytes(b"image")
            restored = root / "restored"
            shutil.copytree(root / "uploads", restored)
            row = ["versions", "v", "/uploads/a", "00ff"]

            def run_with(rows):
                def fake_psql(command, **kwargs):
                    self.assertIn("REPEATABLE READ READ ONLY", kwargs["input"])
                    self.assertIn('encode("sample",\'hex\')', kwargs["input"])
                    for value in rows:
                        kwargs["stdout"].write(json.dumps(value) + "\n")
                with patch("verify_snapshot.subprocess.run", side_effect=fake_psql), redirect_stdout(io.StringIO()):
                    compare(snapshot, restored)

            run_with([row])
            for wrong in [[], [row, row], [[*row[:-1], "01ff"]]]:
                with self.assertRaises(ValueError):
                    run_with(wrong)
            (restored / "a").write_bytes(b"wrong")
            with self.assertRaisesRegex(ValueError, "Upload"):
                run_with([row])


if __name__ == "__main__":
    unittest.main()
