import tempfile
import unittest
from pathlib import Path

from src import collect
from src.import_csv import parse


class Research(unittest.TestCase):
    def setUp(self):
        self.seed = collect.read_json(collect.SEED)
        self.rows = self.seed["series"]
        self.spec = next(x for x in collect.read_json(collect.CONFIG) if x["key"] == "top")

    def test_catalog(self):
        specs = collect.read_json(collect.CONFIG)
        self.assertEqual([(x["key"], x["id"]) for x in specs],
                         [(x["key"], x["id"]) for x in self.rows])
        collect.validate_panel(self.rows, self.seed["as_of"])
        for item in self.rows:
            if item.get("research"):
                self.assertEqual(collect.checksum(item["observations"]), item["sha256"])
                self.assertLessEqual(item["vintage"], self.seed["as_of"])
                self.assertIn(item["id"], item["source_url"])

    def test_invalid_observations(self):
        rows = next(x["observations"] for x in self.rows if x["key"] == "top")
        for bad in [["2099-01-01", 5], ["1990-02-01", 5], rows[1],
                    [rows[0][0], 101], [rows[0][0], float("nan")]]:
            with self.assertRaises(ValueError):
                collect.validate_panel([dict(self.spec, observations=[bad]+rows[1:])], self.seed["as_of"])

    def test_csv_identity_and_missing(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sample.csv"
            path.write_text("observation_date,other\n")
            with self.assertRaises(ValueError):
                parse(self.spec, path, "2026-12-14")
            path.write_text("observation_date,WFRBST01134\n2020-01-01,\n2020-04-01,21\n")
            self.assertEqual(parse(self.spec, path, "2026-12-14")["observations"], [["2020-04-01", 21]])
