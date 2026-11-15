"""Offline, attributed Chinese usage examples from the real Tatoeba corpus.

This is a supplementary corpus, not a CC-CEDICT example field. No sentence or
translation is generated here. Original English translations are retained.
"""
from __future__ import annotations

from contextlib import closing
from copy import deepcopy
from functools import lru_cache
from pathlib import Path
import sqlite3
from threading import RLock
from time import monotonic


ARCHIVE_SHA256 = "d606361aa7312dcdfb15ef4fc51cb1e7ed8bc2dc608a7b192626cd36e8403106"
SOURCE_URL = "https://www.manythings.org/anki/"
LICENSE = "CC-BY-2.0-FR"


class PopupExamples:
    def __init__(self, directory=None):
        self.directory = Path(directory or Path(__file__).resolve().parents[2] / ".local-data/popup-examples")
        self.path = self.directory / "examples.sqlite3"
        self._lock = RLock()

    def revision(self):
        try:
            return ARCHIVE_SHA256 + ":" + str(self.path.stat().st_mtime_ns)
        except OSError:
            return "not_ready"

    def _connect(self):
        if not self.path.is_file():
            raise OSError("Chinese example corpus has not been prepared")
        connection = sqlite3.connect(self.path.resolve().as_uri() + "?mode=ro", uri=True, timeout=0.1)
        try:
            metadata = dict(connection.execute("SELECT key,value FROM metadata"))
            if (metadata.get("schema_version") != "1" or metadata.get("archive_sha256") != ARCHIVE_SHA256
                    or metadata.get("license") != LICENSE):
                raise ValueError("Chinese example corpus metadata does not match its pinned source")
            connection.row_factory = sqlite3.Row
            return connection
        except Exception:
            connection.close()
            raise

    def describe(self):
        try:
            with closing(self._connect()) as connection:
                count = connection.execute("SELECT count(*) FROM examples").fetchone()[0]
            return {"ready": count > 0, "offline": True, "language": "zh", "provider": "Tatoeba / ManyThings",
                    "examples": count, "license": LICENSE, "revision": ARCHIVE_SHA256}
        except (OSError, ValueError, sqlite3.Error):
            return {"ready": False, "offline": True, "language": "zh", "provider": "Tatoeba / ManyThings", "examples": 0}

    def for_word(self, language, lemma):
        if language != "zh" or not isinstance(lemma, str) or not 1 <= len(lemma) <= 48:
            return [], None
        try:
            with self._lock:
                examples, attribution = self._cached(lemma, self.revision())
            return deepcopy(examples), attribution
        except (OSError, ValueError, sqlite3.Error):
            return [], "Kho ví dụ tiếng Trung có nguồn chưa sẵn sàng; không tự tạo câu ví dụ."

    @lru_cache(maxsize=512)
    def _cached(self, lemma, revision):
        with closing(self._connect()) as connection:
            deadline = monotonic() + 0.1
            connection.set_progress_handler(lambda: int(monotonic() >= deadline), 1000)
            # Select the rarest character as the indexed anchor, then check the
            # whole literal substring. SQL wildcard/search syntax is never used.
            characters = sorted(set(lemma))
            placeholders = ",".join("?" for _ in characters)
            anchor = connection.execute("SELECT character FROM character_counts WHERE character IN (" + placeholders + ") ORDER BY occurrences,character LIMIT 1", characters).fetchone()
            if anchor is None:
                return [], "Chưa có câu ví dụ Tatoeba phù hợp với mục từ này."
            rows = connection.execute(
                "SELECT e.* FROM example_characters c JOIN examples e ON e.id=c.example_id "
                "WHERE c.character=? AND instr(e.chinese,?)>0 ORDER BY length(e.chinese),e.id LIMIT 12",
                (anchor[0], lemma),
            ).fetchall()
        examples, citations, seen = [], [], set()
        for row in rows:
            if row["chinese"] in seen:
                continue
            seen.add(row["chinese"])
            examples.append({"text": row["chinese"], "translation": row["english"],
                             "translation_language": "en", "origin": "dictionary"})
            citations.append(row["attribution"] + " | https://tatoeba.org/en/sentences/show/" + row["chinese_id"]
                             + " | https://tatoeba.org/en/sentences/show/" + row["english_id"])
            if len(examples) == 2:
                break
        if not examples:
            return [], "Chưa có câu ví dụ Tatoeba phù hợp với mục từ này."
        return examples, ("Ví dụ từ Tatoeba, tuyển chọn bởi ManyThings; CC BY 2.0 FR. "
                          + SOURCE_URL + " " + " ; ".join(citations))
