"""Export the Ganjoor snapshot as small, independently searchable Pages assets."""

import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import shutil
from zipfile import ZipFile

from search import ROOT, analyze_endings, normalize


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def preprocess(poem):
    sections = poem.get("Sections") or []
    primary = next((section for section in sections if section.get("SectionType") == "WholePoem"), {})
    metre = (poem.get("Metre") or {}).get("Rhythm") or ""
    verses = sorted(poem.get("Verses") or [], key=lambda verse: verse["VOrder"])
    for verse in verses:
        verse["words"] = normalize(verse.get("Text")).split()
    endings = analyze_endings(verses, primary)
    lines = []
    for verse in verses:
        if not verse["words"] or verse["Position"] == "Comment":
            continue
        rhyme, radif = endings.get(verse["VOrder"], ("", ""))
        suffix = normalize(primary.get("RhymeLetters")).replace(" ", "")
        radif_length = len(radif.replace(" ", ""))
        suffix = suffix[:-radif_length] if radif_length else suffix
        line = [verse.get("CoupletIndex"), verse["Text"]]
        if rhyme:
            line.extend([rhyme, radif, suffix])
        elif verse["Position"] == "Paragraph":
            line.append(None)
        lines.append(line)
    return [poem.get("FullTitle") or poem["Title"], poem["FullUrl"],
            primary.get("PoemFormat") or "", metre, lines]


def export(archive, output):
    output.mkdir(parents=True, exist_ok=True)
    for path in (ROOT / "web").iterdir():
        if path.is_file():
            shutil.copyfile(path, output / path.name)
    assets = output / "data"
    assets.mkdir(exist_ok=True)
    with ZipFile(archive) as source:
        names = source.namelist()
        manifest_name = next(name for name in names if name.endswith("/manifest.json") or name == "manifest.json")
        prefix = manifest_name.removesuffix("manifest.json")
        manifest = json.loads(source.read(manifest_name))
        poet_names = {poet["FullUrl"].strip("/"): poet["Nickname"] for poet in manifest["Poets"]}
        catalog = {}
        forms = Counter()
        count = 0
        batch = []
        size = 0
        active = None

        def flush():
            nonlocal size
            if not batch:
                return
            entry = catalog[active]
            name = f"{entry['id']}-{len(entry['files'])}.gz"
            (assets / name).write_bytes(gzip.compress(b"[" + b",".join(batch) + b"]", compresslevel=5, mtime=0))
            entry["files"].append(name)
            batch.clear()
            size = 0

        for name in sorted(names):
            if not name.startswith(prefix + "poets/") or not name.endswith(".json") or name.endswith(("/poet.json", "/_cat.json")):
                continue
            poem = json.loads(source.read(name))
            if "Verses" not in poem or not poem.get("FullUrl"):
                continue
            poet = poem["FullUrl"].split("/")[1]
            if poet != active:
                flush()
                active = poet
                catalog.setdefault(poet, {"id": len(catalog), "name": poet_names.get(poet, poet), "files": []})
            processed = preprocess(poem)
            encoded = json_bytes(processed)
            if size + len(encoded) > 400_000:
                flush()
            batch.append(encoded)
            size += len(encoded)
            forms[processed[2]] += 1
            count += 1
            if count % 20000 == 0:
                print(f"{count:,} poems exported", flush=True)
        flush()
        if count != manifest["PoemsCount"]:
            raise ValueError(f"Exported {count:,} poems, expected {manifest['PoemsCount']:,}")
        (assets / "catalog.json").write_bytes(json_bytes({
            "count": count, "generated": manifest["GeneratedAtUtc"],
            "poets": sorted(catalog.values(), key=lambda entry: (entry["name"] != "حافظ", entry["name"])),
            "forms": [form for form, _ in forms.most_common() if form],
        }))
        print(f"{count:,} poems exported to {output}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    export(args.archive, args.output)
