import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { CollectionDTO, SavedWord } from "../api/learning";
import "./SavedVocabulary.css";

type Props = {
  words: SavedWord[];
  pending: boolean;
  onReview: () => void;
  onDelete: (word: string) => void;
  onSpeak: (word: string) => void;
  collections?: CollectionDTO[];
  onCreateCollection?: (title: string, language: "ja" | "zh") => Promise<unknown>;
  onRenameCollection?: (collection: CollectionDTO, title: string) => Promise<unknown>;
  onReviewWords?: (words: SavedWord[]) => void;
  onDeleteRecord?: (word: SavedWord) => Promise<void>;
  onSpeakRecord?: (word: SavedWord) => void;
};

const reviewLabels = { new: "Mới lưu", learning: "Đang ôn", known: "Đã nhớ" };
const languageLabel = (language: string) => language === "ja" ? "Tiếng Nhật" : language === "zh" ? "Tiếng Trung" : language;
const searchable = (text: string) => text.normalize("NFKC").toLocaleLowerCase().trim();

export default function SavedVocabulary({ words, pending, onReview, onDelete, onSpeak, collections = [], onCreateCollection, onRenameCollection, onReviewWords, onDeleteRecord, onSpeakRecord }: Props) {
  const [search, setSearch] = useState("");
  const [language, setLanguage] = useState("all");
  const [reviewState, setReviewState] = useState("all");
  const [collectionId, setCollectionId] = useState("all");
  const [collectionForm, setCollectionForm] = useState<"create" | "rename" | null>(null);
  const [collectionTitle, setCollectionTitle] = useState("");
  const [collectionLanguage, setCollectionLanguage] = useState<"ja" | "zh">("ja");
  const [savingCollection, setSavingCollection] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;
  const busy = pending || savingCollection || deletingId !== null;
  const selectedCollection = collections.find(item => item.collection_id === collectionId);
  const visibleWords = useMemo(() => {
    const needle = searchable(search);
    return words.filter(word => {
      if (language !== "all" && word.language !== language) return false;
      if (reviewState !== "all" && word.review_state !== reviewState) return false;
      if (collectionId === "unfiled" && word.collection_id) return false;
      if (!["all", "unfiled"].includes(collectionId) && word.collection_id !== collectionId) return false;
      return !needle || searchable([word.lemma, word.reading?.kana, word.reading?.romaji, word.reading?.pinyin, ...word.meanings.map(meaning => meaning.text)].filter(Boolean).join(" ")).includes(needle);
    });
  }, [words, search, language, reviewState, collectionId]);

  const resetFilters = () => { setSearch(""); setLanguage("all"); setReviewState("all"); setCollectionId("all"); };
  const remove = async (word: SavedWord) => {
    if (busy) return;
    setDeletingId(word.word_id); setError("");
    try { if (onDeleteRecord) await onDeleteRecord(word); else onDelete(word.lemma); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Chưa xóa được từ. Hãy thử lại."); }
    finally { setDeletingId(null); }
  };
  const submitCollection = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = collectionTitle.trim();
    if (busy || !title) return;
    setSavingCollection(true); setError("");
    try {
      if (collectionForm === "rename" && selectedCollection && onRenameCollection) await onRenameCollection(selectedCollection, title);
      else if (collectionForm === "create" && onCreateCollection) await onCreateCollection(title, collectionLanguage);
      setCollectionForm(null); setCollectionTitle("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Chưa lưu được bộ từ. Hãy thử lại."); }
    finally { setSavingCollection(false); }
  };

  return (
    <section className="saved-vocabulary" aria-labelledby="saved-vocabulary-title" aria-busy={busy}>
      <header className="saved-vocabulary-header">
        <div>
          <div className="saved-vocabulary-heading">
            <h2 id="saved-vocabulary-title">Từ đã lưu</h2>
            <span className="saved-vocabulary-count">{words.length} từ</span>
          </div>
          <p>Xem lại cách đọc, ý nghĩa và những từ bạn đang ôn tập.</p>
        </div>
        <button className="app-btn" type="button" onClick={() => onReviewWords ? onReviewWords(visibleWords) : onReview()} disabled={busy || !visibleWords.length}>
          Ôn tập {visibleWords.length} từ <span aria-hidden="true">↗</span>
        </button>
      </header>

      <div className="saved-vocabulary-filters" role="search" aria-label="Tìm và lọc từ đã lưu">
        <label className="saved-vocabulary-search"><span>Tìm từ</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Từ, cách đọc hoặc ý nghĩa…" autoComplete="off" /></label>
        <label><span>Ngôn ngữ</span><select value={language} onChange={event => setLanguage(event.target.value)}><option value="all">Tất cả</option><option value="ja">Tiếng Nhật</option><option value="zh">Tiếng Trung</option></select></label>
        <label><span>Ôn tập</span><select value={reviewState} onChange={event => setReviewState(event.target.value)}><option value="all">Tất cả trạng thái</option><option value="new">Mới lưu</option><option value="learning">Đang ôn</option><option value="known">Đã nhớ</option></select></label>
        {(collections.length > 0 || onCreateCollection) && <label><span>Bộ từ</span><select value={collectionId} onChange={event => { setCollectionId(event.target.value); setCollectionForm(null); }}><option value="all">Tất cả bộ từ</option><option value="unfiled">Chưa vào bộ từ</option>{collections.map(collection => <option key={collection.collection_id} value={collection.collection_id}>{collection.title} · {languageLabel(collection.language)}</option>)}</select></label>}
      </div>

      {(onCreateCollection || selectedCollection) && <div className="saved-vocabulary-collection-bar">
        <p>{selectedCollection ? `${selectedCollection.title} · ${languageLabel(selectedCollection.language)} · ${selectedCollection.word_count} từ` : "Chọn bộ từ khi lưu một từ mới để sắp xếp thư viện."}</p>
        <div>{selectedCollection && onRenameCollection && <button className="app-btn" type="button" disabled={busy} onClick={() => { setCollectionForm("rename"); setCollectionTitle(selectedCollection.title); setError(""); }}>Đổi tên</button>}{onCreateCollection && <button className="app-btn" type="button" disabled={busy} onClick={() => { setCollectionForm("create"); setCollectionTitle(""); setCollectionLanguage(language === "zh" ? "zh" : "ja"); setError(""); }}>+ Tạo bộ từ</button>}</div>
      </div>}

      {collectionForm && <form className="saved-vocabulary-collection-form" onSubmit={submitCollection}>
        <label><span>{collectionForm === "rename" ? "Tên mới" : "Tên bộ từ"}</span><input value={collectionTitle} onChange={event => setCollectionTitle(event.target.value)} maxLength={120} required autoFocus placeholder="Ví dụ: Những từ trong video hôm nay" disabled={busy} /></label>
        {collectionForm === "create" && <label><span>Ngôn ngữ</span><select value={collectionLanguage} onChange={event => setCollectionLanguage(event.target.value as "ja" | "zh")} disabled={busy}><option value="ja">Tiếng Nhật</option><option value="zh">Tiếng Trung</option></select></label>}
        <button className="app-btn app-btn-primary" type="submit" disabled={busy || !collectionTitle.trim()}>{savingCollection ? "Đang lưu…" : "Lưu bộ từ"}</button>
        <button className="app-btn" type="button" disabled={busy} onClick={() => setCollectionForm(null)}>Hủy</button>
      </form>}

      {error && <p className="app-inline-error" role="alert">{error}</p>}
      <p className="saved-vocabulary-result-count" role="status">{visibleWords.length === words.length ? `${words.length} từ trong thư viện` : `Hiển thị ${visibleWords.length} / ${words.length} từ`}</p>

      {!words.length ? (
        <div className="saved-vocabulary-empty">
          <strong>Bộ từ của bạn đang chờ những khám phá mới</strong>
          <p>Chọn một từ trong phần phiên âm và lưu lại để bắt đầu ôn tập.</p>
        </div>
      ) : !visibleWords.length ? (
        <div className="saved-vocabulary-empty"><strong>Chưa có từ phù hợp</strong><p>Thử cách đọc khác hoặc bỏ bớt bộ lọc để tìm lại từ.</p><button className="app-btn" type="button" onClick={resetFilters}>Xóa bộ lọc</button></div>
      ) : (
        <div className="saved-vocabulary-list">
          {visibleWords.map(word => (
            <article className="saved-vocabulary-row" key={word.word_id}>
              <div className="saved-vocabulary-term">
                <small className="saved-vocabulary-language">{languageLabel(word.language)}</small>
                <strong lang={word.language}>{word.lemma}</strong>
                <span lang={word.language}>{word.reading?.kana || word.reading?.pinyin || word.reading?.romaji || "Chưa có cách đọc"}</span>
              </div>
              <div className="saved-vocabulary-meaning">
                <p>{word.meanings.map(meaning => meaning.text).join("; ")}</p>
                {word.meanings.some(meaning => meaning.origin === "fixture") && <small>Nội dung mẫu</small>}
                {word.collection_id && <small>{collections.find(collection => collection.collection_id === word.collection_id)?.title || "Trong bộ từ"}</small>}
              </div>
              <div className="saved-vocabulary-meta">
                <span className="saved-vocabulary-status" data-state={word.review_state}>{reviewLabels[word.review_state]}</span>
                <div className="saved-vocabulary-actions">
                  <button type="button" onClick={() => onSpeakRecord ? onSpeakRecord(word) : onSpeak(word.lemma)} disabled={!canSpeak} aria-label={`Nghe ${word.lemma}`}>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m11 5-5 4H3v6h3l5 4zM15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12" /></svg>
                    Nghe
                  </button>
                  <button className="saved-vocabulary-delete" type="button" onClick={() => void remove(word)} disabled={busy} aria-label={`Xóa ${word.lemma}`}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5" /></svg>
                    {deletingId === word.word_id ? "Đang xóa…" : "Xóa"}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
