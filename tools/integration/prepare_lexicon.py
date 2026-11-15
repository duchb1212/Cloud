"""Prepare licensed, real JA/ZH dictionaries once; runtime lookup is offline.

Use --download for the initial canonical releases, --offline to verify/rebuild
cached bytes, or --jmdict/--cedict to import files downloaded manually. A saved
SHA-256 manifest pins subsequent builds. --refresh is an explicit data update,
not a silent fallback from a failed download or a failed lookup.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import gzip
import hashlib
from importlib.metadata import PackageNotFoundError, version
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import tempfile
import urllib.request
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DIRECTORY = ROOT / "application-backend/.local-data/lexicon"
SOURCES = {
    "ja": {
        "name": "JMdict",
        # The ftp hostname currently presents a certificate for www.edrdg.org.
        # Use the official HTTPS www host; never disable TLS verification.
        "url": "https://www.edrdg.org/pub/Nihongo/JMdict_e_examp.gz",
        "filename": "JMdict_e_examp.gz",
        "documentation": "https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project",
        "license_url": "https://www.edrdg.org/edrdg/licence.html",
        "license": "CC-BY-SA-4.0",
        "attribution": "JMdict © James William Breen and the Electronic Dictionary Research and Development Group; CC BY-SA 4.0. https://www.edrdg.org/edrdg/licence.html",
        "examples_source": {
            "name": "Tatoeba / Tanaka Corpus example sentences distributed with JMdict",
            "documentation": "https://www.edrdg.org/wiki/Tanaka_Corpus.html",
            "license": "CC-BY-2.0-FR",
            "license_url": "https://creativecommons.org/licenses/by/2.0/fr/",
            "attribution": "Example sentences and English translations © Tatoeba contributors, via the Tanaka Corpus/JMdict; CC BY 2.0 FR. Contributor attribution is available through each linked Tatoeba sentence page. https://tatoeba.org/en/terms_of_use https://creativecommons.org/licenses/by/2.0/fr/",
        },
    },
    "zh": {
        "name": "CC-CEDICT",
        "url": "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz",
        "filename": "cedict_1_0_ts_utf-8_mdbg.txt.gz",
        "documentation": "https://cc-cedict.org/editor/editor.php?handler=Download",
        "license_url": "https://creativecommons.org/licenses/by-sa/4.0/",
        "license": "CC-BY-SA-4.0",
        "attribution": "CC-CEDICT © MDBG and CC-CEDICT contributors, based on CEDICT by Paul Andrew Denisowski; CC BY-SA 4.0. https://cc-cedict.org/editor/editor.php?handler=Download",
    },
}


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1048576), b""):
            digest.update(block)
    return digest.hexdigest()


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def identity(value):
    return hashlib.sha256(compact(value).encode()).hexdigest()[:24]


def source_for(language, revision):
    source = SOURCES[language]
    return {"provider": source["name"], "attribution": source["attribution"], "revision": revision}


def pos_value(value):
    """Map declared JMdict POS only, never infer Chinese POS from English gloss."""
    value = value.lower()
    if value.startswith("noun"):
        return "noun"
    if "verb" in value and "adverb" not in value:
        return "verb"
    if "adjectival nouns" in value or "na-adjective" in value:
        return "adjective_na"
    if "i-adjective" in value or value.startswith("adjective (keiyoushi)"):
        return "adjective_i"
    for label in ["adverb", "particle", "pronoun", "determiner", "conjunction", "interjection", "expression"]:
        if value.startswith(label) or (label == "expression" and value.startswith("expressions")):
            return label
    return "unknown"


def insert_entry(connection, language, entry_id, lemma, reading, meanings, pos, notes, forms, revision, priority=10, examples=None):
    meanings = list(dict.fromkeys(text.strip() for text in meanings if text.strip()))
    if not meanings:
        return False
    # A sense group deliberately keeps dictionary polysemy together. Its ID is
    # content addressed so saving an older selection never changes its meaning.
    sense_id = entry_id + ":senses:" + identity(meanings)
    payload = {"lemma": lemma, "reading": reading,
               "lemma_reading": reading["kana"] if language == "ja" else reading["pinyin"],
               "pos": list(dict.fromkeys(pos)) or ["unknown"], "entry_id": entry_id,
               "sense_id": sense_id,
               "meanings": [{"language": "en", "text": text[:2000], "origin": "dictionary"} for text in meanings],
               "usage_note": "; ".join(dict.fromkeys(notes)) or None,
               "examples": list(examples or []), "source": source_for(language, revision)}
    if payload["examples"] and language == "ja":
        payload["source"]["attribution"] += " " + SOURCES["ja"]["examples_source"]["attribution"]
    connection.execute("INSERT INTO entries(entry_id,language,priority,payload) VALUES(?,?,?,?)", (entry_id, language, priority, compact(payload)))
    connection.executemany("INSERT OR IGNORE INTO forms(language,form,entry_id) VALUES(?,?,?)", [(language, form, entry_id) for form in set(forms) if form])
    return True


def jmdict_examples(sense):
    """Read upstream sentence pairs, retaining their separate license/links.

    Legacy JMdict's ``example`` element contains the Tatoeba Japanese sentence
    ID, the term used in the sentence, and explicitly language-tagged sentences.
    Use only identifiable Tatoeba pairs. No generated, translated, or fabricated
    fallback is substituted when upstream lacks an example.
    """
    values = []
    for element in sense.findall("example"):
        source = element.find("ex_srce")
        if source is None or source.attrib.get("exsrc_type") != "tat":
            continue
        sentence_id = (source.text or "").strip()
        if not sentence_id.isdecimal():
            continue
        sentences = {}
        for sentence in element.findall("ex_sent"):
            language = sentence.attrib.get("{http://www.w3.org/XML/1998/namespace}lang", "eng")
            text = "".join(sentence.itertext()).strip()
            if language in {"jpn", "eng"} and 1 <= len(text) <= 2000:
                sentences.setdefault(language, text)
        if "jpn" not in sentences or "eng" not in sentences:
            continue
        example = {"text": sentences["jpn"], "translation": sentences["eng"],
                   "translation_language": "en", "origin": "dictionary"}
        attribution = "Ví dụ Tatoeba #" + sentence_id + " (CC BY 2.0 FR): https://tatoeba.org/en/sentences/show/" + sentence_id
        values.append((example, attribution))
    return values


def import_jmdict(connection, path, revision):
    count = 0
    with gzip.open(path, "rb") as stream:
        iterator = ET.iterparse(stream, events=("start", "end"))
        _, root = next(iterator)
        for event, entry in iterator:
            if event != "end" or entry.tag != "entry":
                continue
            sequence = entry.findtext("ent_seq")
            kanji = [(element.findtext("keb"), bool(element.findall("ke_pri"))) for element in entry.findall("k_ele")]
            for reading_element in entry.findall("r_ele"):
                kana = reading_element.findtext("reb")
                if not kana:
                    continue
                restrictions = [element.text for element in reading_element.findall("re_restr")]
                no_kanji = reading_element.find("re_nokanji") is not None
                eligible = [(text, priority) for text, priority in kanji if text and (not restrictions or text in restrictions)]
                if no_kanji or not eligible:
                    eligible = [(kana, False)]
                for lemma, common in eligible:
                    meanings, pos, notes, inherited_pos, examples = [], [], [], [], []
                    for sense in entry.findall("sense"):
                        declared = [element.text for element in sense.findall("pos") if element.text]
                        if declared:
                            inherited_pos = declared
                        allowed_kanji = [element.text for element in sense.findall("stagk")]
                        allowed_reading = [element.text for element in sense.findall("stagr")]
                        if (allowed_kanji and lemma not in allowed_kanji) or (allowed_reading and kana not in allowed_reading):
                            continue
                        glosses = [element.text for element in sense.findall("gloss") if element.text and element.attrib.get("{http://www.w3.org/XML/1998/namespace}lang", "eng") == "eng"]
                        if glosses:
                            meanings.append("; ".join(glosses))
                        pos.extend(pos_value(value) for value in inherited_pos)
                        notes.extend(element.text for tag in ["s_inf", "misc", "field", "dial"] for element in sense.findall(tag) if element.text)
                        for example, attribution in jmdict_examples(sense):
                            if len(examples) < 3 and example not in examples:
                                examples.append(example)
                                notes.append(attribution)
                    entry_id = "jmdict:" + sequence + ":" + identity([lemma, kana])
                    if insert_entry(connection, "ja", entry_id, lemma,
                                    {"kana": kana, "romaji": None, "pinyin": None}, meanings, pos, notes,
                                    [lemma, kana], revision, 0 if common or reading_element.findall("re_pri") else 10,
                                    examples=examples):
                        count += 1
            root.remove(entry)
            entry.clear()
    return count


CEDICT = re.compile(r"^(\S+) (\S+) \[([^]]+)\] /(.+)/$")


def import_cedict(connection, path, revision):
    count = 0
    with gzip.open(path, "rt", encoding="utf-8-sig") as stream:
        for line in stream:
            match = CEDICT.match(line.rstrip("\r\n"))
            if not match:
                continue
            traditional, simplified, pinyin, gloss = match.groups()
            # CC-CEDICT v1 does not publish POS labels. Unknown is truthful;
            # definitions and numbered pinyin are retained verbatim.
            entry_id = "cedict:" + identity([traditional, simplified, pinyin])
            if connection.execute("SELECT 1 FROM entries WHERE entry_id=?", (entry_id,)).fetchone():
                continue
            notes = [] if traditional == simplified else ["Traditional: " + traditional]
            if insert_entry(connection, "zh", entry_id, simplified,
                            {"kana": None, "romaji": None, "pinyin": pinyin}, gloss.split("/"), ["unknown"], notes,
                            [simplified, traditional], revision):
                count += 1
    return count


def download(url, destination):
    partial = destination.with_suffix(destination.suffix + ".partial")
    request = urllib.request.Request(url, headers={"User-Agent": "LinguaLive dictionary setup (licensed dataset download)"})
    try:
        with urllib.request.urlopen(request, timeout=120) as response, partial.open("wb") as output:
            copied = 0
            for block in iter(lambda: response.read(1048576), b""):
                copied += len(block)
                if copied > 100 * 1024 * 1024:
                    raise RuntimeError("Dictionary download exceeds the 100 MiB source limit")
                output.write(block)
        with gzip.open(partial, "rb") as stream:
            if not stream.read(16):
                raise RuntimeError("Empty dictionary archive")
        partial.replace(destination)
    finally:
        if partial.exists():
            partial.unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--download", action="store_true", help="Download missing canonical releases, pin their SHA-256")
    mode.add_argument("--offline", action="store_true", help="Verify pinned sources and rebuild without network")
    mode.add_argument("--refresh", action="store_true", help="Explicitly update canonical source releases and their SHA pins")
    parser.add_argument("--directory", type=Path, default=DEFAULT_DIRECTORY)
    parser.add_argument("--jmdict", type=Path, help="Import an existing real JMdict_e_examp.gz (legacy JMdict_e.gz is also supported)")
    parser.add_argument("--cedict", type=Path, help="Import an existing real CC-CEDICT v1 gzip")
    args = parser.parse_args()
    directory = args.directory.resolve()
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    sources_directory = directory / "sources"
    sources_directory.mkdir(exist_ok=True, mode=0o700)
    manifest_path = directory / "sources.lock.json"
    previous = json.loads(manifest_path.read_text()) if manifest_path.is_file() else {}
    manifest = {"schema_version": 1, "prepared_at": datetime.now(timezone.utc).isoformat(), "sources": {}}
    for language, configured_source in SOURCES.items():
        source = configured_source
        # Keep already pinned legacy archives usable in --offline mode. Only
        # an explicit --refresh upgrades a pinned source to the example edition;
        # the old source bytes are not deleted or silently reinterpreted.
        existing = previous.get("sources", {}).get(language)
        supplied = args.jmdict if language == "ja" else args.cedict
        if language == "ja" and existing and not args.refresh and not supplied:
            if existing.get("filename") in {"JMdict_e.gz", "JMdict_e_examp.gz"}:
                source = {**configured_source, **existing}
        destination = sources_directory / source["filename"]
        if supplied and supplied.resolve() != destination:
            if args.offline:
                raise RuntimeError("--offline cannot replace pinned source files")
            shutil.copyfile(supplied, destination)
        elif args.refresh or (not destination.is_file() and args.download):
            download(source["url"], destination)
        if not destination.is_file():
            raise RuntimeError("Missing " + source["filename"] + "; run --download or supply its real release archive")
        checksum = sha256(destination)
        if existing and checksum != existing["sha256"] and not (args.refresh or supplied):
            raise RuntimeError("Pinned source checksum mismatch for " + language + "; no lookup data was replaced")
        if args.offline and not existing:
            raise RuntimeError("No checksum pin exists for " + language + "; perform an explicit source import first")
        manifest["sources"][language] = {**source, "sha256": checksum, "size_bytes": destination.stat().st_size}
    descriptor, temporary_name = tempfile.mkstemp(prefix="dictionary-", suffix=".sqlite3", dir=directory)
    os.close(descriptor)
    temporary = Path(temporary_name)
    try:
        connection = sqlite3.connect(temporary)
        connection.executescript("""
          CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
          CREATE TABLE entries(entry_id TEXT PRIMARY KEY,language TEXT NOT NULL,priority INTEGER NOT NULL,payload TEXT NOT NULL);
          CREATE TABLE forms(language TEXT NOT NULL,form TEXT NOT NULL,entry_id TEXT NOT NULL,PRIMARY KEY(language,form,entry_id)) WITHOUT ROWID;
          CREATE INDEX entry_language ON entries(language);
        """)
        connection.execute("INSERT INTO metadata VALUES('schema_version','1')")
        counts = {}
        for language, importer in [("ja", import_jmdict), ("zh", import_cedict)]:
            source = manifest["sources"][language]
            counts[language] = importer(connection, sources_directory / source["filename"], "sha256:" + source["sha256"])
            if counts[language] < 50000:
                raise RuntimeError("Dictionary seems incomplete: " + language)
        connection.execute("INSERT INTO metadata VALUES('sources',?)", (compact(manifest["sources"]),))
        connection.commit()
        if connection.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise RuntimeError("Dictionary index failed integrity check")
        connection.close()
        manifest["entries"] = counts
        manifest["database_sha256"] = sha256(temporary)
        try:
            manifest["tokenizer"] = {package: version(package) for package in ["SudachiPy", "SudachiDict-core"]}
        except PackageNotFoundError:
            manifest["tokenizer"] = None
        # All source/license links travel with the derived index. Updating data
        # must preserve attribution and the upstream share-alike conditions.
        notice = "# Dictionary sources\n\nThe SQLite index is derived dictionary data under CC BY-SA 4.0. Application code is licensed separately.\n\n"
        for source in manifest["sources"].values():
            notice += source["attribution"] + "\n\nDocumentation: " + source["documentation"] + "\n\n"
            if source.get("examples_source"):
                examples_source = source["examples_source"]
                notice += examples_source["attribution"] + "\n\nDocumentation: " + examples_source["documentation"] + "\n\n"
        (directory / "NOTICE.md").write_text(notice, encoding="utf-8")
        temporary.replace(directory / "dictionary.sqlite3")
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(json.dumps({"status": "REAL_LEXICON_READY", "entries": counts, "dictionary": str(directory / "dictionary.sqlite3"),
                          "tokenizer_installed": manifest["tokenizer"] is not None, "offline": bool(args.offline)}, ensure_ascii=False))
    finally:
        if temporary.exists():
            temporary.unlink()


if __name__ == "__main__":
    main()
