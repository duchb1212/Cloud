"""Reading display and explicitly attributed Chinese contextual word classes.

This module never reads kanji/hanzi aloud by guessing: romanization is derived
only from an existing dictionary/tokenizer reading. Chinese POS is a separate
jieba inference, not a field supplied by CC-CEDICT. Public token offsets remain
Unicode code points into the unchanged input string.
"""
from __future__ import annotations

from functools import lru_cache
from importlib.metadata import PackageNotFoundError, version
import re
from pathlib import Path
from threading import RLock
import unicodedata

from .errors import ApiError


_KANA = dict(zip(
    "あいうえおかきくけこがぎぐげござじずぜぞさしすせそたちつてとだぢづでど"
    "なにぬねのはひふへほばびぶべぼぱぴぷぺぽまみむめもやゆよらりるれろわゐゑをんゔ",
    "a i u e o ka ki ku ke ko ga gi gu ge go za ji zu ze zo sa shi su se so "
    "ta chi tsu te to da ji zu de do na ni nu ne no ha hi fu he ho ba bi bu be bo "
    "pa pi pu pe po ma mi mu me mo ya yu yo ra ri ru re ro wa wi we o n vu".split(),
))
_DIGRAPHS = {
    "きゃ": "kya", "きゅ": "kyu", "きょ": "kyo", "ぎゃ": "gya", "ぎゅ": "gyu", "ぎょ": "gyo",
    "しゃ": "sha", "しゅ": "shu", "しょ": "sho", "じゃ": "ja", "じゅ": "ju", "じょ": "jo",
    "ちゃ": "cha", "ちゅ": "chu", "ちょ": "cho", "ぢゃ": "ja", "ぢゅ": "ju", "ぢょ": "jo",
    "にゃ": "nya", "にゅ": "nyu", "にょ": "nyo", "ひゃ": "hya", "ひゅ": "hyu", "ひょ": "hyo",
    "びゃ": "bya", "びゅ": "byu", "びょ": "byo", "ぴゃ": "pya", "ぴゅ": "pyu", "ぴょ": "pyo",
    "みゃ": "mya", "みゅ": "myu", "みょ": "myo", "りゃ": "rya", "りゅ": "ryu", "りょ": "ryo",
    "いぇ": "ye", "うぃ": "wi", "うぇ": "we", "うぉ": "wo", "ゔぁ": "va", "ゔぃ": "vi",
    "ゔぇ": "ve", "ゔぉ": "vo", "ゔゅ": "vyu", "ふぁ": "fa", "ふぃ": "fi", "ふぇ": "fe", "ふぉ": "fo",
    "ふゅ": "fyu", "しぇ": "she", "じぇ": "je", "ちぇ": "che", "てぃ": "ti", "てゅ": "tyu",
    "でぃ": "di", "でゅ": "dyu", "とぅ": "tu", "どぅ": "du", "つぁ": "tsa", "つぃ": "tsi",
    "つぇ": "tse", "つぉ": "tso", "くぁ": "kwa", "くぃ": "kwi", "くぇ": "kwe", "くぉ": "kwo",
    "ぐぁ": "gwa", "ぐぃ": "gwi", "ぐぇ": "gwe", "ぐぉ": "gwo",
}
_VOWELS = "aeiou"


def kana_to_romaji(reading: str) -> str | None:
    """Conservative Hepburn of kana, keeping long vowels written out.

    For example シンヨウ -> shin'you, マッチャ -> matcha, コーヒー -> koohii.
    Unsupported symbols/standalone small kana return None instead of a partly
    transliterated result. Particle pronunciation must come from the supplied
    reading; this function does not infer it from spelling or sentence syntax.
    """
    text = unicodedata.normalize("NFKC", reading)
    text = "".join(chr(ord(char) - 0x60) if "ァ" <= char <= "ヶ" else char for char in text)
    pieces: list[str] = []
    cursor = 0
    double = False
    while cursor < len(text):
        char = text[cursor]
        if char == "っ":
            if double or cursor + 1 == len(text):
                return None
            double = True
            cursor += 1
            continue
        if char == "ー":
            if double or not pieces or pieces[-1][-1:] not in _VOWELS:
                return None
            pieces.append(pieces[-1][-1])
            cursor += 1
            continue
        pair = text[cursor:cursor + 2]
        syllable = _DIGRAPHS.get(pair)
        width = 2 if syllable is not None else 1
        syllable = syllable or _KANA.get(char)
        if syllable is None:
            if char.isspace() or char in "・･":
                if double:
                    return None
                pieces.append(" ")
                cursor += 1
                continue
            return None
        if double:
            if syllable.startswith("ch"):
                pieces.append("t")
            elif syllable[0] in "kstphbgzjdfv":
                pieces.append(syllable[0])
            else:
                return None
            double = False
        if pieces and pieces[-1] == "n" and syllable[0] in "aeiouy":
            pieces.append("'")
        pieces.append(syllable)
        cursor += width
    return "".join(pieces).strip() or None


_PINYIN_TONE = {
    "a": "āáǎà", "e": "ēéěè", "i": "īíǐì", "o": "ōóǒò", "u": "ūúǔù", "ü": "ǖǘǚǜ",
}
_NUMBERED_SYLLABLE = re.compile(r"([A-Za-züÜêÊ:]+)([0-5])")


def pinyin_with_tones(reading: str) -> str:
    """Display CC-CEDICT numbered pinyin with standard tone-mark placement.

    Neutral tone 0/5 loses the number. Preserve separators and non-syllabic
    dictionary annotations; this is spelling conversion, never tone sandhi.
    """
    def replace(match):
        original, number = match.groups()
        syllable = original.replace("u:", "ü").replace("U:", "Ü").replace("v", "ü").replace("V", "Ü")
        tone = int(number)
        if tone in {0, 5}:
            return syllable
        lower = syllable.lower()
        # a/e take precedence; ou marks o; otherwise mark the final vowel.
        target = lower.find("a")
        if target < 0:
            target = lower.find("e")
        if target < 0 and "ou" in lower:
            target = lower.find("o")
        if target < 0:
            target = next((index for index in range(len(lower) - 1, -1, -1) if lower[index] in _PINYIN_TONE), -1)
        if target < 0:
            # Syllabic m/n/ng use a combining tone; rare labels such as "xx1"
            # remain unchanged rather than being presented as valid pinyin.
            if lower in {"m", "n", "ng", "ê"}:
                combining = ("\u0304", "\u0301", "\u030c", "\u0300")[tone - 1]
                return unicodedata.normalize("NFC", syllable[0] + combining + syllable[1:])
            return match.group(0)
        mark = _PINYIN_TONE[lower[target]][tone - 1]
        if syllable[target].isupper():
            mark = mark.upper()
        return syllable[:target] + mark + syllable[target + 1:]
    return _NUMBERED_SYLLABLE.sub(replace, reading)


def enrich_reading(language: str, reading: dict | None) -> dict | None:
    """Return only the three existing contract Reading keys; don't mutate input."""
    if reading is None:
        return None
    result = {key: reading.get(key) for key in ("kana", "romaji", "pinyin")}
    if language == "ja" and isinstance(result["kana"], str) and result["kana"]:
        result["romaji"] = kana_to_romaji(result["kana"])
    elif language == "zh" and isinstance(result["pinyin"], str):
        result["pinyin"] = pinyin_with_tones(result["pinyin"])
    return result


_POS_LOCK = RLock()


@lru_cache(maxsize=1)
def _chinese_tagger():
    try:
        if version("jieba") != "0.42.1":
            raise ImportError("unsupported jieba release")
        import jieba
        from jieba.posseg import POSTokenizer
        tokenizer = jieba.Tokenizer()
        cache_directory = Path(__file__).resolve().parents[2] / ".local-data/lexicon/jieba"
        if cache_directory.is_symlink():
            raise OSError("Private jieba cache must not be a symlink")
        cache_directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        tokenizer.tmp_dir = str(cache_directory)
        tokenizer.cache_file = "lingualive-jieba-0.42.1.cache"
        tagger = POSTokenizer(tokenizer)
        tagger.initialize()
        return tagger
    except (ImportError, PackageNotFoundError, OSError, ValueError):
        raise ApiError(503, "FEATURE_NOT_CONFIGURED", "Chưa có bộ gán từ loại tiếng Trung. Cài requirements-popup.lock để chuẩn bị dữ liệu popup.") from None


def chinese_pos_ready() -> bool:
    """Check package identity without loading a model or writing its cache."""
    try:
        return version("jieba") == "0.42.1"
    except PackageNotFoundError:
        return False


def _pos_details(tag: str) -> dict | None:
    if tag.startswith("n"):
        pos, label = "noun", "danh từ"
    elif tag in {"v", "vd", "vn", "vg", "vi", "vl", "vshi", "vyou", "vf", "vx"}:
        pos, label = "verb", "động từ"
    elif tag.startswith("r"):
        pos, label = "pronoun", "đại từ"
    elif tag in {"d", "dg"}:
        pos, label = "adverb", "phó từ"
    elif tag in {"c", "cc"}:
        pos, label = "conjunction", "liên từ"
    elif tag in {"e", "o"}:
        pos, label = "interjection", "thán từ" if tag == "e" else "từ tượng thanh"
    elif tag.startswith("u") or tag in {"y", "z"}:
        # z is a descriptive/state word, not a particle; keep it unmapped.
        pos, label = ("unknown", "từ chỉ trạng thái") if tag == "z" else ("particle", "trợ từ")
    elif tag in {"i", "l"}:
        pos, label = "expression", "thành ngữ" if tag == "i" else "cụm cố định"
    elif tag in {"a", "ad", "an", "ag", "al", "b"}:
        pos, label = "unknown", "tính từ" if tag != "b" else "từ phân biệt"
    elif tag in {"p", "pba", "pbei"}:
        pos, label = "unknown", "giới từ"
    elif tag.startswith("q"):
        pos, label = "unknown", "lượng từ"
    elif tag == "m":
        pos, label = "unknown", "số từ"
    elif tag == "t":
        pos, label = "noun", "từ chỉ thời gian"
    elif tag in {"s", "f"}:
        pos, label = "noun", "từ chỉ nơi chốn" if tag == "s" else "từ chỉ phương vị"
    else:
        return None
    return {"pos": [pos], "raw_tag": tag,
            "label": f"Từ loại theo ngữ cảnh: {label} (jieba 0.42.1: {tag}; gán tự động, không phải nhãn của CC-CEDICT)."}


def chinese_pos(text: str, tokens: list[dict]) -> dict[tuple[int, int], dict]:
    """Return contextual tags only where model and dictionary spans agree.

    No partial-overlap majority heuristic or isolated-word retagging: when
    segmentations disagree the caller keeps the token's original unknown POS.
    An emoji before a word occupies one Python index, preserving the public
    Unicode-code-point offset convention.
    """
    with _POS_LOCK:
        tagged = list(_chinese_tagger().cut(text, HMM=True))
    cursor, spans = 0, {}
    for pair in tagged:
        word, tag = pair.word, pair.flag
        if not word or not text.startswith(word, cursor):
            raise ApiError(500, "PROVIDER_INVALID_RESPONSE", "Bộ gán từ loại trả offset không khớp văn bản gốc.")
        end = cursor + len(word)
        details = _pos_details(tag)
        if details:
            spans[(cursor, end)] = details
        cursor = end
    if cursor != len(text):
        raise ApiError(500, "PROVIDER_INVALID_RESPONSE", "Bộ gán từ loại không bao phủ văn bản gốc.")
    result = {}
    for token in tokens:
        start, end = token.get("start"), token.get("end")
        if (isinstance(start, int) and isinstance(end, int) and 0 <= start < end <= len(text)
                and token.get("surface") == text[start:end] and token.get("entry_id") is not None):
            details = spans.get((start, end))
            if details is not None:
                result[(start, end)] = details
    return result
