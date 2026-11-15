import { learningClient, type OcrResult, type StudySession } from "./learning";

export type RoomOcrState = {
  sessionId: string;
  sourceId: string | null;
  throughSeq: number;
  /** The latest 60 results, in chronological order; includes no-text frames. */
  results: OcrResult[];
};

type RoomOcrClient = Pick<typeof learningClient, "resultPage" | "getResult">;
type ResultReference = Pick<OcrResult, "result_id" | "source_id" | "seq">;
const RETAINED_RESULTS = 60;

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("Đã hủy tải kết quả phòng.", "AbortError");
}

/** Read a fixed snapshot completely before advancing the incremental watermark. */
export async function loadRoomOcrResults(
  session: StudySession,
  previous: RoomOcrState | null = null,
  signal?: AbortSignal,
  client: RoomOcrClient = learningClient,
): Promise<RoomOcrState> {
  checkAborted(signal);
  const sourceId = session.current_source_id;
  const sameSource = previous?.sessionId === session.session_id && previous.sourceId === sourceId
    && previous.throughSeq <= session.latest_seq;
  const retained = sameSource ? previous.results.filter(result => result.session_id === session.session_id && result.source_id === sourceId) : [];
  const afterSeq = sameSource ? previous.throughSeq : 0;
  const next: RoomOcrState = { sessionId: session.session_id, sourceId, throughSeq: session.latest_seq, results: retained };
  if (!sourceId || session.latest_seq <= afterSeq) return next;

  const references = new Map<string, ResultReference>(retained.map(result => [result.result_id, result]));
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  do {
    checkAborted(signal);
    const page = await client.resultPage(session.session_id, session.latest_seq, cursor, { afterSeq, sourceId, signal });
    checkAborted(signal);
    if (page.through_seq !== session.latest_seq) throw new Error("Watermark kết quả OCR không khớp phiên học.");
    for (const item of page.items) {
      if (item.source_id === sourceId && item.seq > afterSeq && item.seq <= session.latest_seq) references.set(item.result_id, item);
    }
    cursor = page.next_cursor || undefined;
    // A filtered page may be empty while still having a next cursor.
    if (cursor) {
      if (seenCursors.has(cursor) || seenCursors.size >= 10000) throw new Error("Phân trang OCR không tiến triển. Hãy tải lại phòng.");
      seenCursors.add(cursor);
    }
  } while (cursor);

  const latest = [...references.values()].sort((a, b) => a.seq - b.seq || a.result_id.localeCompare(b.result_id)).slice(-RETAINED_RESULTS);
  const known = new Map(retained.map(result => [result.result_id, result]));
  const results: OcrResult[] = [];
  // Bound concurrent detail requests, including the first join to a long-running room.
  for (let index = 0; index < latest.length; index += 10) {
    checkAborted(signal);
    const batch = await Promise.all(latest.slice(index, index + 10).map(async reference => {
      const result = known.get(reference.result_id) ?? await client.getResult(reference.result_id, signal);
      if (result.result_id !== reference.result_id || result.session_id !== session.session_id || result.source_id !== sourceId || result.seq !== reference.seq) {
        throw new Error("Kết quả OCR không khớp nguồn hiện tại của phòng.");
      }
      return result;
    }));
    checkAborted(signal);
    results.push(...batch);
  }
  return { ...next, results };
}
