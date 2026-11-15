import { useEffect, useRef, useState } from "react";
import AppDialog from "./AppDialog";
import { loadRoomOcrResults, type RoomOcrState } from "../api/roomOcr";
import { learningClient as client, type LexiconToken, type OcrResult, type RoomSnapshot, type RoomMember, type SharedWord } from "../api/learning";

type Props = { value: RoomSnapshot; userId: string; onChange: (room: RoomSnapshot | null) => void; onClose: () => void; onMutation: () => void };

export default function RoomManagement({ value, userId, onChange, onClose, onMutation }: Props) {
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [words, setWords] = useState<SharedWord[]>([]);
  const [ocrResults, setOcrResults] = useState<OcrResult[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const ocrStateRef = useRef<RoomOcrState | null>(null);
  const refreshGenerationRef = useRef(0);
  const refreshControllerRef = useRef<AbortController | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [text, setText] = useState("");
  const [tokens, setTokens] = useState<LexiconToken[]>([]);
  const [lookupDone, setLookupDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const room = value.room;
  const roomIdRef = useRef(room.room_id);
  roomIdRef.current = room.room_id;
  const host = room.host_user_id === userId;
  const editable = room.status === "open" && value.membership.left_at === null;

  async function load() {
    const roomId = room.room_id;
    const generation = ++refreshGenerationRef.current;
    refreshControllerRef.current?.abort();
    const controller = new AbortController();
    refreshControllerRef.current = controller;
    const current = () => generation === refreshGenerationRef.current && roomIdRef.current === roomId && !controller.signal.aborted;
    try {
      const snapshot = await client.getRoom(roomId);
      if (!current()) return;
      if (ocrStateRef.current?.sessionId !== snapshot.session.session_id || ocrStateRef.current?.sourceId !== snapshot.session.current_source_id) {
        ocrStateRef.current = null;
        setOcrResults([]);
      }
      await Promise.all([
        Promise.all([
          client.roomMembers(roomId),
          snapshot.room.shared_vocabulary_enabled ? client.sharedWords(roomId) : Promise.resolve([]),
        ]).then(([nextMembers, nextWords]) => {
          if (!current()) return;
          onChangeRef.current(snapshot); setMembers(nextMembers); setWords(nextWords);
        }),
        loadRoomOcrResults(snapshot.session, ocrStateRef.current, controller.signal).then(nextOcr => {
          if (!current()) return;
          ocrStateRef.current = nextOcr;
          setOcrResults(nextOcr.results.slice(-5).reverse());
        }),
      ]);
    } catch (reason) {
      if (current()) throw reason;
    } finally {
      if (refreshControllerRef.current === controller) refreshControllerRef.current = null;
    }
  }

  useEffect(() => {
    ocrStateRef.current = null;
    setOcrResults([]); setMembers([]); setWords([]);
    const refresh = async () => {
      if (refreshControllerRef.current) return;
      try { await load(); }
      catch (reason) { setError(reason instanceof Error ? reason.message : "Chưa tải được dữ liệu phòng."); }
    };
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 5000);
    return () => {
      refreshGenerationRef.current++;
      refreshControllerRef.current?.abort();
      refreshControllerRef.current = null;
      window.clearInterval(timer);
      recorderRef.current?.stop();
      streamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, [room.room_id]);

  useEffect(() => () => {
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
  }, [recordedUrl]);

  async function toggleRecording() {
    if (recording) {
      recorderRef.current?.stop();
      streamRef.current?.getTracks().forEach(track => track.stop());
      setRecording(false);
      return;
    }
    setError(""); setNotice("");
    try {
      if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Trình duyệt hiện tại chưa hỗ trợ ghi hình màn hình (MediaRecorder).");
      }
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      streamRef.current = stream;
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = event => { if (event.data.size > 0) chunks.push(event.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        setRecording(false);
        if (chunks.length) {
          const blob = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
          setRecordedUrl(previous => {
            if (previous) URL.revokeObjectURL(previous);
            return URL.createObjectURL(blob);
          });
          setNotice("Đã hoàn tất ghi hình buổi học. Bạn có thể tải bản ghi về máy.");
        }
      };
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (recorder.state !== "inactive") recorder.stop();
      }, { once: true });
      recorder.start(1000);
      setRecording(true);
      setNotice("Đang ghi hình màn hình buổi học trên trình duyệt…");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể bắt đầu ghi hình buổi học.");
    }
  }

  async function act(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try { await work(); onMutation(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Chưa thực hiện được thao tác."); }
    finally { setBusy(false); }
  }

  return <AppDialog title={room.title} description="Quản lý thành viên, đồng bộ OCR và từ vựng chung của phòng học." onClose={() => { if (!busy) onClose(); }}>
    <p className="app-notice">{room.status === "closed" ? "Phòng đã đóng. Nội dung từ vựng và kết quả OCR được giữ để xem lại." : "Phòng học tự động đồng bộ thành viên, từ vựng chung và kết quả OCR định kỳ; mọi thành viên trong phòng đều có thể ghi hình buổi học trực tiếp trên trình duyệt."}</p>
    <div className="app-dialog-actions">
      <strong>Mã phòng: {room.code}</strong>
      <button className="app-btn" disabled={busy} onClick={() => { void act(async () => { if (!navigator.clipboard) throw new Error("Trình duyệt chưa hỗ trợ sao chép. Bạn có thể chép mã hiển thị."); await navigator.clipboard.writeText(room.code); setNotice("Đã sao chép mã phòng."); }); }}>Sao chép</button>
      <button className="app-btn" disabled={busy} onClick={() => { void act(load); }}>Tải lại</button>
      {editable && (
        <button className="app-btn" disabled={busy} onClick={() => { void toggleRecording(); }}>
          {recording ? "Dừng ghi hình" : "Ghi hình buổi học"}
        </button>
      )}
      {recordedUrl && (
        <a className="app-btn app-btn-primary" href={recordedUrl} download={`lingualive-room-${room.code}.webm`}>
          Tải bản ghi (.webm)
        </a>
      )}
    </div>
    {error && <p className="app-inline-error" role="alert">{error}</p>}
    {notice && <p className="app-muted" role="status">{notice}</p>}
    <h3>Thành viên · {room.member_count}</h3>
    <div className="learner-participant-list">{members.map(member => <div key={member.membership_id}><span>{member.display_name.slice(0, 2).toUpperCase()}</span><strong>{member.display_name}{member.user_id === userId ? " · Bạn" : ""}</strong><small>{member.room_role === "host" ? "Chủ phòng" : "Thành viên"}</small></div>)}</div>
    {ocrResults.length > 0 && <>
      <h3>Kết quả OCR đồng bộ trong phòng · {ocrResults.length} frame gần nhất</h3>
      {ocrResults.map(result => (
        <div className="app-notice" key={result.result_id}>
          <small>Frame #{result.frame_index + 1}</small>
          <p lang={result.language}>{result.ocr.paragraphs.map(p => p.full_text).join(" · ") || "Không tìm thấy chữ trong frame."}</p>
        </div>
      ))}
    </>}
    <h3>Từ vựng chung · {words.length}</h3>
    {!room.shared_vocabulary_enabled && <p className="app-muted">Chủ phòng không bật từ vựng chung cho phòng này.</p>}
    {room.shared_vocabulary_enabled && editable && <form className="app-form" onSubmit={event => { event.preventDefault(); void act(async () => { setTokens([]); setLookupDone(false); const result = await client.lookupLexicon({ language: room.language, text: text.trim() }); setTokens(result.tokens.filter(token => token.entry_id !== null)); setLookupDone(true); }); }}>
      <label>Tra từ để thêm vào phòng<input required maxLength={2000} lang={room.language} value={text} onChange={event => { setText(event.target.value); setTokens([]); setLookupDone(false); }} placeholder={room.language === "zh" ? "输入中文…" : "日本語を入力…"} /></label>
      <button className="app-btn app-btn-primary" disabled={busy || !text.trim()}>Tra từ</button>
    </form>}
    {lookupDone && !tokens.length && <p className="app-muted">Không tìm thấy mục từ trong từ điển đang dùng.</p>}
    {tokens.map((token, index) => <div className="app-notice" key={`${token.entry_id}:${index}`}><strong lang={room.language}>{token.surface}</strong><p>{token.reading?.kana || token.reading?.pinyin}</p><p>{token.meanings.map(meaning => `[${meaning.language.toUpperCase()}] ${meaning.text}`).join("; ")}</p><small>{token.source?.attribution}</small><div className="app-dialog-actions"><button className="app-btn" disabled={busy || !editable} onClick={() => { void act(async () => { if (!token.entry_id || !token.sense_id) return; await client.saveSharedWord(room.room_id, { language: room.language, entry_id: token.entry_id, sense_id: token.sense_id, occurrence: null }); await load(); setNotice("Đã lưu từ vào phòng."); }); }}>Thêm vào từ chung</button></div></div>)}
    {room.shared_vocabulary_enabled && !words.length && <p className="app-muted">Chưa có từ chung trong phòng.</p>}
    {words.map(word => <div className="app-notice" key={word.word_id}><strong lang={word.language}>{word.lemma}</strong><p>{word.reading?.kana || word.reading?.pinyin || word.reading?.romaji}</p><p>{word.meanings.map(meaning => `[${meaning.language.toUpperCase()}] ${meaning.text}`).join("; ")}</p><div className="app-dialog-actions"><button className="app-btn" disabled={busy} onClick={() => { void act(async () => { await client.saveVocabulary({ language: word.language, entry_id: word.entry_id, sense_id: word.sense_id, collection_id: null, occurrence: null }); setNotice("Đã lưu vào thư viện cá nhân."); }); }}>Lưu vào thư viện</button>{editable && (host || word.created_by === userId) && <button className="app-btn" disabled={busy} onClick={() => { void act(async () => { await client.deleteSharedWord(room.room_id, word.word_id); await load(); }); }}>Xóa khỏi phòng</button>}</div></div>)}
    <div className="app-dialog-actions"><button className="app-btn" disabled={busy} onClick={onClose}>Thu gọn</button>{editable && (host ? <button className="app-btn app-btn-danger" disabled={busy} onClick={() => { if (window.confirm("Đóng phòng và kết thúc phiên học chung?")) void act(async () => { onChange(await client.closeRoom(room)); await load(); }); }}>Đóng phòng</button> : <button className="app-btn app-btn-danger" disabled={busy} onClick={() => { void act(async () => { await client.leaveRoom(room.room_id); onChange(null); onClose(); }); }}>Rời phòng</button>)}</div>
  </AppDialog>;
}
