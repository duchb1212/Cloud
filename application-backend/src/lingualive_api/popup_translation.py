"""Bounded offline machine translation of *English dictionary glosses* only.

Canonical English meanings and sense IDs stay owned by the dictionary. These
Vietnamese additions are marked ``origin=translation`` and never replace them.
No runtime network call, sentence generation, cloud credential, or OCR sentence
translation is performed here. Prepare the licensed model explicitly first.
"""
from __future__ import annotations

from collections import OrderedDict
from contextlib import closing
from copy import deepcopy
import hashlib
from importlib.metadata import PackageNotFoundError, version
import json
import os
from pathlib import Path
import sqlite3
from threading import RLock
import time


MODEL_NAME = "argos-en_vi-1.9"
MODEL_VERSION = "1.9"
MODEL_ARCHIVE_SHA256 = "86957101aa4099aa9a1a7492e41987d938d3cf0fdaf4fb684c0797a9d567dd16"
ENGINE_VERSION = "4.6.0"
TOKENIZER_VERSION = "0.2.1"
CACHE_ALGORITHM = "gloss-v2-decode-pieces"
MAX_MEANINGS = 6
MAX_GLOSS_CHARACTERS = 360
MAX_INPUT_TOKENS = 192
MAX_OUTPUT_TOKENS = 192
CACHE_LIMIT = 5000


def _sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1048576), b""):
            digest.update(block)
    return digest.hexdigest()


class PopupTranslator:
    """Optional English -> Vietnamese enrichment; unavailable is explicit.

    ``enrich(meanings)`` returns ``(meanings_with_vi, usage_note)``. It copies its
    input and keeps every original item. It does not mutate IDs or dictionary
    metadata. Call from the existing lexicon worker/thread, not an event loop.
    """

    def __init__(self, directory=None):
        self.directory = Path(directory or Path(__file__).resolve().parents[2] / ".local-data/popup-translation")
        self._lock = RLock()
        self._engine = None
        self._tokenizer = None
        self._manifest = None
        self._checked_stamp = None
        self._failure = "model_not_prepared"
        self._memory = OrderedDict()

    def revision(self):
        """Cheap lookup-cache identity; preparing assets invalidates old results."""
        path = self.directory / "model.lock.json"
        try:
            return MODEL_ARCHIVE_SHA256 + ":" + CACHE_ALGORITHM + ":" + str(path.stat().st_mtime_ns)
        except OSError:
            return "not_ready"

    def _ensure_model(self):
        manifest_path = self.directory / "model.lock.json"
        stamp = manifest_path.stat().st_mtime_ns if manifest_path.is_file() else 0
        if self._checked_stamp == stamp:
            return self._engine is not None
        self._checked_stamp = stamp
        self._engine = self._tokenizer = self._manifest = None
        self._memory.clear()
        try:
            if not stamp:
                self._failure = "model_not_prepared"
                return False
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            if (manifest.get("schema_version") != 1
                    or manifest.get("model") != MODEL_NAME
                    or manifest.get("archive_sha256") != MODEL_ARCHIVE_SHA256
                    or manifest.get("license") != "CC-BY-4.0"):
                self._failure = "model_manifest_invalid"
                return False
            if version("ctranslate2") != ENGINE_VERSION or version("sentencepiece") != TOKENIZER_VERSION:
                self._failure = "dependency_version_mismatch"
                return False
            model_directory = self.directory / "model"
            files = manifest.get("runtime_files")
            if not isinstance(files, dict) or not files:
                self._failure = "model_manifest_invalid"
                return False
            for relative, checksum in files.items():
                path = model_directory / relative
                if path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(model_directory.resolve()):
                    self._failure = "model_file_missing"
                    return False
                if _sha256(path) != checksum:
                    self._failure = "model_checksum_mismatch"
                    return False
            import ctranslate2
            import sentencepiece
            self._tokenizer = sentencepiece.SentencePieceProcessor(model_file=str(model_directory / "sentencepiece.model"))
            self._engine = ctranslate2.Translator(str(model_directory / "model"), device="cpu", compute_type="int8",
                                                   inter_threads=1, intra_threads=2, max_queued_batches=1)
            self._manifest = manifest
            self._failure = None
            return True
        except (ImportError, PackageNotFoundError):
            self._failure = "dependency_missing"
        except (OSError, ValueError, RuntimeError, TypeError):
            self._failure = "model_invalid"
        self._engine = self._tokenizer = None
        return False

    def describe(self):
        """Load/verify once and expose non-secret provenance and readiness."""
        with self._lock:
            ready = self._ensure_model()
            return {"ready": ready, "offline": True, "provider": "Argos Translate / CTranslate2",
                    "model": MODEL_NAME, "model_version": MODEL_VERSION, "from_language": "en",
                    "to_language": "vi", "machine_translated": True,
                    "reason": self._failure, "license": "CC-BY-4.0"}

    def _cache(self):
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        path = self.directory / "gloss-cache.sqlite3"
        if path.is_symlink():
            raise OSError("Translation cache cannot be a symbolic link")
        descriptor = os.open(path, os.O_CREAT | os.O_RDWR, 0o600)
        os.close(descriptor)
        path.chmod(0o600)
        connection = sqlite3.connect(path, timeout=2)
        connection.execute("CREATE TABLE IF NOT EXISTS glosses (cache_key TEXT PRIMARY KEY, english TEXT NOT NULL, vietnamese TEXT NOT NULL, touched INTEGER NOT NULL)")
        return connection

    @staticmethod
    def _key(text):
        return hashlib.sha256((MODEL_ARCHIVE_SHA256 + "\0" + CACHE_ALGORITHM + "\0" + text).encode("utf-8")).hexdigest()

    def _decode(self, pieces):
        # Match Argos' SentencePieceTokenizer: decode byte-fallback pieces first,
        # then remove the U+2581 word-boundary marker left by this model. Literal
        # underscores belong to user/dictionary text and must remain untouched.
        return self._tokenizer.decode_pieces(pieces).replace("▁", " ").strip()

    def _remember(self, text, translated):
        self._memory[text] = translated
        self._memory.move_to_end(text)
        if len(self._memory) > 1024:
            self._memory.popitem(last=False)

    def _translate(self, texts):
        values, missing = {}, []
        with closing(self._cache()) as connection:
            for text in texts:
                if text in self._memory:
                    values[text] = self._memory[text]
                    continue
                row = connection.execute("SELECT vietnamese FROM glosses WHERE cache_key=? AND english=?", (self._key(text), text)).fetchone()
                if row:
                    values[text] = row[0]
                    self._remember(text, row[0])
                else:
                    missing.append(text)
            if missing:
                encoded = [self._tokenizer.encode(text, out_type=str) for text in missing]
                eligible = [(text, pieces) for text, pieces in zip(missing, encoded) if 0 < len(pieces) <= MAX_INPUT_TOKENS]
                if eligible:
                    prefix = self._manifest.get("target_prefix") or None
                    results = self._engine.translate_batch(
                        [pieces for _, pieces in eligible],
                        target_prefix=[[prefix]] * len(eligible) if prefix else None,
                        beam_size=2, num_hypotheses=1, length_penalty=0.2,
                        max_input_length=MAX_INPUT_TOKENS, max_decoding_length=MAX_OUTPUT_TOKENS,
                        replace_unknowns=True, max_batch_size=MAX_MEANINGS,
                    )
                    for (text, _), result in zip(eligible, results):
                        translated = self._decode(result.hypotheses[0])
                        if prefix and translated.startswith(prefix):
                            translated = translated[len(prefix):].strip()
                        if translated and len(translated) <= 2000 and "\x00" not in translated:
                            values[text] = translated
                            self._remember(text, translated)
                            connection.execute("INSERT OR REPLACE INTO glosses VALUES(?,?,?,?)", (self._key(text), text, translated, time.time_ns()))
                    count = connection.execute("SELECT count(*) FROM glosses").fetchone()[0]
                    if count > CACHE_LIMIT:
                        connection.execute("DELETE FROM glosses WHERE cache_key IN (SELECT cache_key FROM glosses ORDER BY touched ASC LIMIT ?)", (count - CACHE_LIMIT,))
                    connection.commit()
        return values

    def enrich(self, meanings):
        result = deepcopy(meanings)
        if not isinstance(result, list):
            return result, "Chưa bổ sung nghĩa Việt: dữ liệu nghĩa gốc không hợp lệ."
        if any(item.get("language") == "vi" for item in result if isinstance(item, dict)):
            return result, None
        english = list(dict.fromkeys(item["text"].strip() for item in result if isinstance(item, dict)
                                    and item.get("language") == "en" and isinstance(item.get("text"), str)
                                    and 1 <= len(item["text"].strip()) <= MAX_GLOSS_CHARACTERS))[:MAX_MEANINGS]
        if not english:
            return result, None
        with self._lock:
            if not self._ensure_model():
                return result, "Chưa có bản dịch nghĩa Việt: bộ dịch offline chưa sẵn sàng; nghĩa tiếng Anh gốc vẫn được giữ."
            try:
                translated = self._translate(english)
            except (OSError, sqlite3.Error, RuntimeError, ValueError, TypeError):
                return result, "Dịch nghĩa Việt tạm không khả dụng; nghĩa tiếng Anh gốc vẫn được giữ."
        seen = set()
        for text in english:
            value = translated.get(text)
            if value and value not in seen:
                result.append({"language": "vi", "text": value, "origin": "translation"})
                seen.add(value)
        note = ("Nghĩa Việt là bản dịch máy từ nghĩa tiếng Anh bằng OPUS-MT (Jörg Tiedemann, Santhosh Thottingal), "
                "gói Argos en→vi 1.9, CC BY 4.0; tham khảo nghĩa gốc khi có khác biệt. "
                "https://github.com/Helsinki-NLP/Opus-MT") if seen else "Chưa có bản dịch nghĩa Việt phù hợp; nghĩa tiếng Anh gốc vẫn được giữ."
        if len(english) < sum(isinstance(item, dict) and item.get("language") == "en" for item in result):
            note += " Chỉ dịch tối đa 6 nghĩa ngắn cho mỗi mục từ."
        return result, note
