import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { containedRect, boxRect } from "../api/ocrGeometry";
import { learningClient as client, type OcrResult } from "../api/learning";
import LiveLexiconParagraph, { type DictionaryControls } from "./LiveLexiconParagraph";
import "./OcrContent.css";

export type DeduplicatedOcrItem = {
  result: OcrResult;
  paragraphs: { paragraph: OcrResult["ocr"]["paragraphs"][number]; originalIndex: number }[];
  signature: string;
};

export function ocrComparisonKey(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const compact = Array.from(trimmed)
    .filter(ch => /[\p{L}\p{N}]/u.test(ch))
    .join("");
  return compact || trimmed.replace(/\s+/g, " ");
}

export function deduplicateOcrResults(results: OcrResult[]): DeduplicatedOcrItem[] {
  const chronological = [...results].sort(
    (a, b) => (a.seq ?? a.frame_index) - (b.seq ?? b.frame_index) || a.media_time_ms - b.media_time_ms
  );
  const seenKeys = new Set<string>();
  const items: DeduplicatedOcrItem[] = [];

  for (const result of chronological) {
    const uniqueParagraphs: { paragraph: OcrResult["ocr"]["paragraphs"][number]; originalIndex: number; key: string }[] = [];
    for (let index = 0; index < result.ocr.paragraphs.length; index++) {
      const paragraph = result.ocr.paragraphs[index];
      const key = ocrComparisonKey(paragraph.full_text);
      if (!key || seenKeys.has(key)) continue;
      if (uniqueParagraphs.some(existing => existing.key === key || existing.key.includes(key))) continue;
      const prevItem = items[items.length - 1];
      if (prevItem && key.length >= 2 && prevItem.signature.includes(key)) continue;
      uniqueParagraphs.push({ paragraph, originalIndex: index, key });
    }
    if (!uniqueParagraphs.length) continue;

    const signature = uniqueParagraphs.map(item => item.key).join("\n");
    const prevItem = items[items.length - 1];
    if (
      prevItem &&
      prevItem.signature.length >= 3 &&
      signature.length > prevItem.signature.length &&
      signature.includes(prevItem.signature)
    ) {
      for (const p of uniqueParagraphs) seenKeys.add(p.key);
      items[items.length - 1] = {
        result,
        paragraphs: uniqueParagraphs.map(({ paragraph, originalIndex }) => ({ paragraph, originalIndex })),
        signature,
      };
      continue;
    }

    for (const p of uniqueParagraphs) seenKeys.add(p.key);
    items.push({
      result,
      paragraphs: uniqueParagraphs.map(({ paragraph, originalIndex }) => ({ paragraph, originalIndex })),
      signature,
    });
  }

  return items;
}

export function OcrOverlay({ result, videoRef, ...dictionary }: { result: OcrResult | null; videoRef: RefObject<HTMLVideoElement | null> } & DictionaryControls) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [mediaTime, setMediaTime] = useState(0);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const update = () => { setSize({ width: video.clientWidth, height: video.clientHeight }); setMediaTime(video.currentTime * 1000); };
    const observer = new ResizeObserver(update); observer.observe(video); update();
    video.addEventListener("timeupdate", update); video.addEventListener("seeked", update);
    return () => { observer.disconnect(); video.removeEventListener("timeupdate", update); video.removeEventListener("seeked", update); };
  }, [videoRef, result?.result_id]);
  if (!result) return null;
  const content = containedRect(size.width, size.height, result.image.width_px, result.image.height_px);
  if (!content || (videoRef.current?.srcObject === null && Math.abs(mediaTime - result.media_time_ms) > 4000)) return null;
  return <div className="live-ocr-overlay" aria-label="Vị trí chữ nhận dạng">{result.ocr.paragraphs.map((paragraph, index) => <span key={index} className="live-ocr-box" style={boxRect(paragraph.box, content)}><span><LiveLexiconParagraph result={result} paragraphIndex={index} {...dictionary} /></span></span>)}</div>;
}

export function OcrTranscript({ results, pending, emptyMessage, ...dictionary }: { results: OcrResult[]; pending: boolean; emptyMessage?: string } & DictionaryControls) {
  const items = useMemo(() => deduplicateOcrResults(results), [results]);
  return <div className="live-ocr-transcript">
    <p className="transcript-lookup-hint">Rê chuột hoặc chạm vào từ để tra nghĩa, cách đọc và lưu vào thư viện.</p>
    {!items.length && <p className="app-muted">{pending ? "Đang chờ kết quả nhận dạng đầu tiên…" : results.length ? "Không tìm thấy chữ trong các khung hình vừa nhận dạng." : emptyMessage || "Bấm Nhận dạng chữ để bắt đầu."}</p>}
    <div className="transcript-list">{[...items].reverse().map(({ result, paragraphs }, itemIndex) => <article key={result.result_id} className={itemIndex === 0 ? "current" : ""}><time>{Math.floor(result.media_time_ms / 60000).toString().padStart(2, "0")}:{Math.floor(result.media_time_ms / 1000 % 60).toString().padStart(2, "0")}</time><div>{paragraphs.map(({ paragraph, originalIndex }) => <div key={originalIndex}><h3 lang={result.language}><LiveLexiconParagraph result={result} paragraphIndex={originalIndex} {...dictionary} /></h3><p className="app-muted">{paragraph.is_vertical ? "Chữ dọc" : "Chữ ngang"}</p></div>)}</div></article>)}</div>
  </div>;
}

export function OcrHistory({ sessionId, ...dictionary }: { sessionId: string } & DictionaryControls) {
  const [results, setResults] = useState<OcrResult[]>([]);
  const [snapshot, setSnapshot] = useState<{ through: number; cursor: string | null } | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current;
    let cancelled = false;
    setResults([]); setSnapshot(null); setBusy(true); setError("");
    void (async () => {
      try {
        const session = await client.getSession(sessionId);
        const page = await client.resultPage(sessionId, session.latest_seq);
        const data = await Promise.all(page.items.map(item => client.getResult(item.result_id)));
        if (!cancelled) { setResults(data); setSnapshot({ through: page.through_seq, cursor: page.next_cursor }); }
      } catch (reason) { if (!cancelled) setError(reason instanceof Error ? reason.message : "Chưa tải được văn bản."); }
      finally { if (!cancelled) setBusy(false); }
    })();
    return () => { cancelled = true; if (generation.current === current) generation.current++; };
  }, [sessionId]);
  return <section><h3>Văn bản đã nhận dạng</h3>{error && <p className="app-inline-error" role="alert">{error}</p>}{busy && <p className="app-muted">Đang tải văn bản…</p>}{results.length ? <OcrTranscript results={results} pending={false} {...dictionary} /> : !busy && !error && <p className="app-muted">Phiên này chưa có kết quả OCR.</p>}{snapshot?.cursor && <button className="app-btn" disabled={busy} onClick={async () => { const current = generation.current; setBusy(true); setError(""); try { const page = await client.resultPage(sessionId, snapshot.through, snapshot.cursor!); const data = await Promise.all(page.items.map(item => client.getResult(item.result_id))); if (generation.current !== current) return; setResults(items => [...items, ...data]); setSnapshot({ through: page.through_seq, cursor: page.next_cursor }); } catch (reason) { if (generation.current === current) setError(reason instanceof Error ? reason.message : "Chưa tải được văn bản."); } finally { if (generation.current === current) setBusy(false); } }}>Xem thêm văn bản</button>}</section>;
}
