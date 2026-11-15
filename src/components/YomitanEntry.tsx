// SPDX-License-Identifier: GPL-3.0-or-later
// LinguaLive adapter for Yomitan's actual DisplayGenerator and term-entry templates.
import { useEffect, useRef, useState } from "react";
import { DisplayGenerator } from "../../third_party/yomitan/js/display/display-generator.js";
import templatesHtml from "../../third_party/yomitan/templates-display.html?raw";
import type { VocabularyEntry } from "../data/transcriptVocabulary";
import "./YomitanEntry.css";

let generatorPromise: Promise<DisplayGenerator> | null = null;
function getGenerator() {
  if (!generatorPromise) {
    const generator = new DisplayGenerator(null, null);
    generatorPromise = generator.prepare(templatesHtml).then(() => generator).catch(error => { generatorPromise = null; throw error; });
  }
  return generatorPromise;
}

export function toYomitanEntry(entry: VocabularyEntry) {
  const dictionary = entry.dictionarySource?.provider || "LinguaLive Demo";
  const dictionaryAlias = entry.dictionarySource?.provider || "LinguaLive · Mẫu";
  const term = entry.lemma || entry.word;
  const reading = entry.lemmaReading || entry.kana;
  const tag = { name: entry.partOfSpeech, category: "partOfSpeech", order: 0, score: 0, content: [entry.partOfSpeech], dictionaries: [dictionary], redundant: false };
  const languageNames: Record<string, string> = { vi: "Tiếng Việt", en: "Tiếng Anh", ja: "Tiếng Nhật", zh: "Tiếng Trung" };
  const groups: { language: string; origin: string; entries: string[] }[] = [];
  for (const meaning of entry.meaningItems || []) {
    const origin = meaning.origin || "dictionary";
    let group = groups.find(item => item.language === meaning.language && item.origin === origin);
    if (!group) { group = { language: meaning.language, origin, entries: [] }; groups.push(group); }
    if (!group.entries.includes(meaning.text)) group.entries.push(meaning.text);
  }
  groups.sort((a, b) => Number(b.language === "vi") - Number(a.language === "vi"));
  const definitions = groups.length ? groups.map((group, index) => {
    const label = languageNames[group.language] || group.language.toUpperCase();
    const tags = [
      ...(index === 0 && entry.partOfSpeech ? [tag] : []),
      { name: label, category: "lingualiveSource", order: 1, score: 0, content: [label], dictionaries: [dictionary], redundant: false },
    ];
    return { index, headwordIndices: [0], dictionary, dictionaryAlias, id: index, score: 0, frequencyOrder: 0, sequences: [-1], isPrimary: true,
      tags, entries: group.entries };
  }) : [{ index: 0, headwordIndices: [0], dictionary, dictionaryAlias, id: 0, score: 0, frequencyOrder: 0, sequences: [-1], isPrimary: true, tags: entry.partOfSpeech ? [tag] : [], entries: [entry.lemmaMeaning || entry.meaning] }];
  return {
    type: "term", isPrimary: true, textProcessorRuleChainCandidates: [],
    inflectionRuleChainCandidates: entry.lemma && entry.lemma !== entry.word ? [{ source: "dictionary", inflectionRules: [{ name: `${entry.word} → ${entry.lemma}`, description: entry.inflection || (entry.dictionarySource ? "Dạng gốc từ bộ phân tích từ" : "Dạng gốc theo dữ liệu mẫu LinguaLive") }] }] : [],
    score: 0, frequencyOrder: 0, dictionaryIndex: 0, dictionaryAlias,
    sourceTermExactMatchCount: 1, matchPrimaryReading: true, maxOriginalTextLength: entry.word.length,
    headwords: [{ index: 0, headwordIndex: 0, term, reading, tags: [], wordClasses: [], sources: [{ matchType: "exact", matchSource: "term", isPrimary: true }] }],
    definitions,
    frequencies: [], pronunciations: [],
  };
}

const speakerSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4zM15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/></svg>';
const saveSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

type Props = { entry: VocabularyEntry; isSaved: boolean; onSave: (entry: VocabularyEntry) => void; onSpeak: (word: string, rate?: number) => void; pending?: boolean; saveDisabled?: boolean };
export default function YomitanEntry({ entry, isSaved, onSave, onSpeak, pending = false, saveDisabled = false }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const saveRef = useRef<HTMLButtonElement | null>(null);
  const callbacks = useRef({ isSaved, onSave, onSpeak, pending, saveDisabled });
  callbacks.current = { isSaved, onSave, onSpeak, pending, saveDisabled };
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    const root = rootRef.current;
    setState("loading");
    saveRef.current = null;
    root?.replaceChildren();
    getGenerator().then(generator => {
      if (cancelled || !root) return;
      // Only text glossary entries are passed to the extension renderer. No untrusted HTML/media.
      const source = entry.dictionarySource;
      const node = generator.createTermEntry(toYomitanEntry(entry), [{ title: source?.provider || "LinguaLive Demo", revision: source ? source.revision || "unknown" : "1", author: source?.provider || "LinguaLive", description: source?.attribution || "Dữ liệu mẫu của giao diện, chưa kết nối từ điển trực tuyến." }]);
      node.dataset.renderer = "yomitan";
      node.setAttribute("lang", entry.language || "ja");
      node.querySelectorAll('.entry-current-indicator, .entry-current-indicator-icon, .headword-details, .expansion-button, .tag[data-category="search"], [data-action="menu"]').forEach(element => element.remove());
      node.querySelectorAll('.entry-body-section[data-section-type="frequencies"], .entry-body-section[data-section-type="pronunciations"]').forEach(element => element.remove());
      // Kanji navigation belongs to the extension's database. Keep readable text rather than dead links.
      node.querySelectorAll("a.headword-kanji-link").forEach(link => { const span = document.createElement("span"); span.textContent = link.textContent; link.replaceWith(span); });
      const heading = node.querySelector<HTMLElement>(".headword");
      heading?.setAttribute("role", "heading"); heading?.setAttribute("aria-level", "2");
      node.querySelectorAll<HTMLElement>('.tag[data-category="partOfSpeech"]').forEach(tag => tag.classList.add("vocabulary-pos"));
      const audio = node.querySelector<HTMLButtonElement>('[data-action="play-audio"]');
      if (audio) {
        audio.innerHTML = speakerSvg;
        audio.title = "Nghe phát âm"; audio.setAttribute("aria-label", `Nghe phát âm ${entry.word}`);
        audio.disabled = !("speechSynthesis" in window);
        audio.addEventListener("click", () => callbacks.current.onSpeak(entry.word));
      }
      const actionButtons = node.querySelector(".action-button-container");
      const slow = document.createElement("button"); slow.type = "button"; slow.className = "action-button slow-audio"; slow.textContent = "0.6×";
      slow.title = "Nghe chậm"; slow.setAttribute("aria-label", `Nghe chậm ${entry.word}`); slow.disabled = !("speechSynthesis" in window);
      slow.addEventListener("click", () => callbacks.current.onSpeak(entry.word, .6));
      actionButtons?.appendChild(slow);
      const save = document.createElement("button"); save.type = "button"; save.className = "action-button yomitan-save";
      const updateSave = () => { const saved = callbacks.current.isSaved; const disabled = saved || callbacks.current.pending || callbacks.current.saveDisabled; save.disabled = disabled; save.setAttribute("aria-disabled", String(disabled)); save.setAttribute("aria-label", saved ? "Đã lưu từ" : callbacks.current.pending ? "Đang lưu từ" : "Lưu từ"); save.title = saved ? "Đã lưu từ" : callbacks.current.pending ? "Đang lưu từ…" : "Lưu từ"; save.innerHTML = saved ? '<span aria-hidden="true">✓</span>' : saveSvg; };
      updateSave(); saveRef.current = save;
      save.addEventListener("click", () => { if (!callbacks.current.isSaved && !callbacks.current.pending && !callbacks.current.saveDisabled) callbacks.current.onSave(entry); });
      node.querySelector(".note-actions-container")?.appendChild(save);
      root.replaceChildren(node);
      setState("ready");
    }).catch(error => {
      if (cancelled) return;
      console.error("Yomitan popup renderer:", error);
      setState("error");
    });
    return () => { cancelled = true; saveRef.current = null; root?.replaceChildren(); };
  }, [entry]);

  useEffect(() => {
    const save = saveRef.current;
    if (!save) return;
    save.disabled = isSaved || pending || saveDisabled;
    save.setAttribute("aria-disabled", String(save.disabled));
    save.setAttribute("aria-label", isSaved ? "Đã lưu từ" : pending ? "Đang lưu từ" : "Lưu từ");
    save.title = isSaved ? "Đã lưu từ" : pending ? "Đang lưu từ…" : "Lưu từ";
    save.innerHTML = isSaved ? '<span aria-hidden="true">✓</span>' : saveSvg;
  }, [isSaved, pending, saveDisabled]);

  return <div className="yomitan-renderer" data-state={state}>
    {state === "loading" && <p className="yomitan-render-state" role="status">Đang mở mục từ…</p>}
    {state === "error" && <p className="yomitan-render-state" role="alert">Chưa dựng được mục từ Yomitan. Hãy đóng và mở lại.</p>}
    <div ref={rootRef} className="yomitan-entry-root" />
  </div>;
}
