import { useState } from "react";
import AppDialog from "./AppDialog";

type Word = { id?: string; word: string; reading: string; meaning: string; language?: string };
type Props = { words: Word[]; title: string; onClose: () => void; onReview?: (idOrWord: string, state: "learning" | "known") => Promise<void> };

export default function ReviewCards({ words, title, onClose, onReview }: Props) {
  // Keep the selected deck stable while review responses update the library.
  const [deck] = useState(() => words.map(word => ({ ...word })));
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const current = deck[index];

  const next = async (remembered: boolean) => {
    if (pending || !current) return;
    setPending(true); setError("");
    try {
      if (onReview) await onReview(current.id || current.word, remembered ? "known" : "learning");
      const key = current.id || `${current.language || ""}:${current.word}:${index}`;
      setKnown(items => remembered ? [...new Set([...items, key])] : items.filter(item => item !== key));
      setFlipped(false);
      if (index === deck.length - 1) setDone(true);
      else setIndex(value => value + 1);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Chưa lưu được kết quả ôn tập. Thẻ này vẫn được giữ để bạn thử lại."); }
    finally { setPending(false); }
  };

  return <AppDialog title={title} description={onReview ? "Kết quả được lưu sau mỗi thẻ để bạn tiếp tục ôn tập lần sau." : "Ôn tập nội dung mẫu; kết quả chưa lưu lên máy chủ."} onClose={onClose}>
    {error && <p className="app-inline-error" role="alert">{error}</p>}
    {!deck.length ? <p className="app-notice">Bạn chưa có từ nào trong bộ lọc này. Hãy chọn từ trong phần phiên âm để bắt đầu bộ từ của mình.</p> : done ? <div className="review-summary"><span aria-hidden="true">完</span><h3>Bạn đã đi hết bộ từ!</h3><p>Đã nhớ {known.length} / {deck.length} từ trong lượt ôn này.</p><div className="app-dialog-actions"><button className="app-btn" type="button" onClick={onClose}>Kết thúc</button><button className="app-btn app-btn-primary" type="button" onClick={() => { setIndex(0); setKnown([]); setDone(false); setFlipped(false); setError(""); }}>Ôn lại từ đầu</button></div></div> : <>
      <div className="review-progress" aria-live="polite"><span>Từ {index + 1} / {deck.length}</span><span>{known.length} từ đã nhớ</span></div>
      <button className={`review-flashcard ${flipped ? "is-flipped" : ""}`} type="button" onClick={() => setFlipped(value => !value)} disabled={pending} aria-pressed={flipped} aria-label={flipped ? "Lật thẻ về mặt từ vựng" : "Lật thẻ để xem nghĩa và cách đọc"}>
        <small>{flipped ? "NGHĨA VÀ CÁCH ĐỌC" : "BẠN CÒN NHỚ TỪ NÀY?"}</small>
        <strong lang={flipped ? undefined : current.language}>{flipped ? current.meaning : current.word}</strong>
        <span lang={flipped ? current.language : undefined}>{flipped ? [current.word, current.reading].filter(Boolean).join(" · ") : "Bấm để xem mặt sau"}</span>
      </button>
      <div className="review-decisions"><button className="app-btn" type="button" disabled={pending} onClick={() => void next(false)}>Cần ôn lại</button><button className="app-btn app-btn-primary" type="button" disabled={pending} onClick={() => void next(true)}>{pending ? "Đang lưu…" : "Đã nhớ · Tiếp theo"}</button></div>
    </>}
  </AppDialog>;
}
