"""Prepare SHA-pinned, attributed Tatoeba Chinese-English example pairs.

Source column order: English TAB Chinese TAB per-sentence attribution.
Only this explicit setup command accesses HTTPS; application lookup is offline.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import sqlite3
import stat
import tempfile
import urllib.request
import zipfile


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DIRECTORY = ROOT / "application-backend/.local-data/popup-examples"
URL = "https://www.manythings.org/anki/cmn-eng.zip"
EXPECTED_SHA256 = "d606361aa7312dcdfb15ef4fc51cb1e7ed8bc2dc608a7b192626cd36e8403106"
ARCHIVE_LIMIT = 50 * 1024 * 1024
EXTRACTED_LIMIT = 100 * 1024 * 1024
LICENSE = "CC-BY-2.0-FR"


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1048576), b""):
            digest.update(block)
    return digest.hexdigest()


def download(destination):
    temporary = destination.with_suffix(".partial")
    try:
        request = urllib.request.Request(URL, headers={"User-Agent": "LinguaLive attributed corpus preparation"})
        with urllib.request.urlopen(request, timeout=120) as source, temporary.open("wb") as output:
            if not source.geturl().startswith("https://"):
                raise RuntimeError("Example corpus download redirected outside HTTPS")
            copied = 0
            for block in iter(lambda: source.read(1048576), b""):
                copied += len(block)
                if copied > ARCHIVE_LIMIT:
                    raise RuntimeError("Example corpus archive exceeds 50 MiB")
                output.write(block)
        if sha256(temporary) != EXPECTED_SHA256:
            raise RuntimeError("Example corpus SHA-256 differs from the reviewed source")
        temporary.chmod(0o600)
        temporary.replace(destination)
    finally:
        if temporary.exists():
            temporary.unlink()


def han(character):
    number = ord(character)
    return 0x3400 <= number <= 0x9fff or 0xf900 <= number <= 0xfaff or 0x20000 <= number <= 0x3134f


def import_corpus(archive, database):
    if archive.stat().st_size > ARCHIVE_LIMIT or sha256(archive) != EXPECTED_SHA256:
        raise RuntimeError("Example corpus archive SHA-256/size does not match its reviewed pin")
    connection = sqlite3.connect(database)
    try:
        connection.executescript(
            "CREATE TABLE metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL);"
            "CREATE TABLE examples (id INTEGER PRIMARY KEY,english TEXT NOT NULL,chinese TEXT NOT NULL,attribution TEXT NOT NULL,english_id TEXT NOT NULL,chinese_id TEXT NOT NULL);"
            "CREATE TABLE example_characters (character TEXT NOT NULL,example_id INTEGER NOT NULL,PRIMARY KEY(character,example_id)) WITHOUT ROWID;"
            "CREATE TABLE character_counts (character TEXT PRIMARY KEY,occurrences INTEGER NOT NULL);"
        )
        with zipfile.ZipFile(archive) as source:
            entries = source.infolist()
            if len(entries) > 20 or sum(entry.file_size for entry in entries) > EXTRACTED_LIMIT:
                raise RuntimeError("Example corpus ZIP exceeds its file count/uncompressed limit")
            names = set()
            for entry in entries:
                path = PurePosixPath(entry.filename)
                mode = entry.external_attr >> 16
                if (entry.filename in names or path.is_absolute() or ".." in path.parts or "\\" in entry.filename
                        or ":" in entry.filename or "\x00" in entry.filename or stat.S_ISLNK(mode)
                        or stat.S_IFMT(mode) not in {0, stat.S_IFREG, stat.S_IFDIR}):
                    raise RuntimeError("Unsafe or duplicate example corpus ZIP entry")
                names.add(entry.filename)
            corpus = [entry for entry in entries if PurePosixPath(entry.filename).name == "cmn.txt"]
            about = [entry for entry in entries if PurePosixPath(entry.filename).name.lower() in {"_about.txt", "readme.txt", "readme.md"}]
            if len(corpus) != 1 or not about:
                raise RuntimeError("Example archive is missing cmn.txt or its attribution/license README")
            licenses = []
            for entry in about:
                if entry.file_size > 1024 * 1024:
                    raise RuntimeError("Example archive README is unexpectedly large")
                licenses.append(source.read(entry).decode("utf-8-sig"))
            license_text = "\n".join(licenses)
            if not ("tatoeba" in license_text.lower() and ("creativecommons.org/licenses/by/2.0" in license_text.lower()
                    or re.search(r"cc[- ]by\s+2\.0", license_text, flags=re.I))):
                raise RuntimeError("Expected Tatoeba CC BY 2.0 FR license is absent from corpus README")
            count = 0
            with source.open(corpus[0]) as raw, io.TextIOWrapper(raw, encoding="utf-8-sig") as stream:
                for line in stream:
                    columns = line.rstrip("\r\n").split("\t")
                    if len(columns) != 3:
                        raise RuntimeError("Example corpus row must have English, Chinese and attribution columns")
                    english, chinese, attribution = columns
                    ids = re.findall(r"#(\d+)\s*\([^)]+\)", attribution)
                    if len(ids) != 2 or not re.search(r"cc[- ]by\s+2\.0", attribution, flags=re.I):
                        raise RuntimeError("Example row lacks complete per-sentence CC BY attribution")
                    # Long corpus sentences are not useful in a compact popup.
                    # These filters omit entries; they never rewrite sentences.
                    if not 1 <= len(english) <= 500 or not 1 <= len(chinese) <= 180 or not any(han(character) for character in chinese):
                        continue
                    count += 1
                    connection.execute("INSERT INTO examples VALUES(?,?,?,?,?,?)", (count, english, chinese, attribution, ids[0], ids[1]))
                    connection.executemany("INSERT INTO example_characters VALUES(?,?)", [(character, count) for character in sorted(set(chinese)) if han(character)])
                    if count > 100000:
                        raise RuntimeError("Example corpus exceeds 100,000 pairs")
            if count == 0:
                raise RuntimeError("No valid real Chinese-English example pairs were imported")
        connection.execute("INSERT INTO character_counts SELECT character,count(*) FROM example_characters GROUP BY character")
        metadata = {"schema_version": "1", "archive_sha256": EXPECTED_SHA256, "license": LICENSE,
                    "source_url": URL, "source_readme": license_text,
                    "prepared_at": datetime.now(timezone.utc).isoformat()}
        connection.executemany("INSERT INTO metadata VALUES(?,?)", metadata.items())
        connection.commit()
        connection.execute("ANALYZE")
        connection.commit()
        return count
    finally:
        connection.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--download", action="store_true", help="Download the reviewed canonical corpus if absent")
    mode.add_argument("--offline", action="store_true", help="Verify/build cached archive without network")
    parser.add_argument("--directory", type=Path, default=DEFAULT_DIRECTORY)
    parser.add_argument("--archive", type=Path)
    args = parser.parse_args()
    directory = args.directory.resolve()
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    downloads = directory / "downloads"
    downloads.mkdir(exist_ok=True, mode=0o700)
    archive = (args.archive or downloads / "cmn-eng.zip").resolve()
    if not archive.is_file():
        if args.download and not args.archive:
            download(archive)
        else:
            raise RuntimeError("Pinned example archive is missing; run --download or supply --archive")
    with tempfile.TemporaryDirectory(prefix="prepare-examples-", dir=directory) as temporary:
        database = Path(temporary) / "examples.sqlite3"
        count = import_corpus(archive, database)
        database.chmod(0o600)
        database.replace(directory / "examples.sqlite3")
        manifest = {"schema_version": 1, "source": "Tatoeba / ManyThings", "language": "zh",
                    "source_url": URL, "archive_sha256": EXPECTED_SHA256, "license": LICENSE,
                    "examples": count, "database_sha256": sha256(directory / "examples.sqlite3")}
        manifest_path = directory / "sources.lock.json"
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        manifest_path.chmod(0o600)
    print(json.dumps({"prepared": True, "examples": count, "language": "zh", "license": LICENSE,
                      "archive_sha256": EXPECTED_SHA256, "offline_runtime": True}))


if __name__ == "__main__":
    main()
