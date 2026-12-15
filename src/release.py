"""Build a fresh static release from an explicit file list."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ("index.html", "app.js", "research.js", "style.css",
          "data/latest.json", "data/plane.json")
BLOCKED = {
    "email": r"[\w.+-]+@[\w.-]+\.[a-z]{2,}",
    "home directory": r"(?:[a-z]:[\\/]+users[\\/]+|/(?:users|home)/)[^/\\\s]+",
    "key material": r"-----BEGIN [A-Z ]*PRIVATE KEY|github_pat_|gh[pousr]_[a-z0-9]{20,}|sk-[a-z0-9_-]{20,}",
    "credential parameter": r"(?:api[_-]?key|access_token|password|secret)[\"']?\s*[:=]\s*[\"']?[^\s\"']+",
}


def validate(path, data):
    text = data.decode("utf-8")
    for label, pattern in BLOCKED.items():
        if re.search(pattern, text, re.IGNORECASE):
            raise ValueError(f"Unexpected {label} in {path}")


def package(site, destination):
    if site.is_symlink():
        raise ValueError("Unexpected site link")
    destination.mkdir(exist_ok=False)
    for name in PUBLIC:
        source = site / name
        if source.is_symlink() or source.parent.is_symlink() or not source.is_file():
            raise ValueError(f"Invalid release file {name}")
        data = source.read_bytes()
        validate(name, data)
        target = destination / name
        target.parent.mkdir(exist_ok=True)
        target.write_bytes(data)


if __name__ == "__main__":
    package(ROOT / "site", ROOT / "_release")
