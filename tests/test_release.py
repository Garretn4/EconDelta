import tempfile
import unittest
from pathlib import Path

from src.release import PUBLIC, package, validate


class ReleaseTests(unittest.TestCase):
    def test_allowlist(self):
        with tempfile.TemporaryDirectory() as folder:
            site = Path(folder) / "site"
            dest = Path(folder) / "out"
            (site / "data").mkdir(parents=True)
            for name in (*PUBLIC, ".env", "data/seed.json"):
                (site / name).write_text("sample")
            package(site, dest)
            self.assertEqual(set(PUBLIC), {
                p.relative_to(dest).as_posix() for p in dest.rglob("*") if p.is_file()
            })
            with self.assertRaises(FileExistsError):
                package(site, dest)

    def test_reject_private_fields(self):
        for sample in [b"test" + b"@example.invalid", b"/home" + b"/example/x",
                       b"api_key" + b"=sample", b"ghp_" + b"x"*24]:
            with self.assertRaises(ValueError):
                validate("sample", sample)
