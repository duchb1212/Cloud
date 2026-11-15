import { useCallback, useEffect, useRef, useState } from "react";
import { ApiFailure, learningClient as client, type ApiProfile, type SavedWord, type StudySession, type HistoryItem, type Stats, type CollectionDTO, type VocabularyCreate, type RoomSnapshot } from "../api/learning";
import { IS_COGNITO as COGNITO, cognitoAccessToken, cognitoLogin, cognitoSignUp, tokenClaims, tokenExpiry, cognitoAuthAction } from "../api/auth";
import { finishStudySession } from "../api/sessionLifecycle";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function normalizeProfile(rawProfile: ApiProfile, jwt?: string | null, fallbackEmail?: string): Promise<ApiProfile> {
  if (!COGNITO) return rawProfile;
  const claims = jwt ? tokenClaims(jwt) : {};
  const realEmail = (claims.email || fallbackEmail || localStorage.getItem("lingualive-last-email") || "").trim();
  const pendingKey = realEmail ? `lingualive-pending-name:${realEmail.toLowerCase()}` : "";
  const pendingName = (pendingKey ? localStorage.getItem(pendingKey)?.trim() : "") || claims.name?.trim() || "";
  const subPart = rawProfile.user_id.replace(/^cognito:/, "");
  const isUuidName = !rawProfile.display_name || rawProfile.display_name === subPart || UUID_RE.test(rawProfile.display_name);
  const desiredName = pendingName || (isUuidName && realEmail ? realEmail.split("@")[0] : "");

  let nextProfile = rawProfile;
  if (desiredName && nextProfile.display_name !== desiredName) {
    try {
      nextProfile = await client.updateProfile({
        display_name: desiredName.slice(0, 60),
        timezone: nextProfile.timezone,
        learning_language: nextProfile.learning_language,
        expected_version: nextProfile.version,
      });
      if (pendingKey && pendingName) localStorage.removeItem(pendingKey);
    } catch {
      nextProfile = { ...nextProfile, display_name: desiredName.slice(0, 60) };
    }
  }
  if (realEmail && (!nextProfile.email || nextProfile.email.endsWith("@cognito.invalid"))) {
    nextProfile = { ...nextProfile, email: realEmail, email_verified: true };
  }
  return nextProfile;
}

export default function useLearningApi(enabled: boolean) {
  const [profile, setProfile] = useState<ApiProfile | null>(null);
  const [words, setWords] = useState<SavedWord[]>([]);
  const [collections, setCollections] = useState<CollectionDTO[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [active, setActive] = useState<StudySession | null>(null);
  const activeRef = useRef<StudySession | null>(null);
  const setCurrentSession = useCallback((session: StudySession | null) => { activeRef.current = session; setActive(session); }, []);
  const updateRoom = useCallback((snapshot: RoomSnapshot) => {
    const current = activeRef.current;
    if (current?.session_id === snapshot.session.session_id && current.version <= snapshot.session.version && current.latest_seq <= snapshot.session.latest_seq) setCurrentSession(snapshot.session);
  }, [setCurrentSession]);
  const clearSession = useCallback((sessionId: string) => { if (activeRef.current?.session_id === sessionId) setCurrentSession(null); }, [setCurrentSession]);
  const [busy, setBusy] = useState(0);
  const [restoring, setRestoring] = useState(enabled);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const generation = useRef(0);
  const lock = useRef(false);
  async function refresh() {
    const epoch = generation.current;
    const [rawProfile, nextWords, nextHistory, nextStats, nextCollections] = await Promise.all([client.me(), client.words(), client.history(), client.stats(), client.collections()]);
    const token = COGNITO ? await cognitoAccessToken() : null;
    const nextProfile = await normalizeProfile(rawProfile, token);
    if (epoch !== generation.current) return;
    setProfile(nextProfile); setWords(nextWords); setHistory(nextHistory); setStats(nextStats); setCollections(nextCollections); setUpdatedAt(new Date().toISOString());
  }
  async function run<T>(work: () => Promise<T>): Promise<T> {
    if (lock.current) throw new Error("Đang xử lý thao tác trước, vui lòng chờ.");
    lock.current = true; setBusy(value => value + 1); setError("");
    try { return await work(); }
    catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thực hiện được yêu cầu.");
      if (reason instanceof ApiFailure && (reason.status === 401 || (reason.status === 403 && reason.details.account_status))) { client.clearToken(); setProfile(null); setWords([]); setCollections([]); setHistory([]); setStats(null); setCurrentSession(null); generation.current++; }
      throw reason;
    } finally { lock.current = false; setBusy(value => value - 1); }
  }
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void (async () => {
      try {
        const restored = COGNITO
          ? await (async () => { const t = await cognitoAccessToken(); if (!t) throw new ApiFailure("Chưa đăng nhập.", 401, "AUTH_REQUIRED"); const p = await client.authenticateCognito(t, tokenExpiry(t)); return normalizeProfile(p, t); })()
          : await client.authenticate("session");
        if (cancelled) return; setProfile(restored); await refresh();
      }
      catch (reason) { if (!cancelled && (!(reason instanceof ApiFailure) || reason.status !== 401)) setError(reason instanceof Error ? reason.message : "Chưa kết nối API local."); }
      finally { if (!cancelled) setRestoring(false); }
    })();
    return () => { cancelled = true; generation.current++; };
  }, [enabled]);
  return {
    profile, words, collections, history, stats, active, updatedAt, busy: busy > 0 || restoring, restoring, error, setError, updateRoom, clearSession,
    refresh: () => run(refresh),
    login: (email: string, password: string) => run(async () => {
      if (COGNITO) {
        const t = await cognitoLogin(email, password);
        const rawProfile = await client.authenticateCognito(t, tokenExpiry(t));
        setProfile(await normalizeProfile(rawProfile, t, email));
      } else {
        setProfile(await client.authenticate("login", { email, password }));
      }
      await refresh(); }),
    register: (display_name: string, email: string, password: string) => run(async () => {
      if (display_name.trim() && email.trim()) {
        localStorage.setItem(`lingualive-pending-name:${email.trim().toLowerCase()}`, display_name.trim());
      }
      if (COGNITO) { await cognitoSignUp(email, password); return; }
      await client.registerAccount({ display_name, email, password }); }),
    authAction: (action: string, body: unknown = {}) => run(async () => {
      const result = COGNITO
        ? await cognitoAuthAction(action, body)
        : await client.authAction<{ signed_out?: boolean; accepted?: boolean; delivery_mode?: string }>(action, body);
      if (result.signed_out) { client.clearToken(); setProfile(null); setWords([]); setCollections([]); setHistory([]); setStats(null); setCurrentSession(null); generation.current++; }
      else if (action === "verification/confirm") await refresh();
      return result;
    }),
    updateProfile: (body: unknown) => run(async () => { setProfile(await client.updateProfile(body)); }),
    saveWord: (word: string) => run(async () => { await client.saveWord(word); await refresh(); }),
    saveVocabulary: (body: VocabularyCreate) => run(async () => { const saved = await client.saveVocabulary(body); await refresh(); return saved; }),
    createCollection: (title: string, language: "ja" | "zh") => run(async () => { const collection = await client.createCollection(title, language); await refresh(); return collection; }),
    renameCollection: (collection: CollectionDTO, title: string) => run(async () => { const updated = await client.renameCollection(collection, title); await refresh(); return updated; }),
    deleteWordRecord: (record: SavedWord) => run(async () => { await client.deleteWord(record.word_id); await refresh(); }),
    deleteWord: (word: string) => run(async () => { const record = words.find(item => item.word_id === word) || words.find(item => item.lemma === word); if (record) await client.deleteWord(record.word_id); await refresh(); }),
    reviewWord: (word: string, state: "learning" | "known") => run(async () => { const record = words.find(item => item.word_id === word) || words.find(item => item.lemma === word); if (!record) throw new Error("Không tìm thấy từ đã lưu."); const updated = await client.reviewWord(record, state); setWords(items => items.map(item => item.word_id === updated.word_id ? updated : item)); }),
    startSession: (title: string, language: string) => run(async () => { if (activeRef.current) throw new Error("Hãy rời buổi học hiện tại trước khi mở phiên mới."); const session = await client.createSession(title, language); setCurrentSession(session); return session; }),
    resumeSession: (id: string) => run(async () => { if (activeRef.current) throw new Error("Hãy rời buổi học hiện tại trước khi mở phiên mới."); const session = await client.getSession(id); if (session.status !== "active") throw new Error("Phiên đã kết thúc. Hãy bắt đầu buổi học mới."); if (session.mode !== "solo") throw new Error("Hãy mở phòng nhóm qua phần quản lý phòng học."); setCurrentSession(session); return session; }),
    createRoom: (title: string, language: string, sharedVocabulary: boolean) => run(async () => { if (activeRef.current) throw new Error("Hãy rời buổi học hiện tại trước khi mở phòng khác."); const snapshot = await client.createRoom(title, language, sharedVocabulary); setCurrentSession(snapshot.session); return snapshot; }),
    joinRoom: (code: string) => run(async () => { if (activeRef.current) throw new Error("Hãy rời buổi học hiện tại trước khi mở phòng khác."); const snapshot = await client.joinRoom(code); setCurrentSession(snapshot.session); return snapshot; }),
    endSession: () => run(async () => {
      const current = activeRef.current;
      if (current) { await finishStudySession(current); clearSession(current.session_id); }
      try { await refresh(); } catch { setError("Đã rời buổi học, nhưng chưa tải lại được thư viện và lịch sử."); }
    }),
    logout: () => run(async () => { const current = activeRef.current; if (current) { await finishStudySession(current); clearSession(current.session_id); } await client.logout(); generation.current++; setCurrentSession(null); setProfile(null); setWords([]); setCollections([]); setHistory([]); setStats(null); }),
  };
}
