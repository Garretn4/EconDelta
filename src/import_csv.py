"""Import a reviewed directory of FRED CSV exports into the offline seed only."""
import argparse
import csv
import datetime
from pathlib import Path
from src import collect


def parse(spec, path, vintage):
    code = spec["id"]
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.DictReader(stream)
        if rows.fieldnames != ["observation_date", code]:
            raise ValueError(f"Unexpected columns for {code}")
        obs = collect.normalize(
            dict(date=row["observation_date"], value=row[code])
            for row in rows if row["observation_date"] >= "1990-01-01"
        )
    return dict(**spec, observations=obs, vintage=vintage,
                source_url="https://fred.stlouisfed.org/series/"+code,
                history_source_url="https://fred.stlouisfed.org/graph/fredgraph.csv?id="+code,
                sha256=collect.checksum(obs), hash_scope="normalized observations")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("vintage", type=datetime.date.fromisoformat)
    args = parser.parse_args()
    vintage = args.vintage.isoformat()
    seed = collect.read_json(collect.SEED)
    if vintage < seed["as_of"]:
        parser.error("CSV retrieval cannot predate this seed")
    series = [x for x in seed["series"] if not x.get("research")]
    for spec in collect.read_json(collect.CONFIG):
        if spec.get("research"):
            series.append(parse(spec, args.directory / (spec["id"]+".csv"), vintage))
    collect.validate_panel(series, vintage)
    collect.write_json(collect.SEED, dict(seed, as_of=vintage, series=series))
