"""Explicitly prepare the real Argos English -> Vietnamese gloss model.

No runtime downloads occur in the application. The fixed upstream archive is
SHA-256 pinned; ZIP entries, size limits, metadata and license are verified
before installing the CPU model. This does not translate OCR sentences.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import tempfile
import urllib.request
import zipfile


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DIRECTORY = ROOT / "application-backend/.local-data/popup-translation"
MODEL_NAME = "argos-en_vi-1.9"
MODEL_URL = "https://data.argosopentech.com/argospm/v1/translate-en_vi-1_9.argosmodel"
FILENAME = "translate-en_vi-1_9.argosmodel"
EXPECTED_SHA256 = "86957101aa4099aa9a1a7492e41987d938d3cf0fdaf4fb684c0797a9d567dd16"
ARCHIVE_LIMIT = 128 * 1024 * 1024
EXTRACTED_LIMIT = 512 * 1024 * 1024
LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/"


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1048576), b""):
            digest.update(block)
    return digest.hexdigest()


def download(destination):
    temporary = destination.with_suffix(".partial")
    request = urllib.request.Request(MODEL_URL, headers={"User-Agent": "LinguaLive popup dictionary enrichment setup"})
    try:
        with urllib.request.urlopen(request, timeout=120) as response, temporary.open("wb") as output:
            if not response.geturl().startswith("https://"):
                raise RuntimeError("Model download redirected outside HTTPS")
            copied = 0
            for block in iter(lambda: response.read(1048576), b""):
                copied += len(block)
                if copied > ARCHIVE_LIMIT:
                    raise RuntimeError("Model archive exceeds 128 MiB")
                output.write(block)
        if sha256(temporary) != EXPECTED_SHA256:
            raise RuntimeError("Downloaded model SHA-256 differs from the reviewed source pin")
        temporary.chmod(0o600)
        temporary.replace(destination)
    finally:
        if temporary.exists():
            temporary.unlink()


def inspect_and_extract(archive, destination):
    if archive.stat().st_size > ARCHIVE_LIMIT or sha256(archive) != EXPECTED_SHA256:
        raise RuntimeError("Model archive SHA-256/size does not match the reviewed model")
    with zipfile.ZipFile(archive) as source:
        entries = source.infolist()
        if len(entries) > 500 or sum(entry.file_size for entry in entries) > EXTRACTED_LIMIT:
            raise RuntimeError("Model ZIP exceeds the file count/uncompressed size limit")
        names = set()
        for entry in entries:
            path = PurePosixPath(entry.filename)
            mode = entry.external_attr >> 16
            if (entry.filename in names or path.is_absolute() or ".." in path.parts
                    or "\\" in entry.filename or ":" in entry.filename or "\x00" in entry.filename
                    or stat.S_ISLNK(mode) or (stat.S_IFMT(mode) not in {0, stat.S_IFREG, stat.S_IFDIR})):
                raise RuntimeError("Unsafe or duplicate model ZIP entry")
            names.add(entry.filename)
        metadata_names = [entry.filename for entry in entries if PurePosixPath(entry.filename).name == "metadata.json"]
        if len(metadata_names) != 1:
            raise RuntimeError("Model ZIP must contain exactly one metadata.json")
        metadata_path = PurePosixPath(metadata_names[0])
        prefix = metadata_path.parent
        metadata_entry = source.getinfo(metadata_names[0])
        if metadata_entry.file_size > 65536:
            raise RuntimeError("Model metadata is unexpectedly large")
        metadata = json.loads(source.read(metadata_entry).decode("utf-8"))
        if (metadata.get("from_code") != "en" or metadata.get("to_code") != "vi"
                or str(metadata.get("package_version")) != "1.9"):
            raise RuntimeError("Archive metadata is not Argos en -> vi 1.9")
        # Only model/tokenizer/provenance assets are needed. Stanza sentence
        # splitting models are deliberately not installed for short glosses.
        selected = []
        readmes = []
        for entry in entries:
            path = PurePosixPath(entry.filename)
            if entry.is_dir() or not path.is_relative_to(prefix):
                continue
            relative = path.relative_to(prefix)
            filename = relative.name.lower()
            if relative.parts and (relative.parts[0] == "model" or filename in {"metadata.json", "sentencepiece.model"}
                                   or filename.startswith(("readme", "license", "licence", "copying"))):
                selected.append((entry, relative))
                if filename.startswith("readme"):
                    if entry.file_size > 1024 * 1024:
                        raise RuntimeError("Model README is unexpectedly large")
                    readmes.append(source.read(entry).decode("utf-8"))
        license_text = "\n".join(readmes).lower()
        if not (re.search(r"cc[- ]by[- ]4\.0", license_text) or "creativecommons.org/licenses/by/4.0" in license_text):
            raise RuntimeError("Reviewed CC BY 4.0 model license is missing from the model README")
        installed = []
        for entry, relative in selected:
            target = destination.joinpath(*relative.parts)
            if not target.resolve().is_relative_to(destination.resolve()):
                raise RuntimeError("Model ZIP path escapes installation directory")
            target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            with source.open(entry) as input_file, target.open("wb") as output:
                shutil.copyfileobj(input_file, output, length=1048576)
            target.chmod(0o600)
            installed.append(relative.as_posix())
        required = {"sentencepiece.model", "metadata.json", "model/model.bin", "model/config.json"}
        if not required.issubset(installed):
            raise RuntimeError("Archive is missing a required CTranslate2/SentencePiece model file")
    return metadata, {relative: sha256(destination / relative) for relative in sorted(installed)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--download", action="store_true", help="Download the fixed canonical model if absent")
    mode.add_argument("--offline", action="store_true", help="Verify/rebuild cached archive without network")
    parser.add_argument("--directory", type=Path, default=DEFAULT_DIRECTORY)
    parser.add_argument("--archive", type=Path, help="Import an already downloaded, exact SHA-pinned model")
    args = parser.parse_args()
    directory = args.directory.resolve()
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    downloads = directory / "downloads"
    downloads.mkdir(exist_ok=True, mode=0o700)
    archive = (args.archive or downloads / FILENAME).resolve()
    if not archive.is_file():
        if args.download and not args.archive:
            download(archive)
        else:
            raise RuntimeError("Pinned model archive is missing; run --download or supply --archive")
    with tempfile.TemporaryDirectory(prefix="prepare-popup-", dir=directory) as temporary:
        staging = Path(temporary) / "model"
        staging.mkdir(mode=0o700)
        metadata, files = inspect_and_extract(archive, staging)
        manifest = {"schema_version": 1, "model": MODEL_NAME, "prepared_at": datetime.now(timezone.utc).isoformat(),
                    "source_url": MODEL_URL, "archive_sha256": EXPECTED_SHA256,
                    "license": "CC-BY-4.0", "license_url": LICENSE_URL,
                    "attribution": "OPUS-MT by Jörg Tiedemann and Santhosh Thottingal; packaged as Argos Translate en_vi 1.9, CC BY 4.0. " + LICENSE_URL,
                    "target_prefix": metadata.get("target_prefix", ""), "runtime_files": files}
        target = directory / "model"
        previous = Path(temporary) / "previous"
        if target.exists():
            target.replace(previous)
        try:
            staging.replace(target)
            temporary_manifest = directory / "model.lock.json.partial"
            temporary_manifest.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            temporary_manifest.chmod(0o600)
            temporary_manifest.replace(directory / "model.lock.json")
        except Exception:
            if target.exists():
                shutil.rmtree(target)
            if previous.exists():
                previous.replace(target)
            raise
    print(json.dumps({"prepared": True, "model": MODEL_NAME, "offline_runtime": True,
                      "archive_sha256": EXPECTED_SHA256, "license": "CC-BY-4.0",
                      "runtime_files": len(files)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
