"""Local full-text search for Ganjoor's static data export."""

import argparse
from collections import Counter
from contextlib import closing
import json
from pathlib import Path
import re
import sqlite3
import sys
import tempfile
import unicodedata
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parent
DATABASE = ROOT / "ganjoor.sqlite"
LETTERS = str.maketrans({"ي": "ی", "ى": "ی", "ك": "ک", "ۀ": "ه", "ة": "ه", "ـ": "", "\u200c": "", "\u200d": ""})
MONORHYME = {"Ghazal", "Ghaside", "Ghete", "Robaee", "Dobeyti"}
SCOPES = {"text": "body", "end": "body", "radif": "radif", "rhyme": "rhyme", "rhyme-or-radif": "{rhyme radif}"}


def normalize(value):
    value = unicodedata.normalize("NFKC", value or "").translate(LETTERS)
    return " ".join(re.findall(r"[^\W_]+", "".join(
        char for char in value.casefold() if not unicodedata.category(char).startswith("M")
    )))


def split_ending(words, size, suffix):
    if len(words) <= size or not "".join(words).endswith(suffix):
        return None
    before = words[:-size] if size else words
    radif = tuple(words[-size:]) if size else ()
    tail = "".join(radif)
    if len(tail) >= len(suffix):
        return None
    rhyme_suffix = suffix[:-len(tail)] if tail else suffix
    return (before[-1], radif, rhyme_suffix) if before[-1].endswith(rhyme_suffix) else None


def analyze_masnavi(verses, sections):
    suffixes = {section["Index"]: normalize(section.get("RhymeLetters")).replace(" ", "")
                for section in sections if section.get("SectionType") == "Couplet"}
    pairs = {}
    for verse in verses:
        section = verse.get("SectionIndex2")
        if section in suffixes and verse["Position"] in {"Right", "Left"} and verse["words"]:
            pairs.setdefault(section, []).append(verse)
    endings = {}
    for section, pair in pairs.items():
        suffix = suffixes[section]
        if not suffix or len(pair) != 2 or {verse["Position"] for verse in pair} != {"Right", "Left"}:
            continue
        first, second = pair
        for size in range(min(len(first["words"]), len(second["words"])) - 1, -1, -1):
            left = split_ending(first["words"], size, suffix)
            right = split_ending(second["words"], size, suffix)
            if left and right and left[0] != right[0] and left[1] == right[1]:
                for verse, (word, radif, rhyme_suffix) in zip(pair, (left, right)):
                    endings[verse["VOrder"]] = word, " ".join(radif), rhyme_suffix
                break
    return endings


def analyze_endings(verses, section, sections=()):
    """Return rhyme words and inferred radif for supported monorhyme sections."""
    if section.get("PoemFormat") == "Masnavi":
        return analyze_masnavi(verses, sections)
    suffix = normalize(section.get("RhymeLetters")).replace(" ", "")
    if not suffix or section.get("PoemFormat") not in MONORHYME:
        return {}
    left = [verse for verse in verses if verse["Position"] == "Left" and verse["words"]]
    if len(left) < 2:
        return {}

    # A radif must follow distinct rhyme words and fit most second hemistichs.
    for size in range(min(len(verse["words"]) for verse in left) - 1, -1, -1):
        candidates = [candidate for verse in left if (candidate := split_ending(verse["words"], size, suffix))]
        for radif, count in Counter(radif for _, radif, _ in candidates).most_common():
            distinct = {word for word, ending, _ in candidates if ending == radif}
            if count * 2 <= len(left) or len(distinct) < 2:
                continue
            opening = left[0].get("CoupletIndex")
            return {
                verse["VOrder"]: (match[0], " ".join(radif), match[2])
                for verse in verses
                if (verse["Position"] == "Left" or
                    (verse["Position"] == "Right" and opening is not None
                     and verse.get("CoupletIndex") == opening and section["PoemFormat"] != "Ghete"))
                and (match := split_ending(verse["words"], size, suffix)) and match[1] == radif
            }
    return {}


SCHEMA = """
CREATE TABLE poems(
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL,
    poet TEXT NOT NULL, form TEXT NOT NULL, metre TEXT NOT NULL,
    poet_key TEXT NOT NULL, metre_key TEXT NOT NULL
);
CREATE TABLE lines(
    id INTEGER PRIMARY KEY, poem INTEGER NOT NULL, verse INTEGER NOT NULL,
    couplet INTEGER, original TEXT NOT NULL, position TEXT NOT NULL,
    rhyme_word TEXT NOT NULL, radif_text TEXT NOT NULL
);
CREATE INDEX lines_couplet ON lines(poem, couplet, verse);
CREATE VIRTUAL TABLE words USING fts5(body, rhyme, radif, tokenize='unicode61 remove_diacritics 0');
CREATE TABLE source(generated TEXT NOT NULL, expected INTEGER NOT NULL);
"""


def import_poem(db, poem, poets):
    verses = sorted(poem.get("Verses") or [], key=lambda verse: verse["VOrder"])
    sections = poem.get("Sections") or []
    primary = next((section for section in sections if section.get("SectionType") == "WholePoem"), {})
    poet = poets.get(poem["FullUrl"].split("/")[1], "")
    form = primary.get("PoemFormat") or ""
    metre = (poem.get("Metre") or {}).get("Rhythm") or ""
    db.execute("INSERT INTO poems VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (
        poem["Id"], poem.get("FullTitle") or poem["Title"], poem["FullUrl"],
        poet, form, metre, normalize(poet), normalize(metre),
    ))
    for verse in verses:
        verse["words"] = normalize(verse.get("Text")).split()
    endings = analyze_endings(verses, primary, sections)
    for verse in verses:
        if not verse["words"] or verse["Position"] == "Comment":
            continue
        rhyme, radif, _ = endings.get(verse["VOrder"], ("", "", ""))
        row = db.execute("INSERT INTO lines(poem, verse, couplet, original, position, rhyme_word, radif_text) VALUES (?, ?, ?, ?, ?, ?, ?)", (
            poem["Id"], verse["VOrder"], verse.get("CoupletIndex"), verse["Text"], verse["Position"], rhyme, radif,
        ))
        body = " ".join(verse["words"])
        db.execute("INSERT INTO words(rowid, body, rhyme, radif) VALUES (?, ?, ?, ?)", (
            row.lastrowid, body, rhyme, radif,
        ))


def build(archive, database):
    with tempfile.NamedTemporaryFile(dir=database.parent, prefix=database.name + "-", suffix=".building",
                                     delete=False) as handle:
        temporary = Path(handle.name)
    try:
        with ZipFile(archive) as source, closing(sqlite3.connect(temporary)) as db:
            db.executescript(SCHEMA)
            manifest_name = next(name for name in source.namelist() if name.endswith("/manifest.json") or name == "manifest.json")
            prefix = manifest_name.removesuffix("manifest.json")
            manifest = json.loads(source.read(manifest_name))
            poets = {poet["FullUrl"].strip("/"): poet["Nickname"] for poet in manifest["Poets"]}
            db.execute("INSERT INTO source VALUES (?, ?)", (manifest["GeneratedAtUtc"], manifest["PoemsCount"]))
            count = 0
            for name in source.namelist():
                if not name.startswith(prefix + "poets/") or not name.endswith(".json") or name.endswith(("/poet.json", "/_cat.json")):
                    continue
                poem = json.loads(source.read(name))
                if "Verses" not in poem or not poem.get("FullUrl"):
                    continue
                import_poem(db, poem, poets)
                count += 1
                if count % 10000 == 0:
                    print(f"{count:,} poems indexed", flush=True)
            if count != manifest["PoemsCount"]:
                raise ValueError(f"Indexed {count:,} poems, expected {manifest['PoemsCount']:,}")
            db.execute("INSERT INTO words(words) VALUES ('optimize')")
            db.commit()
        temporary.replace(database)
        print(f"{count:,} poems indexed in {database}", flush=True)
    finally:
        temporary.unlink(missing_ok=True)


def search(db, query, scope, mode, poet="", form="", metre="", limit=20, offset=0, distance=3):
    normalized = normalize(query)
    tokens = normalized.split()
    if not tokens or len(tokens) > 40 or len(normalized) > 500:
        raise ValueError("Enter a query of 1–40 words and at most 500 characters.")
    if scope == "end" and mode != "phrase":
        raise ValueError("End-of-line searches use exact phrases.")
    terms = [f'"{token}"' for token in tokens]
    operator = " OR " if mode == "any" else " AND "
    expression = operator.join(terms)
    if mode == "phrase":
        expression = f'"{normalized}"'
    if mode == "near":
        if len(tokens) < 2 or not 0 <= distance <= 100:
            raise ValueError("Proximity search requires at least two words and a distance of 0–100.")
        expression = f"NEAR({' '.join(terms)}, {distance})"
    match = f"{SCOPES[scope]} : ({expression})"
    clauses = ["words MATCH ?"]
    params = [match]
    if scope == "end":
        clauses.append("lines.position IN ('Right', 'Left', 'CenteredVerse1', 'CenteredVerse2') "
                       "AND (words.body = ? OR words.body LIKE ?)")
        params.extend([normalized, "% " + normalized])
    if poet:
        clauses.append("poems.poet_key = ?")
        params.append(normalize(poet))
    if form:
        clauses.append("poems.form = ? COLLATE NOCASE")
        params.append(form)
    if metre:
        clauses.append("instr(poems.metre_key, ?) > 0")
        params.append(normalize(metre))
    db.row_factory = sqlite3.Row
    results = db.execute(f"""
        SELECT poems.id AS poem, title, url, poet, form, metre,
               lines.couplet, lines.verse, original, rhyme_word, radif_text
        FROM words JOIN lines ON lines.id = words.rowid JOIN poems ON poems.id = lines.poem
        WHERE {" AND ".join(clauses)}
        ORDER BY rank, words.rowid LIMIT ? OFFSET ?
    """, [*params, limit, offset]).fetchall()
    for row in results:
        result = dict(row)
        result["url"] = "https://ganjoor.net" + result["url"]
        result["context"] = [
            dict(line) for line in db.execute(
                "SELECT verse, original FROM lines WHERE poem = ? AND couplet = ? ORDER BY verse",
                (row["poem"], row["couplet"]),
            )
        ] or [{"verse": row["verse"], "original": row["original"]}]
        yield result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=DATABASE)
    commands = parser.add_subparsers(dest="command", required=True)
    importer = commands.add_parser("build", help="Build an index from a Ganjoor data ZIP")
    importer.add_argument("archive", type=Path)
    finder = commands.add_parser("find", help="Search the local index")
    finder.add_argument("query")
    finder.add_argument("--scope", choices=SCOPES, default="text")
    finder.add_argument("--mode", choices=["phrase", "all", "any", "near"], default="phrase")
    finder.add_argument("--distance", type=int, default=3, help="Maximum intervening tokens in proximity mode")
    finder.add_argument("--poet", default="")
    finder.add_argument("--form", default="")
    finder.add_argument("--metre", default="")
    finder.add_argument("--limit", type=int, default=20)
    finder.add_argument("--offset", type=int, default=0)
    finder.add_argument("--json", action="store_true")
    args = parser.parse_args()
    try:
        if args.command == "build":
            build(args.archive, args.db)
            return
        if args.limit not in range(1, 201) or args.offset < 0:
            raise ValueError("Use a limit of 1–200 and a non-negative offset.")
        if not args.db.is_file():
            raise ValueError(f"Build the index first: {args.db}")
        with closing(sqlite3.connect(args.db.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            results = list(search(db, args.query, args.scope, args.mode, args.poet, args.form,
                                  args.metre, args.limit, args.offset, args.distance))
        if args.json:
            print(json.dumps(results, ensure_ascii=False, indent=2))
            return
        for result in results:
            print(result["title"])
            for line in result["context"]:
                marker = "›" if line["verse"] == result["verse"] else " "
                print(f"{marker} {line['original']}")
            if args.scope in {"radif", "rhyme", "rhyme-or-radif"}:
                print(f"قافیهٔ استنباطی {result['rhyme_word'] or '—'} | ردیف استنباطی {result['radif_text'] or '—'}")
            print(result["url"], end="\n\n")
        if not results:
            print("نتیجه‌ای پیدا نشد.")
    except (ValueError, OSError, StopIteration, sqlite3.Error) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
