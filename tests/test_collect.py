import unittest
import sys
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"src"))
import collect

class Tests(unittest.TestCase):
    def test_fred_error_redacts_query(self):
        import io
        from unittest.mock import patch
        from urllib.error import HTTPError
        error = HTTPError("https://api.stlouisfed.org/fred/series", 400, "Bad request", {},
                          io.BytesIO(b"Invalid api_key: sensitive"))
        with patch.object(collect, "urlopen", side_effect=error):
            with self.assertRaises(RuntimeError) as caught:
                collect.fetch_bytes(error.url, {"api_key": "sensitive"})
        self.assertIn("check api_key", str(caught.exception))
        self.assertNotIn("sensitive", str(caught.exception))


    def test_seed_metrics(self):
        m=collect.metrics(collect.read_json(collect.SEED)["series"])
        self.assertAlmostEqual(m["output_yoy"],2.597,places=2)
        self.assertAlmostEqual(m["hours_yoy"],.203,places=2)
        self.assertAlmostEqual(m["labor_share_index"],93.279)
        self.assertAlmostEqual(m["receipt_dependency_pct"],78.926,places=2)
    def test_normalize(self):
        self.assertEqual(collect.normalize([{"date":"2025-02-01","value":"."},{"date":"2025-01-01","value":"2"}]),[["2025-01-01",2]])
    def test_duplicate(self):
        with self.assertRaises(ValueError):
            collect.normalize([{"date":"2025-01-01","value":"1"}]*2)
    def test_no_imputation(self):
        self.assertIsNone(collect.yoy({"observations":[["2026-01-01",3]]},"2026-01-01"))
    def test_alignment(self):
        self.assertEqual(collect.latest_common({"observations":[["2025-01-01",1],["2026-01-01",1]]},{"observations":[["2025-01-01",2]]}),"2025-01-01")
    def test_payroll_change_requires_consecutive_months(self):
        series = {"observations": [["2025-11-01", 100], ["2026-01-01", 112]]}
        self.assertEqual(collect.payroll_change(series), ["2026-01-01", None])
        series["observations"].insert(1, ["2025-12-01", 109])
        self.assertEqual(collect.payroll_change(series), ["2026-01-01", 3])
    def test_api_contract(self):
        spec={"id":"TEST","frequency":"Q","units":"Index 2017=100","sa":"SA"}
        payload={"count":5,"observations":[{"date":f"{2020+i}-01-01","value":str(100+i)} for i in range(5)]}
        meta={"seriess":[{"frequency_short":"Q","units":"Index 2017=100","seasonal_adjustment_short":"SA","last_updated":"2025-01-01"}]}
        with patch.object(collect,"fetch_json",side_effect=[meta,payload]):
            result=collect.fetch_fred(spec,"fake","2025-01-01")
            self.assertEqual(len(result["observations"]),5)
            self.assertEqual(len(result["sha256"]),64)
    def test_unexpected_units(self):
        spec={"id":"TEST","frequency":"Q","units":"Index 2017=100","sa":"SA"}
        with patch.object(collect,"fetch_json",return_value={"seriess":[{"frequency_short":"Q","units":"Percent","seasonal_adjustment_short":"SA"}]}):
            with self.assertRaises(ValueError): collect.fetch_fred(spec,"fake","2025-01-01")
if __name__=="__main__": unittest.main()
