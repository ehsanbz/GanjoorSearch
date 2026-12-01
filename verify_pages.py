"""Verify the Pages search engine against manually checked Ganjoor examples."""

import json
from collections import Counter
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile

from export_pages import preprocess
from search import analyze_endings, normalize


ROOT = Path(__file__).resolve().parent


def load_poems(archive, paths):
    manifest = next(name for name in archive.namelist()
                    if name.endswith("/manifest.json") or name == "manifest.json")
    prefix = manifest.removesuffix("manifest.json")
    return {path: json.loads(archive.read(f"{prefix}poets{path}.json")) for path in paths}


def audit(poems, cases, analyzer=analyze_endings):
    totals = {}
    failures = []
    for path, labels in cases.items():
        poem = poems[path]
        verses, sections = poem["Verses"], poem["Sections"]
        for verse in verses:
            verse["words"] = normalize(verse["Text"]).split()
        primary = next(section for section in sections if section["SectionType"] == "WholePoem")
        observed = analyzer(verses, primary, sections)
        summary = totals.setdefault(primary["PoemFormat"], Counter())
        for order, expected in labels.items():
            predicted = list(observed.get(int(order), ("", "", ""))[:2])
            summary["verses"] += 1
            for prediction, label in zip(predicted, expected):
                summary["tp"] += bool(prediction and prediction == label)
                summary["fp"] += bool(prediction and prediction != label)
                summary["fn"] += bool(label and prediction != label)
            if predicted != expected:
                failures.append((path, order, expected, predicted))
    return totals, failures


if __name__ == "__main__":
    cases = json.loads((ROOT / "rhyme_cases.json").read_text(encoding="utf-8"))
    examples = ("/hafez/ghazal/sh1", "/hafez/ghazal/sh2", "/abolhasan/divan/ghazal/sh23",
                "/moulavi/masnavi/daftar1/sh1", "/khayyam/robaee/sh4", "/khayyam/robaee/sh6",
                "/khayyam/robaee/sh14", "/moulavi/masnavi/daftar1/sh3", "/moulavi/shams/robaeesh/sh755",
                "/abdullah/robaee/sh87", "/ahli/divan/ghazal/sh818")
    with ZipFile(sys.argv[1]) as archive:
        poems = load_poems(archive, dict.fromkeys([*cases, *examples]))
    totals, failures = audit(poems, cases)
    for form, counts in totals.items():
        print(f"{form}: {dict(counts)}", flush=True)
    if failures:
        raise AssertionError(ascii(failures))
    subprocess.run(["node", str(ROOT / "verify_pages.mjs")],
                   input=json.dumps([preprocess(poems[path]) for path in examples]), text=True, check=True)
