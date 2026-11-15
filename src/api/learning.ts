import { cognitoAccessToken, cognitoLogout, tokenExpiry } from "./auth";

export const REAL_API = import.meta.env.VITE_API_MODE !== "preview";
export type ApiProfile = { user_id: string; display_name: string; email: string; email_verified: boolean; roles: string[]; permissions: string[]; status: string; locale: "vi" | "en"; timezone: string; learning_language: string; version: number };
export type SavedWord = { word_id: string; lemma: string; entry_id: string; sense_id: string; language: string; reading: { kana: string | null; romaji: string | null; pinyin: string | null } | null; meanings: { text: string; language: string; origin: string }[]; collection_id: string | null; review_state: "new" | "learning" | "known"; version: number; created_at: string };
export type CollectionDTO = { collection_id: string; title: string; language: string; version: number; created_at: string; word_count: number };
export type Occurrence = { session_id: string; result_id: string; source_id: string; media_time_ms: number; surface: string };
export type VocabularyCreate = { language: string; entry_id: string; sense_id: string; collection_id: string | null; occurrence: Occurrence | null };
export type LexiconToken = { surface: string; start: number; end: number; lemma: string | null; reading: { kana: string | null; romaji: string | null; pinyin: string | null } | null; lemma_reading: string | null; pos: string[]; inflection: string | null; entry_id: string | null; sense_id: string | null; meanings: { language: string; text: string; origin: string }[]; usage_note: string | null; examples: { text: string; translation: string | null; translation_language: string | null; origin: string }[]; source: { provider: string; attribution: string; revision: string | null } | null };
export type LexiconData = { status: "found" | "partial" | "not_found"; language: string; text: string; offset_unit: "unicode_code_point"; normalization: "none"; tokens: LexiconToken[] };
export type RoomDTO = { room_id: string; code: string; title: string; language: string; host_user_id: string; shared_session_id: string; shared_vocabulary_enabled: boolean; status: "open" | "closed"; version: number; created_at: string; closed_at: string | null; member_count: number };
export type RoomSnapshot = { room: RoomDTO; membership: { membership_id: string; room_id: string; user_id: string; room_role: "host" | "member"; joined_at: string; left_at: string | null; capabilities: { can_share_source: boolean; can_close_room: boolean; can_send_ocr: boolean; can_record: boolean } }; session: StudySession };
export type RoomMember = { membership_id: string; user_id: string; room_role: "host" | "member"; joined_at: string; display_name: string };
export type RoomLiveFrame = { data_url: string; width: number; height: number; source_name: string; updated_at: string };
export type RoomChatMessage = { id: string; user_id: string; display_name: string; room_role: "host" | "member"; text: string; created_at: string };
export type RoomLiveState = { frame: RoomLiveFrame | null; messages: RoomChatMessage[] };
export type SharedWord = Omit<SavedWord, "collection_id" | "review_state"> & { created_by: string; owner_user_id: null; room_id: string; scope: "room" };
export type StudySession = { session_id: string; mode: "solo" | "group"; room_id: string | null; owner_user_id: string; title: string; language: string; status: string; version: number; started_at: string; ended_at: string | null; current_source_id: string | null; latest_seq: number };
export type OcrSource = { source_id: string; session_id: string; source_index: number; session_version: number };
export type FrameMetadata = { source_id: string; frame_id: string; frame_index: number; media_time_ms: number; captured_at: string; width_px: number; height_px: number; content_type: string; size_bytes: number };
export type FrameUpload = { upload_id: string; source_id: string; frame_id: string; upload: { method: "PUT"; url: string; headers: Record<string, string>; expires_at: string } };
export type OcrJob = { job_id: string; session_id: string; source_id: string; frame_id: string; frame_index: number; media_time_ms: number; status: "queued" | "processing" | "succeeded" | "failed" | "expired"; result_id: string | null; poll_after_ms: number | null; error: { code: string; message: string; retryable: boolean } | null };
export type OcrBox = { center_x: number; center_y: number; width: number; height: number };
export type OcrResult = { result_id: string; job_id: string; session_id: string; source_id: string; frame_id: string; frame_index: number; media_time_ms: number; seq: number; created_at: string; language: string; provider: string; image: { width_px: number; height_px: number }; ocr: { elapsed_ms: number; paragraphs: { full_text: string; is_vertical: boolean; box: OcrBox; words: { text: string; separator: string; box: OcrBox }[] }[] } };
export type HistoryItem = { session_id: string; title: string; mode: string; language: string; started_at: string; ended_at: string | null; duration_ms: number | null; saved_words_count: number | null; playback_state: string };
export type Stats = { study_duration_ms: number | null; saved_words_count: number | null; streak_days: number | null; weekly_sessions: number | null };
type AuthData = { access_token: string; profile: ApiProfile; auth_provider: "local_password"; expires_at_s: number };
type Page<T> = { items: T[]; next_cursor: string | null };

export class ApiFailure extends Error {
  constructor(message: string, public status: number, public code: string, public details: Record<string, unknown> = {}) { super(message); }
}

class LearningClient {
  private token: string | null = null;
  private expiresAt = 0;
  private refreshing: Promise<ApiProfile> | null = null;
  private authGeneration = 0;
  private subject: string | null = null;
  private async withCookieLock<T>(work: () => Promise<T>): Promise<T> {
    if (typeof navigator !== "undefined" && navigator.locks) return await navigator.locks.request("lingualive-local-auth-cookie", work);
    return await work();
  }
  //new
  private cognito = false;
  async authenticateCognito(accessToken: string, expiresAtS: number) {
    this.token = accessToken; this.expiresAt = expiresAtS; this.cognito = true; this.authGeneration++;
    const profile = await this.me(); this.subject = profile.user_id; return profile;
  }
  //
  async currentCognitoToken() { return this.cognito; }
  private base = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(/\/$/, "");
  private async request<T>(path: string, method = "GET", body?: unknown, key?: string, localAuth = false, retry = true, signal?: AbortSignal): Promise<T> {
    const requiresAccess = !localAuth || /^(verification|email|password\/change|logout-all|admin)/.test(path);
    if (requiresAccess && this.token && !this.cognito && Date.now() / 1000 >= this.expiresAt - 30 && retry) await this.renew();
    //new
    if (this.cognito && requiresAccess) {
      const fresh = await cognitoAccessToken();
      if (fresh) { this.token = fresh; this.expiresAt = tokenExpiry(fresh); }
    }
    //
    const sentToken = this.token;
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (localAuth) headers["X-Local-Client"] = "browser";
    if (requiresAccess && this.token) headers.Authorization = `Bearer ${this.token}`;
    if (key) headers["Idempotency-Key"] = key;
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(localAuth ? `/local-auth/${path}` : `${this.base}${path}`, { method, headers, credentials: "same-origin", signal: controller.signal, body: body === undefined ? undefined : JSON.stringify(body) });
      if (response.status === 204) return undefined as T;
      let envelope;
      try { envelope = await response.json(); }
      catch { throw new ApiFailure("API local chưa phản hồi đúng. Hãy kiểm tra dịch vụ ở cổng 8081.", response.status, "CONNECTION_ERROR"); }
      if (!response.ok) {
        if (response.status === 401 && requiresAccess && sentToken && retry && envelope.error?.code === "TOKEN_EXPIRED") {
          if (sentToken === this.token) await this.renew();
          return this.request<T>(path, method, body, key, localAuth, false, signal);
        }
        throw new ApiFailure(envelope.error?.message || "Không thực hiện được yêu cầu.", response.status, envelope.error?.code || "REQUEST_FAILED", envelope.error?.details || {});
      }
      if (!("data" in envelope)) throw new ApiFailure("Phản hồi API không đúng contract.", 502, "INVALID_RESPONSE");
      return envelope.data as T;
    } catch (error) {
      if (error instanceof ApiFailure) throw error;
      throw new ApiFailure("Mất kết nối API local. Thao tác có thể đã được lưu; hãy tải lại dữ liệu trước khi thử lại.", 0, "CONNECTION_ERROR");
    } finally { window.clearTimeout(timeout); signal?.removeEventListener("abort", abort); }
  }
  private async pages<T>(path: string): Promise<T[]> {
    const items: T[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 200; page++) {
      const data: Page<T> = await this.request(`${path}?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      items.push(...data.items); cursor = data.next_cursor;
      if (!cursor) return items;
    }
    throw new ApiFailure("Dữ liệu vượt giới hạn tải local.", 503, "PAGE_LIMIT");
  }
  async authenticate(action: "login" | "register" | "session", body?: unknown) {
    if (action === "session") return this.renew();
    const data = await this.withCookieLock(() => this.request<AuthData>(action, "POST", body, undefined, true));
    this.token = data.access_token; this.expiresAt = data.expires_at_s; this.subject = data.profile.user_id; return data.profile;
  }
  registerAccount = (body: { display_name: string; email: string; password: string }) =>
    this.request("register", "POST", body, undefined, true);
  private renew(): Promise<ApiProfile> {
    if (this.refreshing) return this.refreshing;
    const generation = this.authGeneration;
    this.refreshing = this.withCookieLock(() => this.request<AuthData>("refresh", "POST", {}, undefined, true, false)).then(data => {
      if (generation !== this.authGeneration) throw new ApiFailure("Phiên đăng nhập đã thay đổi.", 401, "TOKEN_EXPIRED");
      if (this.subject && this.subject !== data.profile.user_id) throw new ApiFailure("Tài khoản ở tab khác đã thay đổi. Vui lòng tải lại trang.", 401, "TOKEN_EXPIRED");
      this.token = data.access_token; this.expiresAt = data.expires_at_s; this.subject = data.profile.user_id; return data.profile;
    }).catch(error => { if (generation === this.authGeneration && error instanceof ApiFailure && [401, 403].includes(error.status)) this.clearToken(); throw error; }).finally(() => { this.refreshing = null; });
    return this.refreshing;
  }
  async logout() { if (this.cognito) { cognitoLogout(); this.clearToken(); return; } if (this.refreshing) { try { await this.refreshing; } catch { /* Still revoke the cookie. */ } } await this.withCookieLock(() => this.request("logout", "POST", undefined, undefined, true)); this.clearToken(); }
  clearToken() { this.token = null; this.subject = null; this.expiresAt = 0; this.authGeneration++; this.cognito = false;}
  authAction = <T = { accepted: boolean; delivery_mode: string }>(action: string, body: unknown = {}) => this.request<T>(action, "POST", body, undefined, true);
  me = () => this.request<ApiProfile>("/me");
  updateProfile = (body: unknown) => this.request<ApiProfile>("/me", "PATCH", body);
  words = () => this.pages<SavedWord>("/vocabulary");
  history = () => this.pages<HistoryItem>("/history");
  stats = () => this.request<Stats>("/stats");
  saveWord = (word: string) => this.request<SavedWord>("/vocabulary", "POST", { language: "ja", entry_id: `sample:v1:${encodeURIComponent(word)}`, sense_id: "sample:v1:meaning", collection_id: null, occurrence: null }, crypto.randomUUID());
  saveVocabulary = (body: VocabularyCreate) => this.request<SavedWord>("/vocabulary", "POST", body, crypto.randomUUID());
  lookupLexicon = (body: { language: string; text: string; session_id?: string; result_id?: string; paragraph_index?: number }, signal?: AbortSignal) => this.request<LexiconData>("/lexicon/lookups", "POST", body, undefined, false, true, signal);
  collections = () => this.pages<CollectionDTO>("/collections");
  createCollection = (title: string, language: string) => this.request<CollectionDTO>("/collections", "POST", { title, language }, crypto.randomUUID());
  renameCollection = (collection: CollectionDTO, title: string) => this.request<CollectionDTO>(`/collections/${collection.collection_id}`, "PATCH", { title, expected_version: collection.version });
  createRoom = (title: string, language: string, shared_vocabulary_enabled = true) => this.request<RoomSnapshot>("/rooms", "POST", { title, language, shared_vocabulary_enabled }, crypto.randomUUID());
  joinRoom = (code: string) => this.request<RoomSnapshot>("/rooms/join", "POST", { code }, crypto.randomUUID());
  getRoom = (roomId: string) => this.request<RoomSnapshot>(`/rooms/${roomId}`);
  roomMembers = (roomId: string) => this.pages<RoomMember>(`/rooms/${roomId}/members`);
  getRoomLive = (roomId: string, signal?: AbortSignal) => this.request<RoomLiveState>(`/rooms/${roomId}/live`, "GET", undefined, undefined, false, true, signal);
  putRoomFrame = (roomId: string, body: { data_url: string | null; width?: number; height?: number; source_name?: string }) => this.request<{ accepted: boolean }>(`/rooms/${roomId}/frame`, "PUT", body);
  sendRoomChat = (roomId: string, text: string) => this.request<RoomChatMessage>(`/rooms/${roomId}/chat`, "POST", { text });
  leaveRoom = (roomId: string) => this.request<{ room_id: string; membership_id: string; left_at: string }>(`/rooms/${roomId}/leave`, "POST", undefined, crypto.randomUUID());
  closeRoom = (room: RoomDTO) => this.request<RoomSnapshot>(`/rooms/${room.room_id}/close`, "POST", { expected_version: room.version }, crypto.randomUUID());
  sharedWords = (roomId: string) => this.pages<SharedWord>(`/rooms/${roomId}/vocabulary`);
  saveSharedWord = (roomId: string, body: Omit<VocabularyCreate, "collection_id">) => this.request<SharedWord>(`/rooms/${roomId}/vocabulary`, "POST", body, crypto.randomUUID());
  deleteSharedWord = (roomId: string, wordId: string) => this.request<void>(`/rooms/${roomId}/vocabulary/${wordId}`, "DELETE");
  deleteWord = (id: string) => this.request<void>(`/vocabulary/${id}`, "DELETE");
  reviewWord = (word: SavedWord, review_state: "learning" | "known") => this.request<SavedWord>(`/vocabulary/${word.word_id}/review`, "PATCH", { review_state, expected_version: word.version });
  createSession = (title: string, language: string) => this.request<StudySession>("/sessions", "POST", { mode: "solo", title, language }, crypto.randomUUID());
  getSession = (id: string) => this.request<StudySession>(`/sessions/${id}`);
  endSession = async (session: StudySession) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await this.getSession(session.session_id);
      try { return await this.request<StudySession>(`/sessions/${session.session_id}/end`, "POST", { expected_version: current.version }, crypto.randomUUID()); }
      catch (error) { if (!(error instanceof ApiFailure) || error.code !== "VERSION_CONFLICT" || attempt === 2) throw error; }
    }
    throw new ApiFailure("Phiên học đang thay đổi. Vui lòng thử lại.", 409, "VERSION_CONFLICT");
  };
  registerSource = (sessionId: string, body: unknown, key: string, signal?: AbortSignal) => this.request<OcrSource>(`/sessions/${sessionId}/sources`, "POST", body, key, false, true, signal);
  createUpload = (sessionId: string, body: FrameMetadata, key: string, signal?: AbortSignal) => this.request<FrameUpload>(`/sessions/${sessionId}/uploads`, "POST", body, key, false, true, signal);
  createJob = (sessionId: string, upload: FrameUpload, key: string, signal?: AbortSignal) => this.request<OcrJob>(`/sessions/${sessionId}/ocr-jobs`, "POST", { upload_id: upload.upload_id, frame_id: upload.frame_id }, key, false, true, signal);
  getJob = (id: string, signal?: AbortSignal) => this.request<OcrJob>(`/ocr-jobs/${id}`, "GET", undefined, undefined, false, true, signal);
  getResult = (id: string, signal?: AbortSignal) => this.request<OcrResult>(`/results/${id}`, "GET", undefined, undefined, false, true, signal);
  resultPage = (sessionId: string, throughSeq: number, cursor?: string, options: { afterSeq?: number; sourceId?: string; signal?: AbortSignal } = {}) => {
    const query = new URLSearchParams({ through_seq: String(throughSeq), limit: "20" });
    if (cursor) query.set("cursor", cursor);
    if (options.afterSeq !== undefined) query.set("after_seq", String(options.afterSeq));
    if (options.sourceId) query.set("source_id", options.sourceId);
    return this.request<{ items: Pick<OcrResult, "result_id" | "source_id" | "seq">[]; next_cursor: string | null; through_seq: number }>(`/sessions/${sessionId}/results?${query}`, "GET", undefined, undefined, false, true, options.signal);
  };
    //new
  async putFrame(upload: FrameUpload, content: Blob, signal?: AbortSignal) {
    const url = new URL(upload.upload.url);
    const bucket = (import.meta.env.VITE_S3_BUCKET as string | undefined)?.trim();
    const local = url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
        && url.pathname.startsWith("/local-uploads/") && !url.search && !url.hash;
    const isAwsS3Host = /^(?:[a-z0-9.-]+\.)?s3[.-][a-z0-9.-]*amazonaws\.com$/i.test(url.hostname);
    const hasFramesPath = url.pathname.startsWith("/frames/tmp/") || /^\/[a-z0-9.-]+\/frames\/tmp\//i.test(url.pathname);
    const bucketMatches = !bucket || url.hostname.startsWith(bucket + ".s3") || url.pathname.startsWith("/" + bucket + "/frames/tmp/");
    const s3 = url.protocol === "https:" && isAwsS3Host && hasFramesPath && bucketMatches && !url.hash;
    if ((!local && !s3) || url.username || url.password || upload.upload.method !== "PUT")
        throw new ApiFailure("Địa chỉ tải frame không được hỗ trợ.", 502, "INVALID_RESPONSE");
    const controller = new AbortController(), abort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = window.setTimeout(abort, 15000);
    try {
        const response = await fetch(url, { method: "PUT", headers: upload.upload.headers, body: content, signal: controller.signal, credentials: "omit" });
        if (!response.ok) {
            if (s3) throw new ApiFailure("Chưa tải được frame lên kho lưu trữ.", response.status, "REQUEST_FAILED");
            const data = await response.json(); throw new ApiFailure(data.error?.message || "Chưa tải được frame.", response.status, data.error?.code || "REQUEST_FAILED");
        }
        if (local ? response.status !== 204 : response.status !== 200 && response.status !== 204) throw new ApiFailure("Phản hồi upload không hợp lệ.", 502, "INVALID_RESPONSE");
    } catch (error) { if (error instanceof ApiFailure) throw error; throw new ApiFailure("Mất kết nối khi tải frame. Hãy thử lại.", 0, "CONNECTION_ERROR"); }
    finally { window.clearTimeout(timeout); signal?.removeEventListener("abort", abort); }
  }
  /*async putFrame(upload: FrameUpload, content: Blob, signal?: AbortSignal) {
    const url = new URL(upload.upload.url);
    if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !url.pathname.startsWith("/local-uploads/") || url.username || url.password || url.search || url.hash || upload.upload.method !== "PUT") throw new ApiFailure("Địa chỉ tải frame không được hỗ trợ.", 502, "INVALID_RESPONSE");
    const controller = new AbortController(), abort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = window.setTimeout(abort, 15000);
    try {
      const response = await fetch(url, { method: "PUT", headers: upload.upload.headers, body: content, signal: controller.signal, credentials: "omit" });
      if (!response.ok) { const data = await response.json(); throw new ApiFailure(data.error?.message || "Chưa tải được frame.", response.status, data.error?.code || "REQUEST_FAILED"); }
      if (response.status !== 204) throw new ApiFailure("Phản hồi upload không hợp lệ.", 502, "INVALID_RESPONSE");
    } catch (error) { if (error instanceof ApiFailure) throw error; throw new ApiFailure("Mất kết nối khi tải frame. Hãy thử lại.", 0, "CONNECTION_ERROR"); }
    finally { window.clearTimeout(timeout); signal?.removeEventListener("abort", abort); }
  }
  */
}
export const learningClient = new LearningClient();
