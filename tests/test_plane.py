import io
import sys
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"src"))
import collect

def make_xlsx(sheets):
    """Build a minimal .xlsx with inline strings, mirroring the Census workbook layout."""
    def col(i):
        name = ""
        i += 1
        while i:
            i, r = divmod(i - 1, 26)
            name = chr(65 + r) + name
        return name
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as book:
        entries, rels = [], []
        for n, (name, rows) in enumerate(sheets.items(), 1):
            entries.append(f'<sheet name="{name}" sheetId="{n}" r:id="rId{n}"/>')
            rels.append(f'<Relationship Id="rId{n}" Type="worksheet" Target="worksheets/sheet{n}.xml"/>')
            xml_rows = []
            for r, row in enumerate(rows, 1):
                cells = "".join(f'<c r="{col(c)}{r}" t="inlineStr"><is><t>{v}</t></is></c>'
                                for c, v in enumerate(row) if v != "")
                xml_rows.append(f'<row r="{r}">{cells}</row>')
            book.writestr(f"xl/worksheets/sheet{n}.xml",
                          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                          f'<sheetData>{"".join(xml_rows)}</sheetData></worksheet>')
        book.writestr("xl/workbook.xml",
                      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                      f'<sheets>{"".join(entries)}</sheets></workbook>')
        book.writestr("xl/_rels/workbook.xml.rels",
                      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                      f'{"".join(rels)}</Relationships>')
    return buffer.getvalue()

QUESTION = "In the last two weeks, did this business use AI in any of its business functions?"
WORKBOOK = {
    "Response Estimates": [
        ["Question ID", "Question", "Answer ID", "Answer", "202603", "202602", "202601"],
        ["7", QUESTION, "1", "Yes", "24.6%", ".", "20.0%"],
        ["7", QUESTION, "2", "No", "61.5%", ".", "70.0%"],
    ],
    "Collection and Reference Dates": [
        ["Sample Year", "Cycle", "Panel", "Smpdt", "Collection Start", "Col End", "Reference Period Start", "Ref End"],
        ["1", "1", "1", "202601", "", "", "", "46037"],
        ["", "1", "2", "202602", "", "", "", "46051"],
        ["", "1", "3", "202603", "", "", "", "46065"],
    ],
}
SPEC = {"id": "BTOS-Q7-A1", "question": "7", "answer": "1", "answer_label": "Yes",
        "question_contains": "in any of its business functions", "frequency": "BW"}

class Census(unittest.TestCase):
    def setUp(self):
        self.sheets = collect.xlsx_sheets(make_xlsx(WORKBOOK))
    def test_reads_cells_by_reference(self):
        # Blank cells must not shift later columns left.
        self.assertEqual(self.sheets["Collection and Reference Dates"][2][:4], ["", "1", "2", "202602"])
    def test_suppressed_periods_are_skipped(self):
        obs = collect.btos_series(self.sheets, SPEC, "2026-12-31")
        self.assertEqual(obs, [["2026-01-15", 20.0], ["2026-02-12", 24.6]])
    def test_as_of_cutoff(self):
        self.assertEqual(collect.btos_series(self.sheets, SPEC, "2026-01-31"), [["2026-01-15", 20.0]])
    def test_answer_change_fails_closed(self):
        with self.assertRaises(ValueError):
            collect.btos_series(self.sheets, {**SPEC, "answer_label": "No"}, "2026-12-31")
    def test_question_wording_change_fails_closed(self):
        with self.assertRaises(ValueError):
            collect.btos_series(self.sheets, {**SPEC, "question_contains": "in producing goods"}, "2026-12-31")

class Treasury(unittest.TestCase):
    spec = {"id": "MTS4-130", "line": "130", "desc": "Corporation Income Taxes", "frequency": "M"}
    def payload(self, rows, total=None):
        return {"data": rows, "meta": {"total-count": len(rows) if total is None else total}}
    def rows(self, desc="Corporation Income Taxes"):
        return [{"record_date": f"2025-{m:02d}-28", "classification_desc": desc,
                 "current_month_net_rcpt_amt": str(1e9 * m)} for m in range(1, 13)] + \
               [{"record_date": "2026-01-31", "classification_desc": desc, "current_month_net_rcpt_amt": "-1388685815.84"}]
    def test_converts_to_billions_and_month_start(self):
        with patch.object(collect, "fetch_json", return_value=self.payload(self.rows())):
            result = collect.fetch_treasury(self.spec, "2026-12-14")
        self.assertEqual(result["observations"][0], ["2025-01-01", 1.0])
        self.assertEqual(result["observations"][-1], ["2026-01-01", -1.389])
    def test_label_change_fails_closed(self):
        with patch.object(collect, "fetch_json", return_value=self.payload(self.rows("Customs Duties"))):
            with self.assertRaises(ValueError):
                collect.fetch_treasury(self.spec, "2026-12-14")
    def test_truncation_fails_closed(self):
        with patch.object(collect, "fetch_json", return_value=self.payload(self.rows(), total=500)):
            with self.assertRaises(ValueError):
                collect.fetch_treasury(self.spec, "2026-12-14")

class Windows(unittest.TestCase):
    def test_trailing_sum_requires_consecutive_months(self):
        obs = [[f"2025-{m:02d}-01", 1.0] for m in range(1, 13)]
        self.assertEqual(collect.trailing_sum(obs), [["2025-12-01", 12.0]])
        del obs[5]
        obs.append(["2026-01-01", 1.0])
        self.assertEqual(collect.trailing_sum(obs), [])
    def test_weekly_average_requires_consecutive_weeks(self):
        obs = [["2026-11-14", 1.0], ["2026-11-21", 2.0], ["2026-11-28", 3.0], ["2026-12-05", 6.0]]
        self.assertEqual(collect.weekly_average(obs), [["2026-12-05", 3.0]])
        self.assertEqual(collect.weekly_average(obs[:2] + [["2026-12-12", 3.0], ["2026-12-19", 6.0]]), [])
    def test_year_ago_matching(self):
        self.assertEqual(collect.year_ago([["2025-07-01", 1], ["2026-07-01", 2]], "2026-07-01", "Q"), ("2025-07-01", 1))
        self.assertIsNone(collect.year_ago([["2025-04-01", 1], ["2026-07-01", 2]], "2026-07-01", "Q"))
        # Biweekly survey periods drift; accept the nearest period within a week of one year earlier.
        self.assertEqual(collect.year_ago([["2025-11-16", 17.3], ["2026-11-15", 24.6]], "2026-11-15", "BW"), ("2025-11-16", 17.3))
    def test_period_end(self):
        self.assertEqual(collect.period_end("2026-07-01", "Q").isoformat(), "2026-09-30")
        self.assertEqual(collect.period_end("2026-12-01", "M").isoformat(), "2026-12-31")
        self.assertEqual(collect.period_end("2025-01-01", "A").isoformat(), "2025-12-31")

class Plane(unittest.TestCase):
    def setUp(self):
        self.seed = collect.read_json(collect.SEED)
        self.plane = collect.plane(self.seed["series"], self.seed["as_of"])
        self.nodes = {n["key"]: n for stage in self.plane["stages"] for n in stage["nodes"]}
    def test_stage_order_follows_the_chain(self):
        self.assertEqual([s["id"] for s in self.plane["stages"]],
                         ["adoption", "production", "work", "income", "receipts", "obligations"])
    def test_shares_of_gdp_use_the_same_quarter(self):
        s = {x["key"]: dict(x["observations"]) for x in self.seed["series"]}
        node = self.nodes["receipts_gdp"]
        self.assertAlmostEqual(node["value"], 100 * s["receipts"][node["period"]] / s["gdp"][node["period"]], places=3)
    def test_matches_existing_metrics(self):
        m = collect.metrics(self.seed["series"])
        self.assertAlmostEqual(self.nodes["output_yoy"]["value"], m["output_yoy"], places=3)
        self.assertAlmostEqual(self.nodes["labor_tax_share"]["value"], m["receipt_dependency_pct"], places=3)
        self.assertAlmostEqual(self.nodes["productivity_pay_gap"]["value"], m["productivity_pay_gap"], places=3)
    def test_missing_series_are_reported_not_filled(self):
        series = [x for x in self.seed["series"] if x["key"] != "gdp"]
        nodes = {n["key"]: n for s in collect.plane(series, "2026-12-14")["stages"] for n in s["nodes"]}
        self.assertEqual(nodes["receipts_gdp"]["status"], "not_collected")
        self.assertNotIn("value", nodes["receipts_gdp"])
        self.assertEqual(nodes["output_yoy"]["status"], "ok")
    def test_change_needs_a_year_ago_observation(self):
        self.assertAlmostEqual(self.nodes["unemployment"]["change"], -0.5)
        self.assertEqual(self.nodes["unemployment"]["change_from"], "2025-11-01")
        missing = collect.node("x", "X", [["2025-10-01", 4.4], ["2026-11-01", 4.0]], "M", "percent", "pp", ["x"])
        self.assertEqual(missing["value"], 4.0)
        self.assertIsNone(missing["change"])
    def test_payroll_change_uses_consecutive_months(self):
        node = self.nodes["payroll_change"]
        self.assertEqual((node["period"], node["value"]), ("2026-11-01", self.seed["seed_payroll_change"][1]))
        self.assertIsNone(node["change_kind"])
        self.assertIn("3-month average", node["note"])
        self.assertEqual(collect.monthly_change([["2025-09-01", 1], ["2025-11-01", 5], ["2025-12-01", 6]]), [["2025-12-01", 1]])
    def test_coverage_flags_empty_and_lagging_series(self):
        series = [{**x, "observations": []} if x["key"] == "payroll" else x for x in self.seed["series"]]
        coverage = {row["key"]: row for row in collect.plane(series, self.seed["as_of"])["coverage"]}
        self.assertEqual(coverage["payroll"]["status"], "empty")
        self.assertEqual(coverage["output"]["stage"], "production")
        self.assertEqual(coverage["output"]["status"], "current")
    def test_topics_contain_observed_indicators(self):
        for stage in self.plane["stages"]:
            self.assertTrue(stage["nodes"])
            self.assertFalse(stage.get("gaps"))
            for item in stage["nodes"]:
                self.assertTrue(item["sources"])

if __name__ == "__main__":
    unittest.main()
