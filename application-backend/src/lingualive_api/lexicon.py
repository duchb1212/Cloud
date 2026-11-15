"""Offline dictionary lookup; OCR providers remain responsible only for text/boxes.

Dictionary records are built by tools/integration/prepare_lexicon.py from real
JMdict/CC-CEDICT releases. Missing data is an explicit service error, never a
fabricated definition or a successful ``not_found`` response.
"""
from __future__ import annotations

from copy import deepcopy
from contextlib import closing
from functools import lru_cache
from importlib.metadata import PackageNotFoundError, version
import json
from pathlib import Path
import re
import sqlite3
from threading import RLock

from .errors import ApiError
from .lexicon_readings import enrich_reading, chinese_pos, chinese_pos_ready, pinyin_with_tones
from .popup_translation import PopupTranslator
from .lexicon_examples import PopupExamples


class LexiconService:
    def __init__(self, directory=None):
        self.directory = Path(directory or Path(__file__).resolve().parents[2] / ".local-data/lexicon")
        self.path = self.directory / "dictionary.sqlite3"
        self._tokenizer = None
        self._dictionary = None
        self._lock = RLock()
        self.popup_translator = PopupTranslator(self.directory.parent / "popup-translation")
        self.popup_examples = PopupExamples(self.directory.parent / "popup-examples")

    def _unavailable(self):
        return ApiError(503, "FEATURE_NOT_CONFIGURED", "Chưa chuẩn bị dữ liệu từ điển thật. Chạy scripts/setup-local-lexicon trước khi tra từ.")

    def _connect(self):
        if not self.path.is_file():
            raise self._unavailable()
        try:
            connection = sqlite3.connect(self.path.resolve().as_uri() + "?mode=ro", uri=True)
            connection.row_factory = sqlite3.Row
            schema = connection.execute("SELECT value FROM metadata WHERE key='schema_version'").fetchone()
            if not schema or schema[0] != "1":
                connection.close()
                raise self._unavailable()
            return connection
        except sqlite3.Error:
            raise self._unavailable() from None

    def describe(self):
        """Non-secret readiness information. Does not download anything."""
        try:
            with closing(self._connect()) as connection:
                rows = connection.execute("SELECT language, count(*) AS entries FROM entries GROUP BY language").fetchall()
            tokenizer_ready = True
            try:
                tokenizer_ready = version("SudachiPy") == "0.6.10" and version("SudachiDict-core") == "20250129"
            except PackageNotFoundError:
                tokenizer_ready = False
            languages = [row["language"] for row in rows if row["language"] != "ja" or tokenizer_ready]
            return {"ready": bool(languages), "languages": languages,
                    "entries": {row["language"]: row["entries"] for row in rows}, "offline": True,
                    "japanese_tokenizer_ready": tokenizer_ready, "chinese_pos_ready": chinese_pos_ready(),
                    "vietnamese_glosses": self.popup_translator.describe(), "chinese_examples": self.popup_examples.describe()}
        except ApiError:
            return {"ready": False, "languages": [], "entries": {}, "offline": True}

    def _japanese_tokenizer(self):
        if self._tokenizer is None:
            try:
                # Keep this in sync with requirements-lexicon.lock. The older
                # dictionary binary format is deliberately paired with 0.6.x.
                if version("SudachiPy") != "0.6.10" or version("SudachiDict-core") != "20250129":
                    raise self._unavailable()
                from sudachipy import dictionary, tokenizer
                self._dictionary = dictionary.Dictionary(dict="core")
                self._tokenizer = self._dictionary.create(tokenizer.Tokenizer.SplitMode.B)
            except (ImportError, PackageNotFoundError, OSError, ValueError, RuntimeError):
                raise self._unavailable() from None
        return self._tokenizer

    @staticmethod
    def _unknown(surface, start):
        return {"surface": surface, "start": start, "end": start + len(surface),
                "lemma": None, "reading": None, "lemma_reading": None,
                "pos": ["unknown"], "inflection": None, "entry_id": None,
                "sense_id": None, "meanings": [], "usage_note": None,
                "examples": [], "source": None}

    @staticmethod
    def _append(tokens, token):
        if tokens and tokens[-1]["entry_id"] is None and token["entry_id"] is None:
            tokens[-1]["surface"] += token["surface"]
            tokens[-1]["end"] = token["end"]
        else:
            tokens.append(token)

    @staticmethod
    def _known(record, surface, start, reading=None, inflection=None):
        value = json.loads(record["payload"])
        value.update(surface=surface, start=start, end=start + len(surface), inflection=inflection)
        if reading:
            value["reading"] = {"kana": reading, "romaji": None, "pinyin": None}
        return value

    @staticmethod
    def _hiragana(text):
        return "".join(chr(ord(char) - 0x60) if "ァ" <= char <= "ヶ" else char for char in text)

    def _find(self, connection, language, form, reading=None):
        rows = connection.execute(
            "SELECT e.* FROM forms f JOIN entries e USING(entry_id) WHERE f.language=? AND f.form=? ORDER BY e.priority, e.entry_id LIMIT 40",
            (language, form),
        ).fetchall()
        if reading:
            kana = self._hiragana(reading)
            for row in rows:
                if json.loads(row["payload"])["lemma_reading"] == kana:
                    return row
        return rows[0] if rows else None

    def _ja(self, connection, text):
        tokenizer = self._japanese_tokenizer()
        # A complete dictionary expression should not be split into unrelated
        # morphemes (e.g. こんにちは). Inflected forms are handled below.
        whole = self._find(connection, "ja", text)
        if whole:
            return [self._known(whole, text, 0)]
        tokens, cursor = [], 0
        morphemes = list(tokenizer.tokenize(text))
        index = 0
        while index < len(morphemes):
            morpheme = morphemes[index]
            surface = morpheme.surface()
            start = text.find(surface, cursor)
            if not surface or start < cursor:
                raise ApiError(500, "PROVIDER_INVALID_RESPONSE", "Bộ tách từ trả offset không khớp văn bản gốc.")
            if start > cursor:
                self._append(tokens, self._unknown(text[cursor:start], cursor))
            lemma, reading = morpheme.dictionary_form(), self._hiragana(morpheme.reading_form())
            row = self._find(connection, "ja", lemma, reading)
            if row is None:
                row = self._find(connection, "ja", surface, reading)
            inflections = []
            parts = morpheme.part_of_speech()
            if row and surface != lemma and len(parts) > 5 and parts[5] != "*":
                inflections.append(parts[5])
            # Attach conjugation auxiliaries to a predicate so 食べました is a
            # single hover target for 食べる. No generated meaning is involved.
            if row and parts[0] in {"動詞", "形容詞", "形状詞"}:
                while index + 1 < len(morphemes):
                    following = morphemes[index + 1]
                    following_parts = following.part_of_speech()
                    next_surface = following.surface()
                    if following_parts[0] != "助動詞" or not text.startswith(next_surface, start + len(surface)):
                        break
                    surface += next_surface
                    reading += self._hiragana(following.reading_form())
                    inflections.append(following.dictionary_form())
                    index += 1
            token = self._known(row, surface, start, reading if reading and reading != "*" else None,
                                " / ".join(inflections) or None) if row else self._unknown(surface, start)
            self._append(tokens, token)
            cursor = start + len(surface)
            index += 1
        if cursor < len(text):
            self._append(tokens, self._unknown(text[cursor:], cursor))
        return tokens or [self._unknown(text, 0)]

    def _zh(self, connection, text):
        tokens, cursor = [], 0
        while cursor < len(text):
            # Dictionary maximum matching, preserving both original simplified
            # and traditional spelling. Whitespace/punctuation stay unknown.
            candidates = [text[cursor:cursor + length] for length in range(min(48, len(text) - cursor), 0, -1)]
            marks = ",".join("?" for _ in candidates)
            rows = connection.execute(
                "SELECT f.form,e.* FROM forms f JOIN entries e USING(entry_id) WHERE f.language='zh' AND f.form IN (" + marks + ") ORDER BY length(f.form) DESC,e.priority,e.entry_id LIMIT 1",
                candidates,
            ).fetchall()
            if rows:
                row = rows[0]
                token = self._known(row, row["form"], cursor)
            else:
                token = self._unknown(text[cursor], cursor)
            self._append(tokens, token)
            cursor = token["end"]
        return tokens

    def _enrich_tokens(self, language, text, tokens, *, full=False):
        tags = chinese_pos(text, tokens) if language == "zh" and chinese_pos_ready() else {}
        # Full paragraphs are tokenized immediately. Expensive word enrichment
        # is requested lazily by the popup, with at most three known tokens.
        remaining = 3 if full else 0
        for token in tokens:
            if token["entry_id"] is None:
                continue
            token["reading"] = enrich_reading(language, token["reading"])
            if language == "zh" and token.get("lemma_reading"):
                token["lemma_reading"] = pinyin_with_tones(token["lemma_reading"])
            notes = [token["usage_note"]] if token.get("usage_note") else []
            tag = tags.get((token["start"], token["end"]))
            if tag:
                token["pos"] = tag["pos"]
                notes.insert(0, tag["label"])
                token["source"]["attribution"] += " Từ loại ngữ cảnh: jieba 0.42.1 (MIT), https://github.com/fxsjy/jieba; không phải nhãn CC-CEDICT."
            if language == "ja" and token["examples"]:
                citations = re.findall(r"Ví dụ Tatoeba #[0-9]+ \(CC BY 2.0 FR\): https://tatoeba.org/en/sentences/show/[0-9]+", token.get("usage_note") or "")
                token["source"]["attribution"] += " " + " ; ".join(citations)
            if remaining:
                remaining -= 1
                if language == "zh":
                    examples, attribution = self.popup_examples.for_word(language, token["lemma"])
                    if not examples and token["surface"] != token["lemma"]:
                        examples, attribution = self.popup_examples.for_word(language, token["surface"])
                    token["examples"] = examples
                    if attribution:
                        notes.append(attribution)
                        if examples:
                            token["source"]["attribution"] += " " + attribution
                token["meanings"], translation_note = self.popup_translator.enrich(token["meanings"])
                if translation_note:
                    notes.append(translation_note)
                    token["source"]["attribution"] += " " + translation_note
                source_examples = token["examples"][:2]
                token["examples"] = list(source_examples)
                for example in source_examples:
                    if example.get("translation_language") != "en" or not example.get("translation"):
                        continue
                    translated, _ = self.popup_translator.enrich([{"language": "en", "text": example["translation"], "origin": "dictionary"}])
                    vietnamese = next((item["text"] for item in translated if item["language"] == "vi" and item["origin"] == "translation"), None)
                    if vietnamese:
                        token["examples"].append({"text": example["text"], "translation": vietnamese,
                                                  "translation_language": "vi", "origin": "generated"})
                if any(item["origin"] == "generated" for item in token["examples"]):
                    token["source"]["attribution"] += " Bản dịch ví dụ bằng máy: OPUS-MT, Jörg Tiedemann và Santhosh Thottingal; Argos en→vi 1.9, CC BY 4.0. https://github.com/Helsinki-NLP/Opus-MT"
            token["usage_note"] = "\n".join(dict.fromkeys(notes)) or None
        return tokens

    def lookup(self, body, actor=None, *, enrich=None):
        language, text = body.get("language"), body.get("text")
        if language not in {"ja", "zh"}:
            raise ApiError(400, "UNSUPPORTED_LANGUAGE", "Từ điển hỗ trợ tiếng Nhật và tiếng Trung.")
        if not isinstance(text, str) or not 1 <= len(text) <= 2000:
            raise ApiError(400, "VALIDATION_ERROR", "Văn bản tra từ cần có từ 1 đến 2000 ký tự.")
        # Cache only dictionary work, never session authorization or user data.
        try:
            with self._lock:
                revision = (self.path.stat().st_mtime_ns if self.path.is_file() else 0,
                            self.popup_translator.revision(), self.popup_examples.revision(), chinese_pos_ready())
                result = self._lookup_cached(language, text, revision, "result_id" not in body if enrich is None else enrich)
            return deepcopy(result)
        except sqlite3.Error:
            raise self._unavailable() from None

    @lru_cache(maxsize=128)
    def _lookup_cached(self, language, text, revision, enrich):
        with closing(self._connect()) as connection:
            if not connection.execute("SELECT 1 FROM entries WHERE language=? LIMIT 1", (language,)).fetchone():
                raise self._unavailable()
            tokens = self._ja(connection, text) if language == "ja" else self._zh(connection, text)
        tokens = self._enrich_tokens(language, text, tokens, full=enrich)
        known = sum(token["entry_id"] is not None for token in tokens)
        status = "found" if known == len(tokens) else "partial" if known else "not_found"
        return {"status": status, "language": language, "text": text,
                "offset_unit": "unicode_code_point", "normalization": "none", "tokens": tokens}

    def resolve_entry(self, language, entry_id, sense_id):
        """Resolve server-owned lexical content before persisting vocabulary.

        The sense ID fingerprints the dictionary sense group; meaning changes
        invalidate a previous selection instead of silently substituting it.
        Never trust definitions supplied by a browser.
        """
        if language not in {"ja", "zh"}:
            raise ApiError(400, "UNSUPPORTED_LANGUAGE", "Ngôn ngữ chưa được hỗ trợ.")
        try:
            with closing(self._connect()) as connection:
                row = connection.execute("SELECT * FROM entries WHERE language=? AND entry_id=?", (language, entry_id)).fetchone()
            if row:
                value = json.loads(row["payload"])
                if value["sense_id"] == sense_id:
                    token = {**value, "surface": value["lemma"], "start": 0, "end": len(value["lemma"]), "inflection": None}
                    return self._enrich_tokens(language, token["surface"], [token], full=True)[0]
        except sqlite3.Error:
            raise self._unavailable() from None
        raise ApiError(404, "WORD_NOT_FOUND", "Mục từ/nghĩa không còn trong phiên bản từ điển hiện tại. Hãy tra lại trước khi lưu.")
