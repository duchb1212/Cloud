import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { learningClient as client, type CollectionDTO, type LexiconData, type LexiconToken, type OcrResult, type SavedWord, type VocabularyCreate } from "../api/learning";
import type { VocabularyEntry } from "../data/transcriptVocabulary";
import YomitanEntry from "./YomitanEntry";
import "./TranscriptVocabulary.css";
import "./LiveLexiconParagraph.css";

export type DictionaryControls = {
  savedWords?: SavedWord[];
  collections?: CollectionDTO[];
  onSave?: (body: VocabularyCreate) => Promise<unknown>;
};

type Props = DictionaryControls & { result: OcrResult; paragraphIndex: number };
type LookupBody = { language: string; text: string; session_id?: string; result_id?: string; paragraph_index?: number };
type SharedLookup = { controller: AbortController; users: number; finished: boolean; promise: Promise<LexiconData> };
type WordDetails = { key: string; token: LexiconToken | null; loading: boolean; error: string };
const lookupCache = new Map<string, LexiconData>();
const inFlight = new Map<string, SharedLookup>();
const OPEN_EVENT = "lingualive:lexicon-open";
const posLabels: Record<string, string> = { noun: "Danh từ", verb: "Động từ", adjective_i: "Tính từ い", adjective_na: "Tính từ な", adverb: "Trạng từ", particle: "Trợ từ", pronoun: "Đại từ", determiner: "Từ hạn định", conjunction: "Liên từ", interjection: "Thán từ", expression: "Cụm từ", unknown: "Chưa xác định từ loại" };

function validateOffsets(data: LexiconData, body: LookupBody) {
  const points = Array.from(body.text);
  if (data.text !== body.text || data.language !== body.language || data.offset_unit !== "unicode_code_point" || data.normalization !== "none" || !Array.isArray(data.tokens) || !data.tokens.length) throw new Error("Dữ liệu tra từ chưa khớp với đoạn văn bản.");
  let offset = 0;
  for (const token of data.tokens) {
    if (!Number.isInteger(token.start) || !Number.isInteger(token.end) || token.start !== offset || token.end <= token.start || token.end > points.length || points.slice(token.start, token.end).join("") !== token.surface) throw new Error("Vị trí từ trong phản hồi không hợp lệ.");
    if (token.meanings.some(meaning => meaning.origin === "fixture")) throw new Error("Dịch vụ tra từ trả nội dung mẫu cho văn bản thật.");
    offset = token.end;
  }
  if (offset !== points.length) throw new Error("Dịch vụ tra từ trả thiếu một phần văn bản.");
  return data;
}

function acquireLookup(key: string, body: LookupBody) {
  const cached = lookupCache.get(key);
  if (cached) return { promise: Promise.resolve(cached), release() {} };
  let shared = inFlight.get(key);
  if (!shared) {
    const controller = new AbortController();
    const record: SharedLookup = {
      controller, users: 0, finished: false,
      promise: client.lookupLexicon(body, controller.signal).then(data => {
        const valid = validateOffsets(data, body);
        lookupCache.set(key, valid);
        while (lookupCache.size > 80) lookupCache.delete(lookupCache.keys().next().value!);
        return valid;
      }).finally(() => { record.finished = true; if (inFlight.get(key) === record) inFlight.delete(key); }),
    };
    inFlight.set(key, record); shared = record;
  }
  shared.users++;
  let released = false;
  return { promise: shared.promise, release() {
    if (released) return;
    released = true; shared!.users--;
    if (!shared!.users && !shared!.finished) { shared!.controller.abort(); if (inFlight.get(key) === shared) inFlight.delete(key); }
  } };
}

function toEntry(token: LexiconToken, language: string): VocabularyEntry {
  const contextualPos = language === "zh" && token.usage_note?.startsWith("Từ loại theo ngữ cảnh:") && token.usage_note.includes("(jieba") ? token.usage_note.split("(jieba", 1)[0].trim() : "";
  return {
    word: token.surface, lemma: token.lemma || undefined,
    kana: token.reading?.kana || token.reading?.pinyin || "", romaji: token.reading?.romaji || "",
    lemmaReading: token.lemma_reading || undefined,
    partOfSpeech: contextualPos || token.pos.map(pos => posLabels[pos] || pos).join(" · "),
    meaning: token.meanings.map(meaning => meaning.text).join("; "),
    meaningItems: token.meanings.map(({ text, language: meaningLanguage, origin }) => ({ text, language: meaningLanguage, origin })),
    usage: token.usage_note || "", example: token.examples[0]?.text || "", exampleTranslation: token.examples[0]?.translation || "",
    dictionarySource: token.source || undefined, inflection: token.inflection, language,
  };
}

function codePointAtPointer(element: HTMLElement, x: number, y: number) {
  const caret = typeof document.caretPositionFromPoint === "function" ? document.caretPositionFromPoint(x, y) : null;
  const fallback = !caret && typeof document.caretRangeFromPoint === "function" ? document.caretRangeFromPoint(x, y) : null;
  const node = caret?.offsetNode || fallback?.startContainer;
  const offset = caret?.offset ?? fallback?.startOffset;
  if (!node || offset === undefined || !element.contains(node)) return 0;
  const prefix = document.createRange(); prefix.selectNodeContents(element); prefix.setEnd(node, offset);
  return Math.min(Array.from(prefix.toString()).length, Math.max(0, Array.from(element.textContent || "").length - 1));
}

function measureAnchorRect(trigger: HTMLElement, offset: number | null, tokenized: boolean): DOMRect {
  if (!tokenized && offset !== null && trigger.firstChild instanceof Text) {
    const chars = Array.from(trigger.firstChild.data);
    if (chars.length > 0) {
      const clamped = Math.max(0, Math.min(offset, chars.length - 1));
      const startUnit = chars.slice(0, clamped).join("").length;
      const endUnit = startUnit + chars[clamped].length;
      const range = document.createRange();
      range.setStart(trigger.firstChild, startUnit);
      range.setEnd(trigger.firstChild, endUnit);
      const rect = range.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) return rect;
    }
  }
  const rects = trigger.getClientRects();
  return rects.length ? rects[0] : trigger.getBoundingClientRect();
}

export default function LiveLexiconParagraph({ result, paragraphIndex, savedWords = [], collections = [], onSave }: Props) {
  const text = result.ocr.paragraphs[paragraphIndex].full_text;
  const points = useMemo(() => Array.from(text), [text]);
  const firstTextOffset = useMemo(() => Math.max(0, points.findIndex(point => /[\p{L}\p{N}]/u.test(point))), [points]);
  const cacheKey = `${result.session_id}\u0000${result.language}\u0000${text}`;
  const body = useMemo(() => ({ language: result.language, text, session_id: result.session_id, result_id: result.result_id, paragraph_index: paragraphIndex }), [result.language, text, result.session_id, result.result_id, paragraphIndex]);
  const [data, setData] = useState<LexiconData | null>(() => lookupCache.get(cacheKey) || null);
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [selectedOffset, setSelectedOffset] = useState<number | null>(null);
  const [, setPinned] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const [collectionId, setCollectionId] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [savedEntry, setSavedEntry] = useState("");
  const [wordDetails, setWordDetails] = useState<WordDetails>({ key: "", token: null, loading: false, error: "" });
  const id = useId();
  const popupId = `${id}-live-word`;
  const lineRef = useRef<HTMLSpanElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const releaseRef = useRef<(() => void) | null>(null);
  const mounted = useRef(true);
  const loadingRef = useRef(false);
  const lookupGeneration = useRef(0);
  const pinnedRef = useRef(false);
  const hoverPopup = useRef(false);
  const pointerOffset = useRef(0);
  const suppressFocus = useRef(false);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contextToken = data?.tokens.find(token => selectedOffset !== null && token.start <= selectedOffset && token.end > selectedOffset);
  const detailsKey = contextToken?.entry_id && contextToken.sense_id ? `word\u0000${result.language}\u0000${contextToken.entry_id}\u0000${contextToken.sense_id}` : "";
  const activeToken = useMemo(() => {
    const detail = wordDetails.key === detailsKey ? wordDetails.token : null;
    if (!contextToken || !detail || contextToken.entry_id !== detail.entry_id || contextToken.sense_id !== detail.sense_id) return contextToken;
    const meanings = [...contextToken.meanings];
    for (const meaning of detail.meanings) {
      if (!meanings.some(item => item.language === meaning.language && item.origin === meaning.origin && item.text === meaning.text)) meanings.push(meaning);
    }
    const examples = [...contextToken.examples];
    for (const example of detail.examples) {
      if (!examples.some(item => item.text === example.text && item.translation_language === example.translation_language && item.translation === example.translation && item.origin === example.origin)) examples.push(example);
    }
    return { ...contextToken, meanings, examples };
  }, [contextToken, detailsKey, wordDetails]);
  const exampleGroups = useMemo(() => {
    const groups = new Map<string, LexiconToken["examples"]>();
    for (const example of activeToken?.examples || []) {
      const group = groups.get(example.text) || [];
      group.push(example); groups.set(example.text, group);
    }
    return [...groups.entries()].slice(0, 2);
  }, [activeToken]);
  const activeStart = activeToken?.start ?? (selectedOffset === null ? null : 0);
  const activeStartRef = useRef(activeStart); activeStartRef.current = activeStart;
  const activeEntry = useMemo(() => activeToken?.entry_id && activeToken.sense_id && activeToken.meanings.length && activeToken.source ? toEntry(activeToken, result.language) : null, [activeToken, result.language]);
  const entryKey = activeToken?.entry_id && activeToken.sense_id ? `${activeToken.entry_id}\u0000${activeToken.sense_id}` : "";
  const isSaved = !!entryKey && (savedEntry === entryKey || savedWords.some(word => word.language === result.language && word.entry_id === activeToken?.entry_id && word.sense_id === activeToken?.sense_id));
  const languageCollections = useMemo(() => collections.filter(collection => collection.language === result.language), [collections, result.language]);

  useEffect(() => {
    if (!detailsKey || !contextToken || contextToken.meanings.some(meaning => meaning.language === "vi")) {
      setWordDetails({ key: detailsKey, token: null, loading: false, error: "" });
      return;
    }
    let cancelled = false;
    const requests: ReturnType<typeof acquireLookup>[] = [];
    setWordDetails({ key: detailsKey, token: null, loading: true, error: "" });
    const bareText = contextToken.lemma || contextToken.surface;
    const knownTokens = data?.tokens.filter(token => token.entry_id && token.sense_id) || [];
    const knownIndex = knownTokens.findIndex(token => token.start === contextToken.start && token.end === contextToken.end);
    const neighbors = knownIndex < 0 ? [] : knownTokens.slice(Math.max(0, knownIndex - 1), knownIndex + 2);
    const contextText = neighbors.length ? points.slice(neighbors[0].start, neighbors[neighbors.length - 1].end).join("") : contextToken.surface;
    const fetchDetails = async (lookupText: string) => {
      const request = acquireLookup(detailsKey, { language: result.language, text: lookupText });
      requests.push(request);
      try { return await request.promise; } finally { request.release(); }
    };
    const timer = setTimeout(() => {
      const loadDetails = async () => {
        let response = await fetchDetails(bareText);
        if (cancelled) return;
        let matching = response.tokens.find(token => token.entry_id === contextToken.entry_id && token.sense_id === contextToken.sense_id);
        if (!matching && contextText !== bareText) {
          lookupCache.delete(detailsKey);
          response = await fetchDetails(contextText);
          if (cancelled) return;
          matching = response.tokens.find(token => token.entry_id === contextToken.entry_id && token.sense_id === contextToken.sense_id);
        }
        if (cancelled) return;
        if (!matching || !matching.meanings.some(meaning => meaning.language === "vi")) {
          lookupCache.delete(detailsKey);
          setWordDetails({ key: detailsKey, token: matching || null, loading: false, error: "" });
          return;
        }
        setWordDetails({ key: detailsKey, token: matching, loading: false, error: "" });
      };
      void loadDetails().catch(() => {
        if (!cancelled) setWordDetails({ key: detailsKey, token: null, loading: false, error: "" });
      });
    }, 150);
    return () => { cancelled = true; clearTimeout(timer); requests.forEach(request => request.release()); };
  }, [detailsKey, contextToken, result.language, data, points]);

  const cancelTimers = () => { if (openTimer.current) clearTimeout(openTimer.current); if (closeTimer.current) clearTimeout(closeTimer.current); openTimer.current = closeTimer.current = null; };
  const anchor = () => lineRef.current?.querySelector<HTMLButtonElement>(`button[data-start="${activeStartRef.current}"]`) || null;
  const dismiss = (restoreFocus = false) => {
    cancelTimers();
    const previous = anchor();
    pinnedRef.current = false; hoverPopup.current = false;
    setSelectedOffset(null); setPinned(false); setPosition(null); setSaveError("");
    if (restoreFocus && previous?.isConnected) { suppressFocus.current = true; previous.focus({ preventScroll: true }); suppressFocus.current = false; }
  };
  const lookup = () => {
    if (data || loadingRef.current) return;
    if (points.length > 2000) { setLookupError("Đoạn văn bản quá dài để tra một lần. Hãy chọn khung hình có ít chữ hơn."); return; }
    loadingRef.current = true; setLoading(true); setLookupError("");
    const generation = ++lookupGeneration.current;
    const request = acquireLookup(cacheKey, body); releaseRef.current = request.release;
    request.promise.then(response => {
      if (!mounted.current || generation !== lookupGeneration.current) return;
      const hadFocus = !!lineRef.current?.contains(document.activeElement);
      setData(response);
      if (hadFocus) requestAnimationFrame(() => {
        if (!mounted.current || generation !== lookupGeneration.current || (document.activeElement !== document.body && !lineRef.current?.contains(document.activeElement))) return;
        suppressFocus.current = true; anchor()?.focus({ preventScroll: true }); suppressFocus.current = false;
      });
    }).catch(reason => { if (mounted.current && generation === lookupGeneration.current) setLookupError(reason instanceof Error ? reason.message : "Chưa kết nối được từ điển. Hãy thử lại."); }).finally(() => { request.release(); if (releaseRef.current === request.release) releaseRef.current = null; if (mounted.current && generation === lookupGeneration.current) { loadingRef.current = false; setLoading(false); } });
  };
  const open = (offset: number, pin = false) => {
    cancelTimers();
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id }));
    pinnedRef.current = pin;
    setSelectedOffset(offset); setPinned(pin); setSaveError("");
    lookup();
  };
  const leave = () => {
    if (openTimer.current) clearTimeout(openTimer.current);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => {
      const currentAnchor = anchor();
      if (!pinnedRef.current && !hoverPopup.current && !currentAnchor?.matches(":hover") && document.activeElement !== currentAnchor && !popupRef.current?.contains(document.activeElement)) dismiss();
    }, 220);
  };

  useEffect(() => {
    mounted.current = true;
    const cached = lookupCache.get(cacheKey) || null;
    setData(cached); setLookupError(""); setSelectedOffset(null); setPosition(null); setLoading(false);
    pinnedRef.current = false; setPinned(false); setSaveError("");
    if (!cached && points.length > 0 && points.length <= 2000 && /[\p{L}\p{N}]/u.test(text)) {
      lookup();
    }
    return () => { mounted.current = false; lookupGeneration.current++; cancelTimers(); releaseRef.current?.(); releaseRef.current = null; loadingRef.current = false; };
  }, [cacheKey]);

  useEffect(() => {
    if (selectedOffset === null) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !popupRef.current?.contains(event.target) && !lineRef.current?.contains(event.target)) dismiss(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dismiss(pinnedRef.current || !!popupRef.current?.contains(document.activeElement)); } };
    const another = (event: Event) => { if ((event as CustomEvent<string>).detail !== id) dismiss(); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape, true);
    window.addEventListener(OPEN_EVENT, another);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape, true); window.removeEventListener(OPEN_EVENT, another); };
  }, [selectedOffset !== null, id]);

  useLayoutEffect(() => {
    if (selectedOffset === null) return;
    const reposition = () => {
      const trigger = anchor(), popup = popupRef.current;
      if (!trigger || !popup) return;
      const rect = measureAnchorRect(trigger, selectedOffset, !!data);
      if (rect.bottom < 0 || rect.top > window.innerHeight) { dismiss(); return; }
      const { width, height } = popup.getBoundingClientRect();
      const gap = 6, padding = 12;
      const left = Math.max(padding, Math.min(rect.left, window.innerWidth - width - padding));
      const spaceBelow = window.innerHeight - rect.bottom - gap - padding;
      const spaceAbove = rect.top - gap - padding;
      const placeBelow = spaceBelow >= 150 || spaceBelow >= spaceAbove;
      const top = placeBelow
        ? rect.bottom + gap
        : Math.max(padding, rect.top - Math.min(height, spaceAbove) - gap);
      const maxHeight = Math.max(140, Math.min(360, placeBelow ? spaceBelow : spaceAbove));
      setPosition(previous =>
        previous?.left === left && previous?.top === top && previous?.maxHeight === maxHeight
          ? previous
          : { left, top, maxHeight }
      );
    };
    reposition();
    const observer = new ResizeObserver(reposition);
    if (popupRef.current) observer.observe(popupRef.current);
    window.addEventListener("resize", reposition); window.addEventListener("scroll", reposition, true);
    return () => { observer.disconnect(); window.removeEventListener("resize", reposition); window.removeEventListener("scroll", reposition, true); };
  }, [selectedOffset, activeStart, data]);

  const speak = (word: string, rate = .85) => {
    if (!("speechSynthesis" in window)) return;
    const utterance = new SpeechSynthesisUtterance(word); utterance.lang = result.language === "zh" ? "zh-CN" : "ja-JP"; utterance.rate = rate;
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(utterance);
  };
  const save = async () => {
    if (!onSave || saving || isSaved || !activeToken?.entry_id || !activeToken.sense_id) return;
    const savedKey = entryKey;
    setSaving(true); setSaveError(""); pinnedRef.current = true; setPinned(true);
    try {
      await onSave({ language: result.language, entry_id: activeToken.entry_id, sense_id: activeToken.sense_id, collection_id: collectionId || null, occurrence: { session_id: result.session_id, result_id: result.result_id, source_id: result.source_id, media_time_ms: result.media_time_ms, surface: activeToken.surface } });
      if (mounted.current) setSavedEntry(savedKey);
    } catch (reason) { if (mounted.current) setSaveError(reason instanceof Error ? reason.message : "Chưa lưu được từ. Hãy thử lại."); }
    finally { if (mounted.current) setSaving(false); }
  };

  const segments = data?.tokens.map(token => ({ surface: token.surface, start: token.start, end: token.end })) || [{ surface: text, start: 0, end: points.length }];
  const portalRoot = lineRef.current?.closest("dialog[open]") || document.body;
  return <>
    <span ref={lineRef} className="live-lexicon-paragraph" data-tokenized={!!data} lang={result.language}>{segments.map(segment => {
      if (!/[\p{L}\p{N}]/u.test(segment.surface)) return <span key={segment.start}>{segment.surface}</span>;
      const expanded = selectedOffset !== null && segment.start <= selectedOffset && segment.end > selectedOffset;
      return <button key={segment.start} data-start={segment.start} type="button" className={`transcript-token ${expanded ? "is-active" : ""}`} aria-label={data ? `Tra từ ${segment.surface}` : "Tra từ trong đoạn văn bản"} aria-haspopup="dialog" aria-expanded={expanded} aria-controls={expanded ? popupId : undefined}
        onPointerEnter={event => { if (event.pointerType !== "mouse" || pinnedRef.current) return; cancelTimers(); pointerOffset.current = data ? segment.start : codePointAtPointer(event.currentTarget, event.clientX, event.clientY); openTimer.current = setTimeout(() => open(pointerOffset.current), 110); }} onPointerLeave={leave}
        onPointerMove={event => { if (!data && event.pointerType === "mouse" && !pinnedRef.current) { pointerOffset.current = codePointAtPointer(event.currentTarget, event.clientX, event.clientY); if (selectedOffset !== null) setSelectedOffset(pointerOffset.current); } }}
        onFocus={() => { if (!suppressFocus.current) open(data ? segment.start : firstTextOffset); }} onBlur={event => { if (!popupRef.current?.contains(event.relatedTarget as Node | null)) leave(); }}
        onClick={event => { if (pinnedRef.current && expanded) dismiss(); else open(data ? segment.start : event.detail ? codePointAtPointer(event.currentTarget, event.clientX, event.clientY) : firstTextOffset, true); }}
        onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); open(data ? segment.start : firstTextOffset, true); requestAnimationFrame(() => popupRef.current?.querySelector<HTMLButtonElement>("button")?.focus()); } }}
      >{segment.surface}</button>;
    })}</span>
    {selectedOffset !== null && createPortal(<div ref={popupRef} id={popupId} role="dialog" aria-modal="false" aria-label={`Thông tin từ ${activeToken?.surface || points[selectedOffset] || ""}`} className="vocabulary-popover yomitan-popover live-lexicon-popover" style={{ left: position?.left ?? 0, top: position?.top ?? 0, maxHeight: position?.maxHeight, visibility: position ? "visible" : "hidden" }}
      onPointerEnter={() => { hoverPopup.current = true; cancelTimers(); }} onPointerLeave={() => { hoverPopup.current = false; leave(); }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null) && event.relatedTarget !== anchor()) leave(); }}>
      <div className="vocabulary-popover-top"><span className="yomitan-title">Tra từ <span>· {result.language === "zh" ? "Tiếng Trung" : "Tiếng Nhật"}</span></span><button type="button" aria-label="Đóng bảng tra từ" onClick={() => dismiss(true)}>×</button></div>
      {loading && <p className="yomitan-render-state" role="status">Đang tra từ điển…</p>}
      {lookupError && <div className="live-lexicon-message" role="alert"><p>{lookupError}</p><button className="app-btn" type="button" disabled={loading} onClick={lookup}>Thử lại</button></div>}
      {!loading && !lookupError && data && !activeEntry && <div className="live-lexicon-message"><strong lang={result.language}>{activeToken?.surface || points[selectedOffset]}</strong><p>Chưa tìm thấy mục từ phù hợp trong từ điển.</p></div>}
      {activeEntry && <>
        <YomitanEntry entry={activeEntry} isSaved={isSaved} pending={saving} saveDisabled={!onSave} onSave={() => void save()} onSpeak={speak} />
        {(activeEntry.kana || activeEntry.romaji) && (
          <p className="yomitan-reading-line">
            {activeEntry.kana && <span lang={result.language}>{activeEntry.kana}</span>}
            {activeEntry.romaji && <span>{activeEntry.romaji}</span>}
            {activeEntry.lemmaReading && activeEntry.lemmaReading !== activeEntry.kana && <span lang={result.language}>({activeEntry.lemmaReading})</span>}
          </p>
        )}
        {wordDetails.key === detailsKey && wordDetails.loading && <p className="live-lexicon-detail-state" role="status">Đang bổ sung nghĩa tiếng Việt…</p>}
        {activeToken?.usage_note && !activeToken.usage_note.startsWith("Từ loại theo ngữ cảnh:") && <section className="yomitan-usage"><h3>GHI CHÚ</h3><p className="vocabulary-usage">{activeToken.usage_note}</p></section>}
        {!!exampleGroups.length && <section className="live-lexicon-examples" aria-label="Ví dụ">
          {exampleGroups.map(([exampleText, examples]) => <div className="vocabulary-example" key={exampleText}><span>VÍ DỤ</span><p lang={result.language}>{exampleText}</p>{examples.filter(example => example.translation).sort((a, b) => Number(b.translation_language === "vi") - Number(a.translation_language === "vi")).slice(0, 1).map((example, index) => <small key={`${index}-${example.translation_language}`} lang={example.translation_language || undefined}>{example.translation}</small>)}</div>)}
        </section>}
        {onSave && !isSaved && languageCollections.length > 0 && <label className="live-lexicon-collection"><span>Lưu vào bộ từ</span><select value={collectionId} onChange={event => setCollectionId(event.target.value)} disabled={saving}><option value="">Chưa phân bộ từ</option>{languageCollections.map(collection => <option key={collection.collection_id} value={collection.collection_id}>{collection.title}</option>)}</select></label>}
        {saveError && <p className="app-inline-error" role="alert">{saveError}</p>}
        {isSaved && <p className="live-lexicon-saved" role="status">✓ Đã lưu trong thư viện</p>}
      </>}
    </div>, portalRoot)}
  </>;
}
