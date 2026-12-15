"""EconDelta's deliberately small, auditable collection pipeline (stdlib only)."""
import argparse
import datetime as dt
import functools
import hashlib
import io
import json
import math
import os
from pathlib import Path
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError
import zipfile
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "sources.json"
SEED = ROOT / "site/data/seed.json"
OUT = ROOT / "site/data/latest.json"
PLANE_OUT = ROOT / "site/data/plane.json"
USER_AGENT = "EconDelta/0.2 (public economic research)"
MAX_DOWNLOAD = 25_000_000
MIN_HISTORY = {"A": 5, "Q": 5, "M": 13, "W": 53, "BW": 3}

def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))

def fetch_bytes(url, params=None):
    request = Request(url + ("?" + urlencode(params) if params else ""), headers={"User-Agent": USER_AGENT})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=45) as response:
                data = response.read(MAX_DOWNLOAD + 1)
                if len(data) > MAX_DOWNLOAD:
                    raise ValueError(f"Response from {url} exceeds {MAX_DOWNLOAD} bytes")
                return data
        except HTTPError as e:
            if e.code < 500 and e.code != 429:
                reason = ""
                if e.code == 400 and url.startswith("https://api.stlouisfed.org/"):
                    # Only log known categories, never upstream text or the request query.
                    message = e.read(4096).lower()
                    for field in ("api_key", "realtime_start", "realtime_end", "series_id", "observation_start", "observation_end"):
                        if field.encode() in message:
                            reason = f" (check {field})"
                            break
                raise RuntimeError(f"HTTP {e.code} from {url}{reason}") from None
        except (OSError, TimeoutError):
            pass
        time.sleep(2 ** attempt)
    raise RuntimeError(f"Unable to retrieve {url}")

def fetch_json(url, params):
    return json.loads(fetch_bytes(url, params))

def normalize(observations):
    out = {}
    for item in observations:
        date = dt.date.fromisoformat(item["date"]).isoformat()
        if item["value"] in (".", "", None, "null"):
            continue
        value = float(item["value"])
        if not math.isfinite(value):
            raise ValueError("Non-finite observation")
        if date in out:
            raise ValueError(f"Duplicate observation {date}")
        out[date] = value
    return [[d, v] for d, v in sorted(out.items())]

def require_history(spec, obs):
    if len(obs) < MIN_HISTORY[spec["frequency"]]:
        raise ValueError(f"Insufficient history for {spec['id']}")

def checksum(payload):
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()

def fetch_fred(spec, key, as_of):
    common = {"series_id": spec["id"], "api_key": key, "file_type": "json",
              "realtime_start": as_of, "realtime_end": as_of}
    base = "https://api.stlouisfed.org/fred/"
    meta = fetch_json(base + "series", common)["seriess"][0]
    # Fail closed on unexpected frequency or units; never silently compare incompatible data.
    if meta["frequency_short"] != spec["frequency"]:
        raise ValueError(f"Unexpected frequency for {spec['id']}")
    if meta["units"] != spec["units"] or meta["seasonal_adjustment_short"] != spec["sa"]:
        raise ValueError(f"Unexpected units/adjustment for {spec['id']}: {meta['units']}")
    payload = fetch_json(base + "series/observations", {**common, "observation_start": spec.get("start", "1990-01-01"),
                                                        "observation_end": as_of, "limit": 100000})
    if payload["count"] > len(payload["observations"]):
        raise ValueError("Truncated observation response")
    obs = normalize(payload["observations"])
    require_history(spec, obs)
    return {**spec, "observations": obs, "source_url": f"https://fred.stlouisfed.org/series/{spec['id']}",
            "publisher_update": meta.get("last_updated"), "vintage": as_of, "sha256": checksum(payload)}

# --- U.S. Treasury Monthly Treasury Statement (public, no key) -------------------------------

TREASURY_MTS4 = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/mts_table_4"

def fetch_treasury(spec, as_of):
    """Monthly net receipts for one MTS Table 4 line, in billions of dollars (cash basis, NSA)."""
    params = {"filter": f"line_code_nbr:eq:{spec['line']},record_date:lte:{as_of}",
              "fields": "record_date,classification_desc,current_month_net_rcpt_amt",
              "sort": "record_date", "page[size]": 10000}
    payload = fetch_json(TREASURY_MTS4, params)
    rows = payload["data"]
    if payload["meta"]["total-count"] > len(rows):
        raise ValueError("Truncated Treasury response")
    labels = {row["classification_desc"] for row in rows}
    if labels != {spec["desc"]}:
        raise ValueError(f"Unexpected Treasury line {spec['line']}: {sorted(labels)}")
    obs = normalize([{"date": row["record_date"][:8] + "01",
                      "value": None if row["current_month_net_rcpt_amt"] in (None, "null")
                      else round(float(row["current_month_net_rcpt_amt"]) / 1e9, 3)} for row in rows])
    require_history(spec, obs)
    return {**spec, "observations": obs, "vintage": as_of, "sha256": checksum(payload),
            "source_url": "https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/receipts-of-the-u-s-government",
            "publisher_update": rows[-1]["record_date"] if rows else None}

# --- Census Business Trends and Outlook Survey (public, no key) ------------------------------

BTOS_NATIONAL = "https://www.census.gov/hfp/btos/downloads/National.xlsx"
_XL = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
_REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"

def _column(ref):
    index = 0
    for char in ref:
        if not char.isalpha():
            break
        index = index * 26 + ord(char.upper()) - 64
    return index - 1

def xlsx_sheets(data):
    """Read every worksheet of an .xlsx file into rows of strings, placing cells by reference."""
    book = zipfile.ZipFile(io.BytesIO(data))
    names = set(book.namelist())
    shared = []
    if "xl/sharedStrings.xml" in names:
        for item in ET.fromstring(book.read("xl/sharedStrings.xml")).iter(_XL + "si"):
            shared.append("".join(t.text or "" for t in item.iter(_XL + "t")))
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(book.read("xl/_rels/workbook.xml.rels"))}
    sheets = {}
    for sheet in ET.fromstring(book.read("xl/workbook.xml")).iter(_XL + "sheet"):
        target = rels[sheet.get(_REL)]
        path = target.lstrip("/") if target.startswith("/") else "xl/" + target
        rows = []
        for row in ET.fromstring(book.read(path)).iter(_XL + "row"):
            cells = {}
            for cell in row.iter(_XL + "c"):
                value = cell.find(_XL + "v")
                if value is not None:
                    text = shared[int(value.text)] if cell.get("t") == "s" else value.text
                else:
                    text = "".join(t.text or "" for t in cell.iter(_XL + "t"))
                cells[_column(cell.get("r"))] = text or ""
            rows.append([cells.get(i, "") for i in range(max(cells) + 1)] if cells else [])
        sheets[sheet.get("name")] = rows
    return sheets

@functools.lru_cache(maxsize=None)
def btos_workbook(url=BTOS_NATIONAL):
    data = fetch_bytes(url)
    return xlsx_sheets(data), hashlib.sha256(data).hexdigest()

def excel_date(serial):
    return (dt.date(1899, 12, 30) + dt.timedelta(days=int(float(serial)))).isoformat()

def btos_series(sheets, spec, as_of):
    estimates, schedule = sheets["Response Estimates"], sheets["Collection and Reference Dates"]
    header = estimates[0]
    if header[:4] != ["Question ID", "Question", "Answer ID", "Answer"]:
        raise ValueError("Unexpected BTOS layout")
    matches = [row for row in estimates[1:] if row[:1] == [spec["question"]] and row[2:3] == [spec["answer"]]]
    if len(matches) != 1:
        raise ValueError(f"Expected one BTOS row for question {spec['question']} answer {spec['answer']}")
    row = matches[0]
    # Fail closed if Census renumbers questions or answers.
    if spec["question_contains"].lower() not in row[1].lower() or row[3] != spec["answer_label"]:
        raise ValueError(f"BTOS question {spec['question']} wording or answer changed")
    columns = schedule[0]
    period, ref_end = columns.index("Smpdt"), columns.index("Ref End")
    reference_end = {r[period]: excel_date(r[ref_end]) for r in schedule[1:] if len(r) > ref_end and r[period] and r[ref_end]}
    observations = []
    for code, cell in zip(header[4:], row[4:]):
        if cell in (".", ""):
            continue
        if code not in reference_end:
            raise ValueError(f"No reference dates for BTOS period {code}")
        if reference_end[code] <= as_of:
            observations.append({"date": reference_end[code], "value": cell.rstrip("%")})
    return normalize(observations)

def fetch_btos(spec, as_of):
    sheets, digest = btos_workbook()
    obs = btos_series(sheets, spec, as_of)
    require_history(spec, obs)
    return {**spec, "observations": obs, "vintage": as_of, "sha256": digest,
            "source_url": "https://www.census.gov/hfp/btos/data_downloads", "publisher_update": obs[-1][0]}

def fetch_series(spec, key, as_of):
    adapter = spec.get("adapter", "fred")
    if adapter == "fred":
        return fetch_fred(spec, key, as_of)
    if adapter == "treasury_mts":
        return fetch_treasury(spec, as_of)
    if adapter == "census_btos":
        return fetch_btos(spec, as_of)
    raise ValueError(f"Unknown adapter {adapter}")

# --- Indicators ------------------------------------------------------------------------------

def shift_year(date):
    d = dt.date.fromisoformat(date)
    return d.replace(year=d.year-1).isoformat()

def yoy(series, date):
    obs = dict(series["observations"])
    a, b = obs.get(date), obs.get(shift_year(date))
    return None if a is None or b is None or b == 0 else 100 * (a / b - 1)

def latest_common(*series):
    return max(set.intersection(*(set(dict(s["observations"])) for s in series)), default=None)

def payroll_change(series):
    observations = series["observations"]
    if not observations:
        return [None, None]
    date, value = observations[-1]
    previous_month = (dt.date.fromisoformat(date).replace(day=1) - dt.timedelta(days=1)).replace(day=1)
    previous_value = dict(observations).get(previous_month.isoformat())
    return [date, None if previous_value is None else value - previous_value]

def metrics(series):
    s = {x["key"]: x for x in series}
    q = latest_common(*(s[k] for k in ("output", "hours", "productivity", "compensation", "labor_share")))
    f = latest_common(*(s[k] for k in ("personal_tax", "corporate_tax", "social_insurance", "receipts")))
    if not q or not f:
        raise ValueError("No comparable reporting periods")
    re = lambda k, d: dict(s[k]["observations"])[d]
    oy, hy, py, cy = (yoy(s[k], q) for k in ("output", "hours", "productivity", "compensation"))
    sy = yoy(s["social_insurance"], f)
    def diff(a, b): return None if a is None or b is None else a-b
    return {
        "production_period": q, "fiscal_period": f,
        "output_yoy": oy, "hours_yoy": hy, "productivity_yoy": py, "compensation_yoy": cy,
        "output_hours_gap": diff(oy, hy), "productivity_pay_gap": diff(py, cy),
        "labor_share_index": re("labor_share", q),
        "social_insurance_yoy": sy,
        "receipt_dependency_pct": 100*(re("personal_tax",f)+re("social_insurance",f))/re("receipts",f),
        "corporate_tax_yoy": yoy(s["corporate_tax"], f),
        "receipt_yoy": yoy(s["receipts"], f),
        "unemployment": s["unemployment"]["observations"][-1],
        "participation": s["participation"]["observations"][-1],
        "payroll_change": payroll_change(s["payroll"]),
    }

# --- The integrated plane --------------------------------------------------------------------
# Express dollar flows as shares of same-quarter nominal GDP. No interpolation.

def _history(s, key):
    return s[key]["observations"] if key in s else []

def yoy_history(obs):
    values = dict(obs)
    out = []
    for date, value in obs:
        prior = values.get(shift_year(date))
        if prior:
            out.append([date, 100 * (value / prior - 1)])
    return out

def combine(a, b, fn):
    right = dict(b)
    return [[d, fn(v, right[d])] for d, v in a if d in right]

def ratio(a, b):
    return [[d, v] for d, v in combine(a, b, lambda x, y: None if not y else 100 * x / y) if v is not None]

def month_number(date):
    return int(date[:4]) * 12 + int(date[5:7])

def trailing_sum(obs, months=12):
    """Rolling sum over consecutive months only; any gap breaks the window."""
    out = []
    for i in range(months - 1, len(obs)):
        window = obs[i - months + 1:i + 1]
        if month_number(window[-1][0]) - month_number(window[0][0]) == months - 1:
            out.append([window[-1][0], sum(v for _, v in window)])
    return out

def monthly_change(obs):
    """Month-over-month difference; only for consecutive months, so a missing month yields no value."""
    return [[b[0], b[1] - a[1]] for a, b in zip(obs, obs[1:]) if month_number(b[0]) - month_number(a[0]) == 1]

def weekly_average(obs, weeks=4):
    out = []
    for i in range(weeks - 1, len(obs)):
        window = obs[i - weeks + 1:i + 1]
        span = (dt.date.fromisoformat(window[-1][0]) - dt.date.fromisoformat(window[0][0])).days
        if span == 7 * (weeks - 1):
            out.append([window[-1][0], sum(v for _, v in window) / weeks])
    return out

def year_ago(obs, date, frequency):
    values = dict(obs)
    if frequency in ("A", "Q", "M"):
        prior = shift_year(date)
        return (prior, values[prior]) if prior in values else None
    target = dt.date.fromisoformat(date) - dt.timedelta(days=364)
    if frequency == "W":
        return (target.isoformat(), values[target.isoformat()]) if target.isoformat() in values else None
    near = [(abs((dt.date.fromisoformat(d) - target).days), d, v) for d, v in obs]
    best = min(near, default=None)
    return (best[1], best[2]) if best and best[0] <= 7 else None

def period_end(date, frequency):
    d = dt.date.fromisoformat(date)
    if frequency in ("W", "BW"):
        return d
    months = {"M": 1, "Q": 3, "A": 12}[frequency]
    month = d.month + months
    first_after = dt.date(d.year + (month - 1) // 12, (month - 1) % 12 + 1, 1)
    return first_after - dt.timedelta(days=1)

EXPECTED_LAG_DAYS = {"A": 455, "Q": 120, "M": 45, "W": 14, "BW": 30}

def _round(value):
    return None if value is None else round(value, 4)

def node(key, label, obs, frequency, fmt, change, sources, note=None):
    """A stat tile: latest value, change versus a year earlier and a 12-point trend."""
    base = {"key": key, "label": label, "format": fmt, "frequency": frequency, "sources": sources}
    if note:
        base["note"] = note
    if not obs:
        return {**base, "status": "not_collected"}
    date, value = obs[-1]
    # change=None marks values that are already a change (e.g. monthly job gains); no year-ago comparison.
    prior = year_ago(obs, date, frequency) if change else None
    delta = None
    if prior:
        delta = value - prior[1] if change == "pp" else (100 * (value / prior[1] - 1) if prior[1] else None)
    return {**base, "status": "ok", "period": date, "value": _round(value),
            "change": _round(delta), "change_kind": change, "change_from": prior[0] if prior else None,
            "spark": [[d, _round(v)] for d, v in obs[-12:]]}

def plane(series, as_of):
    s = {x["key"]: x for x in series if x.get("observations")}
    h = lambda key: _history(s, key)
    gdp = h("gdp")
    output_yoy, hours_yoy = yoy_history(h("output")), yoy_history(h("hours"))
    payroll_monthly = monthly_change(h("payroll"))
    recent = payroll_monthly[-3:]
    payroll_note = None
    if len(recent) == 3 and month_number(recent[-1][0]) - month_number(recent[0][0]) == 2:
        payroll_note = f"3-month average: {sum(v for _, v in recent) / 3:+,.0f}K jobs a month."
    productivity_yoy, compensation_yoy = yoy_history(h("productivity")), yoy_history(h("compensation"))
    personal_and_social = combine(h("personal_tax"), h("social_insurance"), lambda a, b: a + b)
    balance = combine(h("receipts"), h("federal_expenditures"), lambda a, b: a - b)
    stages = [
        {"id": "adoption", "title": "AI adoption", "question": "Are businesses using AI, and is it changing headcount?",
         "nodes": [
             node("ai_use", "Businesses using AI", h("ai_use"), "BW", "percent", "pp", ["ai_use"],
                  "Biweekly Census survey. 'Do not know' answers rose from 9.6% to 13.9% at period 202622, when new AI-impact questions began; read changes across that point with care."),
             node("ai_worker_use", "Employees using generative AI", h("ai_worker_use"), "BW", "percent", "pp", ["ai_worker_use"]),
             node("ai_headcount_down", "AI reduced headcount (last 6 months)", h("ai_headcount_down"), "BW", "percent", "pp", ["ai_headcount_down"]),
             node("ai_headcount_up", "AI raised headcount (last 6 months)", h("ai_headcount_up"), "BW", "percent", "pp", ["ai_headcount_up"]),
         ],
         "gaps": []},
        {"id": "production", "title": "Production", "question": "Is output growing faster than paid hours?",
         "nodes": [
             node("output_yoy", "Real output growth", output_yoy, "Q", "growth", "pp", ["output"]),
             node("productivity_yoy", "Productivity growth", productivity_yoy, "Q", "growth", "pp", ["productivity"]),
             node("output_hours_gap", "Output growth minus hours growth", combine(output_yoy, hours_yoy, lambda a, b: a - b),
                  "Q", "points", "pp", ["output", "hours"], "Descriptive gap, not an AI effect."),
         ], "gaps": []},
        {"id": "work", "title": "Paid work", "question": "Is demand for human labor holding up?",
         "nodes": [
             node("hours_yoy", "Hours worked growth", hours_yoy, "Q", "growth", "pp", ["hours"]),
             node("payroll_change", "Monthly payroll change", payroll_monthly, "M", "jobs_change", None, ["payroll"], payroll_note),
             node("unemployment", "Unemployment rate", h("unemployment"), "M", "percent", "pp", ["unemployment"]),
             node("employment_ratio", "Employment-population ratio", h("employment_ratio"), "M", "percent", "pp", ["employment_ratio"]),
             node("youth_unemployment", "Unemployment, ages 16-24", h("youth_unemployment"), "M", "percent", "pp", ["youth_unemployment"]),
             node("hires", "Monthly hires", h("hires"), "M", "thousands", "pct", ["hires"]),
             node("initial_claims", "Initial claims, 4-week average", weekly_average(h("initial_claims")), "W", "count", "pct", ["initial_claims"]),
         ],
         "gaps": []},
        {"id": "income", "title": "Who receives income", "question": "Is the labor slice of national income shrinking?",
         "nodes": [
             node("labor_comp_gdp", "Employee compensation", ratio(h("compensation_dollars"), gdp), "Q", "share_gdp", "pp",
                  ["compensation_dollars", "gdp"]),
             node("profits_gdp", "Corporate profits before tax", ratio(h("corporate_profits"), gdp), "Q", "share_gdp", "pp",
                  ["corporate_profits", "gdp"]),
             node("productivity_pay_gap", "Productivity minus real pay growth", combine(productivity_yoy, compensation_yoy, lambda a, b: a - b),
                  "Q", "points", "pp", ["productivity", "compensation"]),
             node("median_weekly_earnings", "Median weekly earnings (1982-84 $)", h("median_weekly_earnings"), "Q", "dollars", "pct",
                  ["median_weekly_earnings"], "Full-time wage and salary workers, CPI-adjusted."),
         ],
         "gaps": []},
        {"id": "receipts", "title": "Federal receipts", "question": "How much does revenue lean on labor income?",
         "nodes": [
             node("receipts_gdp", "Federal current receipts", ratio(h("receipts"), gdp), "Q", "share_gdp", "pp", ["receipts", "gdp"]),
             node("labor_tax_share", "Share from personal taxes + social insurance", ratio(personal_and_social, h("receipts")),
                  "Q", "percent", "pp", ["personal_tax", "social_insurance", "receipts"]),
             node("treasury_receipts_12m", "Treasury cash receipts, last 12 months", trailing_sum(h("mts_total")), "M", "billions", "pct",
                  ["mts_total"], "Cash basis; differs from BEA accrual receipts."),
             node("customs_12m", "Customs duties, last 12 months", trailing_sum(h("mts_customs")), "M", "billions", "pct", ["mts_customs"]),
         ], "gaps": []},
        {"id": "obligations", "title": "Federal obligations", "question": "What is the government committed to paying?",
         "nodes": [
             node("expenditures_gdp", "Federal current expenditures", ratio(h("federal_expenditures"), gdp), "Q", "share_gdp", "pp",
                  ["federal_expenditures", "gdp"]),
             node("social_benefits_gdp", "Social benefits to persons", ratio(h("social_benefits"), gdp), "Q", "share_gdp", "pp",
                  ["social_benefits", "gdp"]),
             node("interest_gdp", "Interest payments", ratio(h("federal_interest"), gdp), "Q", "share_gdp", "pp", ["federal_interest", "gdp"]),
             node("balance_gdp", "Current balance (receipts minus expenditures)", ratio(balance, gdp), "Q", "share_gdp", "pp",
                  ["receipts", "federal_expenditures", "gdp"], "National accounts basis; excludes capital spending."),
         ],
         "gaps": []},
    ]
    stage_of = {}
    for stage in stages:
        for item in stage["nodes"]:
            for key in item["sources"]:
                stage_of.setdefault(key, stage["id"])
    as_of_date = dt.date.fromisoformat(as_of)
    coverage = []
    for x in series:
        obs = x.get("observations") or []
        row = {"key": x["key"], "label": x["label"], "publisher": x["publisher"], "frequency": x["frequency"],
               "stage": stage_of.get(x["key"], "context"), "observations": len(obs)}
        if obs:
            age = (as_of_date - period_end(obs[-1][0], x["frequency"])).days
            row.update(latest=obs[-1][0], age_days=age,
                       status="current" if age <= EXPECTED_LAG_DAYS[x["frequency"]] else "lagging")
        else:
            row["status"] = "empty"
        coverage.append(row)
    chart = lambda key, label, obs: {"key": key, "label": label, "observations": [[d, _round(v)] for d, v in obs]}
    charts = {
        "income": [chart("labor_comp_gdp", "Employee compensation", ratio(h("compensation_dollars"), gdp)),
                   chart("profits_gdp", "Corporate profits before tax", ratio(h("corporate_profits"), gdp))],
        "federal": [chart("expenditures_gdp", "Current expenditures", ratio(h("federal_expenditures"), gdp)),
                    chart("receipts_gdp", "Current receipts", ratio(h("receipts"), gdp)),
                    chart("social_benefits_gdp", "Social benefits", ratio(h("social_benefits"), gdp))],
    }
    nodes = [item for stage in stages for item in stage["nodes"]]
    return {"as_of": as_of, "stages": stages, "charts": charts, "coverage": coverage,
            "summary": {"nodes": len(nodes), "with_data": sum(item["status"] == "ok" for item in nodes),
                        "gaps": sum(len(stage["gaps"]) for stage in stages)}}

def write_json(path, payload):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    tmp.replace(path)

def validate_panel(series, as_of):
    keys = set()
    for item in series:
        key = item["key"]
        if key in keys:
            raise ValueError(f"Duplicate series {key}")
        keys.add(key)
        if not item.get("research"):
            continue
        rows = item["observations"]
        require_history(item, rows)
        previous = ""
        for date, value in rows:
            period = dt.date.fromisoformat(date)
            step = {"A": 12, "Q": 3, "M": 1}[item["frequency"]]
            if not previous < date <= as_of or period.day != 1 or (period.month - 1) % step:
                raise ValueError(f"Invalid period {key} {date}")
            previous = date
            if not math.isfinite(value) or not item["min_value"] <= value <= item.get("max_value", math.inf):
                raise ValueError(f"Invalid value {key} {date}")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--seed", action="store_true", help="Compile the verified, dated seed; no network")
    p.add_argument("--as-of", default=dt.datetime.now(dt.timezone.utc).date().isoformat())
    args = p.parse_args()
    dt.date.fromisoformat(args.as_of)
    if args.seed:
        payload = read_json(SEED)
    else:
        key = os.environ.get("FRED_API_KEY", "").strip()
        if not key:
            p.error("FRED_API_KEY is required for an automated update; use --seed for local preview.")
        series = [fetch_series(spec, key, args.as_of) for spec in read_json(CONFIG)]
        payload = {"schema_version": 1, "mode": "api", "as_of": args.as_of, "series": series}
    validate_panel(payload["series"], payload["as_of"])
    payload["metrics"] = metrics(payload["series"])
    if args.seed:
        payload["metrics"]["payroll_change"] = payload["seed_payroll_change"]
    payload["plane"] = plane(payload["series"], payload["as_of"])
    payload["generated_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
    write_json(OUT, payload)
    write_json(PLANE_OUT, {"mode": payload["mode"], "generated_at": payload["generated_at"], **payload["plane"]})
    print(f"Published {len(payload['series'])} series; vintage {payload['as_of']} ({payload['mode']}); "
          f"plane {payload['plane']['summary']['with_data']}/{payload['plane']['summary']['nodes']} nodes with data")

if __name__ == "__main__":
    main()
