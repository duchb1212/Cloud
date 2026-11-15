import { useCallback, useEffect, useRef, useState } from "react";
import TranscriptVocabulary from "./components/TranscriptVocabulary";
import AppDialog from "./components/AppDialog";
import AccountPanels, { type AccountView, type UserProfile } from "./components/AccountPanels";
import ReviewCards from "./components/ReviewCards";
import SavedVocabulary from "./components/SavedVocabulary";
import useRoomMedia from "./hooks/useRoomMedia";
import useLearningApi from "./hooks/useLearningApi";
import useOcrCapture from "./hooks/useOcrCapture";
import useRoomSync from "./hooks/useRoomSync";
import { OcrOverlay, OcrTranscript, OcrHistory } from "./components/OcrContent";
import { REAL_API, learningClient, type RoomSnapshot } from "./api/learning";
import RoomManagement from "./components/RoomManagement";
import "./userFeatures.css";

type IconName =
  | "book"
  | "camera"
  | "captions"
  | "chevron"
  | "clock"
  | "copy"
  | "grid"
  | "headphones"
  | "history"
  | "logout"
  | "menu"
  | "message"
  | "mic"
  | "moon"
  | "more"
  | "people"
  | "play"
  | "plus"
  | "send"
  | "settings"
  | "sparkles"
  | "sun"
  | "user"
  | "volume"
  | "x";

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    book: (
      <>
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5z" />
        <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5a2.5 2.5 0 0 1 2.5 2.5z" />
      </>
    ),
    camera: (
      <>
        <path d="M14 9.5 19 7v10l-5-2.5z" />
        <rect x="3" y="5" width="11" height="14" rx="3" />
      </>
    ),
    captions: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="3" />
        <path d="M7 10h4M7 14h3M14 10h3M13 14h4" />
      </>
    ),
    chevron: <path d="m9 18 6-6-6-6" />,
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    copy: (
      <>
        <rect x="8" y="8" width="11" height="11" rx="2" />
        <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
      </>
    ),
    grid: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="2" />
        <rect x="14" y="3" width="7" height="7" rx="2" />
        <rect x="3" y="14" width="7" height="7" rx="2" />
        <rect x="14" y="14" width="7" height="7" rx="2" />
      </>
    ),
    headphones: (
      <>
        <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
        <path d="M4 14a2 2 0 0 1 2-2h1v7H6a2 2 0 0 1-2-2zM20 14a2 2 0 0 0-2-2h-1v7h1a2 2 0 0 0 2-2z" />
      </>
    ),
    history: (
      <>
        <path d="M4.9 5.3A9 9 0 1 1 3 12" />
        <path d="M3 5v5h5M12 7v5l3 2" />
      </>
    ),
    logout: (
      <>
        <path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4M14 8l4 4-4 4M18 12H9" />
      </>
    ),
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
    message: (
      <>
        <path d="M20 15a3 3 0 0 1-3 3H9l-5 3v-6a3 3 0 0 1-1-2V7a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3z" />
        <path d="M8 10h.01M12 10h.01M16 10h.01" />
      </>
    ),
    mic: (
      <>
        <rect x="9" y="3" width="6" height="12" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" />
      </>
    ),
    moon: <path d="M20 15.2A8.5 8.5 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2z" />,
    more: (
      <>
        <circle cx="5" cy="12" r="1" fill="currentColor" />
        <circle cx="12" cy="12" r="1" fill="currentColor" />
        <circle cx="19" cy="12" r="1" fill="currentColor" />
      </>
    ),
    people: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 5.5a3 3 0 0 1 0 5.5M17 14a5 5 0 0 1 4 5" />
      </>
    ),
    play: <path d="m9 7 8 5-8 5z" />,
    plus: <path d="M12 5v14M5 12h14" />,
    send: <path d="m21 3-7 18-4-7-7-4zM10 14 21 3" />,
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6 1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1z" />
      </>
    ),
    sparkles: (
      <>
        <path d="m12 3 1.1 3.4L16.5 8l-3.4 1.1L12 12.5l-1.1-3.4L7.5 8l3.4-1.6z" />
        <path d="m18 14 .7 2.3L21 17l-2.3.7L18 20l-.7-2.3L15 17l2.3-.7z" />
      </>
    ),
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </>
    ),
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </>
    ),
    volume: (
      <>
        <path d="M11 5 6 9H3v6h3l5 4zM15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12" />
      </>
    ),
    x: <path d="m6 6 12 12M18 6 6 18" />,
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

type MotionButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  magnetic?: boolean;
};

function MotionButton({ magnetic = false, className = "", onPointerMove, onPointerLeave, ...props }: MotionButtonProps) {
  const handleMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    event.currentTarget.style.setProperty("--spot-x", `${x}px`);
    event.currentTarget.style.setProperty("--spot-y", `${y}px`);
    onPointerMove?.(event);
  };

  const handleLeave = (event: React.PointerEvent<HTMLButtonElement>) => {
    event.currentTarget.style.setProperty("--mag-x", "0px");
    event.currentTarget.style.setProperty("--mag-y", "0px");
    event.currentTarget.style.setProperty("--tilt-x", "0deg");
    event.currentTarget.style.setProperty("--tilt-y", "0deg");
    onPointerLeave?.(event);
  };

  return <button className={`motion-button ${className}`} onPointerMove={handleMove} onPointerLeave={handleLeave} {...props} />;
}

function SplitText({ children, className = "" }: { children: string; className?: string }) {
  return (
    <span className={`split-text ${className}`} aria-label={children}>
      {children.split(" ").map((word, index) => (
        <span className={word.toLowerCase().includes("hình") ? "accent-word" : ""} aria-hidden="true" key={`${word}-${index}`} style={{ "--word-index": index } as React.CSSProperties}>
          {word}&nbsp;
        </span>
      ))}
    </span>
  );
}

function SpotlightTracking() {
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      const card = event.target.closest<HTMLElement>(".spotlight-card");
      if (!card) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--spot-x", `${event.clientX - rect.left}px`);
      card.style.setProperty("--spot-y", `${event.clientY - rect.top}px`);
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, []);
  return null;
}

function ThemeToggle({ darkMode, onToggle, label }: { darkMode: boolean; onToggle: (event: React.MouseEvent<HTMLButtonElement>) => void; label: string }) {
  return (
    <MotionButton className="theme-toggle" onClick={onToggle} aria-label={label}>
      <span className="theme-icon"><Icon name={darkMode ? "sun" : "moon"} size={18} /></span>
    </MotionButton>
  );
}

function tiltCard(event: React.PointerEvent<HTMLButtonElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  event.currentTarget.style.setProperty("--tilt-y", `${((x / rect.width) - 0.5) * 3}deg`);
  event.currentTarget.style.setProperty("--tilt-x", `${((0.5 - y / rect.height) * 3)}deg`);
}

const transcript = [
  {
    time: "01:42",
    japanese: "すみません、この近くにおすすめのカフェはありますか？",
    reading: "Sumimasen, kono chikaku ni osusume no kafe wa arimasu ka?",
    translation: "Xin lỗi, gần đây có quán cà phê nào bạn đề xuất không?",
  },
  {
    time: "01:49",
    japanese: "はい、角を曲がったところに静かな喫茶店があります。",
    reading: "Hai, kado o magatta tokoro ni shizuka na kissaten ga arimasu.",
    translation: "Có, ngay sau khi rẽ ở góc đường có một quán cà phê yên tĩnh.",
  },
];

const words = [
  { word: "喫茶店", reading: "きっさてん", meaning: "quán cà phê", color: "coral" },
  { word: "おすすめ", reading: "osusume", meaning: "đề xuất", color: "violet" },
  { word: "静か", reading: "しずか", meaning: "yên tĩnh", color: "green" },
];

const detectedWords = [
  { word: "居酒屋", reading: "いざかや · izakaya", meaning: "quán nhậu", color: "coral" },
  { word: "営業中", reading: "えいぎょうちゅう", meaning: "đang mở cửa", color: "green" },
];

function pronounce(word: string, rate = 0.85, language = "ja") {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance(word);
  speech.lang = language === "zh" ? "zh-CN" : "ja-JP";
  speech.rate = rate;
  window.speechSynthesis.speak(speech);
}

const previousSessions = [
  { date: "Hôm qua, 20:30", title: "Khám phá Tokyo về đêm", language: "Tiếng Nhật · N4", duration: "38 phút", words: 12 },
  { date: "12 tháng 6, 19:15", title: "Gọi món tại Paris", language: "Tiếng Pháp · A2", duration: "24 phút", words: 8 },
  { date: "09 tháng 6, 08:40", title: "Một ngày ở New York", language: "Tiếng Anh · B1", duration: "42 phút", words: 17 },
];

type Language = "vi" | "en";
type HistoryRow = { date: string; title: string; language: string; duration: string; words: number | string; mode?: string; session_id?: string; ended_at?: string | null };

const copy = {
  vi: {
    rooms: "Phòng học",
    library: "Thư viện",
    history: "Lịch sử",
    streak: "ngày liên tiếp",
    account: "Tài khoản",
    profile: "Hồ sơ cá nhân",
    settings: "Cài đặt tài khoản",
    appearance: "Giao diện",
    light: "Sáng",
    dark: "Tối",
    language: "Ngôn ngữ",
    logout: "Đăng xuất",
    loginEyebrow: "HỌC NGÔN NGỮ QUA MỌI KHUNG HÌNH",
    loginTitle: "Chào mừng bạn trở lại",
    loginSubtitle: "Tiếp tục hành trình học ngôn ngữ theo cách tự nhiên nhất.",
    email: "Địa chỉ email",
    password: "Mật khẩu",
    remember: "Ghi nhớ đăng nhập",
    forgot: "Quên mật khẩu?",
    login: "Đăng nhập",
    or: "hoặc tiếp tục với",
    noAccount: "Chưa có tài khoản?",
    signup: "Đăng ký miễn phí",
    quote: "Mỗi khung hình là một cơ hội để hiểu thêm một ngôn ngữ mới.",
    ready: "Sẵn sàng luyện tập",
    heroTitle: "Hôm nay bạn muốn\nhọc theo cách nào?",
    heroText: "Học từ mọi video với phụ đề, phiên âm và từ vựng được nhận diện bằng OCR theo thời gian thực.",
    solo: "Học một mình",
    create: "Tạo phòng mới",
    join: "Tham gia phòng",
    logs: "Nhật ký đã học",
    start: "Bắt đầu học",
    createAction: "Tạo phòng",
    joinAction: "Nhập mã phòng",
    historyAction: "Xem lịch sử",
  },
  en: {
    rooms: "Study rooms",
    library: "Library",
    history: "History",
    streak: "day streak",
    account: "Account",
    profile: "Personal profile",
    settings: "Account settings",
    appearance: "Appearance",
    light: "Light",
    dark: "Dark",
    language: "Language",
    logout: "Log out",
    loginEyebrow: "LEARN A LANGUAGE FROM EVERY FRAME",
    loginTitle: "Welcome back",
    loginSubtitle: "Continue your journey to learning languages naturally.",
    email: "Email address",
    password: "Password",
    remember: "Remember me",
    forgot: "Forgot password?",
    login: "Sign in",
    or: "or continue with",
    noAccount: "New to LinguaLive?",
    signup: "Create a free account",
    quote: "Every frame is an opportunity to understand a new language.",
    ready: "Ready to practice",
    heroTitle: "How would you like\nto learn today?",
    heroText: "Learn from any video with real-time OCR-powered subtitles, transcripts and vocabulary.",
    solo: "Learn solo",
    create: "Create a room",
    join: "Join a room",
    logs: "Learning history",
    start: "Start learning",
    createAction: "Create room",
    joinAction: "Enter room code",
    historyAction: "View history",
  },
};

export default function App() {
  const api = useLearningApi(REAL_API);
  const [previewAuthenticated, setAuthenticated] = useState(() => !REAL_API && localStorage.getItem("lingualive-auth") === "true");
  const authenticated = REAL_API ? !!api.profile : previewAuthenticated;
  const [previewProfile, setProfile] = useState<UserProfile>(() => {
    const fallback = { name: "Mai Anh", email: "mai.anh@example.com", timezone: "Asia/Ho_Chi_Minh", learningLanguage: "ja" };
    try { const saved = JSON.parse(localStorage.getItem("lingualive-demo-profile") || "null"); return saved && typeof saved.name === "string" && typeof saved.email === "string" ? { ...fallback, ...saved } : fallback; } catch { return fallback; }
  });
  const profile: UserProfile = REAL_API ? { name: api.profile?.display_name || "Người học", email: api.profile?.email || "", timezone: api.profile?.timezone || "Asia/Ho_Chi_Minh", learningLanguage: api.profile?.learning_language || "ja" } : previewProfile;
  const [accountView, setAccountView] = useState<AccountView | null>(null);
  const [roomRole, setRoomRole] = useState<"host" | "member">("host");
  const [roomTool, setRoomTool] = useState<"source" | "participants" | null>(null);
  const [review, setReview] = useState<"ja" | "zh" | "fr" | "en" | null>(null);
  const [reviewIds, setReviewIds] = useState<string[] | null>(null);
  const [managedRoom, setManagedRoom] = useState<RoomSnapshot | null>(null);
  const [roomManagementOpen, setRoomManagementOpen] = useState(false);
  const [roomPending, setRoomPending] = useState(false);
  const [roomRecording, setRoomRecording] = useState(false);
  const [roomRecordedUrl, setRoomRecordedUrl] = useState<string | null>(null);
  const [roomRecordNotice, setRoomRecordNotice] = useState("");
  const roomRecorderRef = useRef<MediaRecorder | null>(null);
  const roomRecordStreamRef = useRef<MediaStream | null>(null);
  const [groupLanguage, setGroupLanguage] = useState("ja");
  const [sharedVocabularyEnabled, setSharedVocabularyEnabled] = useState(true);
  const [historyDetail, setHistoryDetail] = useState<HistoryRow | null>(null);
  const [chatDraft, setChatDraft] = useState("");
  const [localMessages, setLocalMessages] = useState<{ id: string; text: string; time: string }[]>([]);
  const [copyError, setCopyError] = useState("");
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem("lingualive-theme");
    return saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [language, setLanguage] = useState<Language>(() => (localStorage.getItem("lingualive-language") as Language) || "vi");
  const [accountMenu, setAccountMenu] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [screen, setScreen] = useState<"lobby" | "room" | "history" | "library">("lobby");
  const [dialog, setDialog] = useState<"create" | "join" | null>(null);
  const [roomMode, setRoomMode] = useState<"solo" | "group">("group");
  const [roomTitle, setRoomTitle] = useState("Khám phá Tokyo về đêm");
  const [joinCode, setJoinCode] = useState("");
  const [playing, setPlaying] = useState(false);
  const [panel, setPanel] = useState<"transcript" | "chat">("transcript");
  const [previewSavedWords, setSavedWords] = useState(words);
  const savedWords: { id?: string; language?: string; word: string; reading: string; meaning: string; color: string }[] = REAL_API ? api.words.map(item => ({ id: item.word_id, language: item.language, word: item.lemma, reading: item.reading?.kana || item.reading?.pinyin || item.reading?.romaji || "", meaning: item.meanings.map(value => value.text).join("; "), color: "coral" })) : previewSavedWords;
  const openReview = (value: "ja" | "zh" | "fr" | "en", ids: string[] | null = null) => { setReviewIds(ids); setReview(value); };
  const realReviewWords = api.words.filter(item => reviewIds ? reviewIds.includes(item.word_id) : item.language === review).map(item => ({ id: item.word_id, language: item.language, word: item.lemma, reading: item.reading?.kana || item.reading?.pinyin || item.reading?.romaji || "", meaning: item.meanings.map(value => value.text).join("; ") }));
  const libraryDecks = REAL_API ? [
    ...(["ja", "zh"] as const).map((code, index) => { const items = api.words.filter(word => word.language === code); return { id: code, title: code === "ja" ? "Tiếng Nhật" : "Tiếng Trung", count: items.length, level: "CÁ NHÂN", tone: index ? "violet" : "green", language: code, ids: items.map(item => item.word_id), progress: items.length ? Math.round(100 * items.filter(item => item.review_state === "known").length / items.length) : 0 }; }),
    ...api.collections.map((collection, index) => { const items = api.words.filter(word => word.collection_id === collection.collection_id); return { id: collection.collection_id, title: collection.title, count: items.length, level: collection.language === "ja" ? "NHẬT" : "TRUNG", tone: index % 2 ? "green" : "coral", language: collection.language === "zh" ? "zh" as const : "ja" as const, ids: items.map(item => item.word_id), progress: items.length ? Math.round(100 * items.filter(item => item.review_state === "known").length / items.length) : 0 }; }),
  ] : [
    { id: "ja", title: "Tiếng Nhật giao tiếp", count: 48, level: "N4", tone: "green", language: "ja" as const, ids: [] as string[], progress: 73 },
    { id: "fr", title: "Tiếng Pháp du lịch", count: 31, level: "A2", tone: "coral", language: "fr" as const, ids: [] as string[], progress: 56 },
    { id: "en", title: "Tiếng Anh hằng ngày", count: 45, level: "B1", tone: "violet", language: "en" as const, ids: [] as string[], progress: 70 },
  ];
  const sessionHistory: HistoryRow[] = REAL_API ? api.history.map(item => ({ session_id: item.session_id, mode: item.mode, ended_at: item.ended_at, date: new Date(item.started_at).toLocaleString(language === "vi" ? "vi-VN" : "en-US"), title: item.title, language: item.language === "ja" ? "Tiếng Nhật" : "Tiếng Trung", duration: item.duration_ms === null ? "Đang học" : `${Math.round(item.duration_ms / 1000)} giây`, words: item.saved_words_count ?? "—" })) : previousSessions;
  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [copied, setCopied] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [email, setEmail] = useState("");
  const [loginStatus, setLoginStatus] = useState<"idle" | "loading" | "done">("idle");
  const [tipIndex, setTipIndex] = useState(0);
  const realGroup = REAL_API && roomMode === "group" && managedRoom !== null;
  const applyRoomSnapshot = useCallback((snapshot: RoomSnapshot) => {
    setManagedRoom(previous => {
      if (!previous || previous.room.room_id !== snapshot.room.room_id) return previous;
      if (previous.room.version > snapshot.room.version || previous.session.version > snapshot.session.version || previous.session.latest_seq > snapshot.session.latest_seq) return previous;
      return snapshot;
    });
    api.updateRoom(snapshot);
  }, [api.updateRoom]);
  const roomCode = REAL_API && managedRoom ? managedRoom.room.code : roomRole === "member" && joinCode.trim() ? joinCode.trim() : "LINGO-3821";
  const roomSync = useRoomSync({ enabled: realGroup && authenticated && screen === "room", value: managedRoom, roomCode, onSnapshot: applyRoomSnapshot });
  const canShareSource = !realGroup || (managedRoom.room.status === "open" && managedRoom.membership.left_at === null && managedRoom.membership.capabilities.can_share_source);
  const canSendOcr = !realGroup || (managedRoom.room.status === "open" && managedRoom.membership.left_at === null && managedRoom.membership.capabilities.can_send_ocr);
  const media = useRoomMedia(authenticated && screen === "room");
  const ocr = useOcrCapture({ enabled: REAL_API && authenticated && screen === "room" && canSendOcr && api.active?.status === "active", session: api.active, source: media.source, sourceToken: media.sourceToken, videoRef: media.videoRef, onAuthError: () => { void api.refresh().catch(() => undefined); } });
  const groupSourceId = realGroup && managedRoom ? (roomRole === "host" && media.source ? ocr.sourceId : managedRoom.session.current_source_id) : null;
  const roomResults = realGroup ? [...new Map([...roomSync.results, ...ocr.results].filter(result => result.session_id === managedRoom.session.session_id && result.source_id === groupSourceId).map(result => [result.result_id, result])).values()].sort((a, b) => a.seq - b.seq).slice(-60) : ocr.results;
  const memberLiveFrame = !media.source && roomMode === "group" && roomSync.liveFrame?.data_url ? roomSync.liveFrame : null;

  useEffect(() => {
    if (screen !== "room" || roomMode !== "group" || roomRole !== "host" || !media.source) return;
    const canvas = document.createElement("canvas");
    let cancelled = false;
    let inFlight = false;
    const tick = async () => {
      if (cancelled || inFlight) return;
      const video = media.videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      inFlight = true;
      try {
        const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
        const width = Math.max(1, Math.round(video.videoWidth * scale));
        const height = Math.max(1, Math.round(video.videoHeight * scale));
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, width, height);
        const data_url = canvas.toDataURL("image/jpeg", 0.58);
        await roomSync.publishFrame({ data_url, width, height, source_name: media.name || "Màn hình chủ phòng" });
      } catch { /* ignore transient canvas/network errors */ }
      finally { inFlight = false; }
    };
    void tick();
    const interval = window.setInterval(() => { void tick(); }, 1100);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      void roomSync.publishFrame({ data_url: null });
    };
  }, [screen, roomMode, roomRole, media.source, media.name, media.videoRef, roomSync.publishFrame]);
  const text = copy[language];
  const saveProfile = async (next: UserProfile) => {
    if (REAL_API && api.profile) { await api.updateProfile({ display_name: next.name, timezone: next.timezone, learning_language: next.learningLanguage, expected_version: api.profile.version }); return; }
    setProfile(next); localStorage.setItem("lingualive-demo-profile", JSON.stringify(next));
  };
  const uiAction = (work: Promise<unknown>) => { void work.catch(() => undefined); };
  const saveWord = (word: { word: string; reading: string; meaning: string; color: string }) => {
    if (REAL_API) { uiAction(api.saveWord(word.word)); return; }
    setSavedWords(current => current.some(item => item.word === word.word) ? current : [...current, word]);
  };
  const removeWord = (word: string) => { if (REAL_API) uiAction(api.deleteWord(word)); else setSavedWords(current => current.filter(item => item.word !== word)); };
  const inspectedWord = REAL_API ? savedWords.find(item => (item.id || item.word) === selectedWord) || (!media.source ? detectedWords.find(item => item.word === selectedWord) : undefined) : [...detectedWords, ...savedWords].find(item => item.word === selectedWord);

  useEffect(() => {
    if (!realGroup || screen !== "room" || !managedRoom) return;
    if (roomSync.accessLost || managedRoom.room.status === "closed" || managedRoom.membership.left_at !== null) {
      if (roomRecorderRef.current?.state === "recording") roomRecorderRef.current.stop();
      roomRecordStreamRef.current?.getTracks().forEach(track => track.stop()); setRoomRecording(false);
    }
    if (roomSync.accessLost) {
      ocr.stop(); media.stop(); api.clearSession(managedRoom.session.session_id);
      api.setError("Bạn không còn quyền tham gia phòng này. Hãy nhập mã để tham gia lại nếu phòng còn mở.");
      setManagedRoom(null); setRoomManagementOpen(false); setRoomTool(null); setScreen("lobby");
    } else if (managedRoom.room.status === "closed" || managedRoom.membership.left_at !== null) {
      ocr.stop(); media.stop();
    }
  }, [realGroup, screen, roomSync.accessLost, managedRoom?.room.status, managedRoom?.membership.left_at, managedRoom?.session.session_id]);

  const toggleRoomRecording = async () => {
    if (roomRecording) {
      roomRecorderRef.current?.stop();
      roomRecordStreamRef.current?.getTracks().forEach(track => track.stop());
      setRoomRecording(false);
      return;
    }
    setCopyError(""); setRoomRecordNotice("");
    try {
      if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Trình duyệt hiện tại chưa hỗ trợ ghi hình màn hình (MediaRecorder).");
      }
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      roomRecordStreamRef.current = stream;
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream);
      roomRecorderRef.current = recorder;
      recorder.ondataavailable = event => { if (event.data.size > 0) chunks.push(event.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        setRoomRecording(false);
        if (chunks.length) {
          const blob = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
          setRoomRecordedUrl(previous => {
            if (previous) URL.revokeObjectURL(previous);
            return URL.createObjectURL(blob);
          });
          setRoomRecordNotice("Đã hoàn tất ghi hình buổi học. Bạn có thể bấm Tải bản ghi (.webm) để lưu về máy.");
        }
      };
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (recorder.state !== "inactive") recorder.stop();
      }, { once: true });
      recorder.start(1000);
      setRoomRecording(true);
      setRoomRecordNotice("Đang ghi hình màn hình buổi học…");
    } catch (reason) {
      setCopyError(reason instanceof Error ? reason.message : "Không thể bắt đầu ghi hình buổi học.");
    }
  };

  useEffect(() => {
    if (!REAL_API) return;
    setScreen("lobby"); setAccountView(null); setAccountMenu(false); setManagedRoom(null); setRoomManagementOpen(false);
    setHistoryDetail(null); setReview(null); setReviewIds(null); setSelectedWord(null);
  }, [api.profile?.user_id]);

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
    localStorage.setItem("lingualive-theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  useEffect(() => {
    localStorage.setItem("lingualive-language", language);
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    const interval = window.setInterval(() => setTipIndex((index) => (index + 1) % 3), 4200);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setSelectedWord(null); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);

  useEffect(() => () => { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); }, [screen]);

  const toggleTheme = (event: React.MouseEvent<HTMLButtonElement>) => {
    const next = !darkMode;
    const x = event.clientX;
    const y = event.clientY;
    document.documentElement.style.setProperty("--theme-x", `${x}px`);
    document.documentElement.style.setProperty("--theme-y", `${y}px`);
    const documentWithTransition = document as Document & { startViewTransition?: (callback: () => void) => void };
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches && documentWithTransition.startViewTransition) {
      documentWithTransition.startViewTransition(() => setDarkMode(next));
    } else {
      setDarkMode(next);
    }
  };

  const copyRoom = async () => {
    setCopyError("");
    try { await navigator.clipboard.writeText(roomCode); setCopied(true); window.setTimeout(() => setCopied(false), 1400); }
    catch { setCopyError("Chưa sao chép được. Bạn có thể chọn mã phòng và chép thủ công."); }
  };

  const goTo = async (next: typeof screen) => {
    if (REAL_API && screen === "room" && next !== "room" && api.active) {
      if (api.busy) return;
      if (api.active.mode === "group" && api.active.status === "active" && api.active.owner_user_id === api.profile?.user_id && !window.confirm("Bạn là chủ phòng. Rời đi sẽ đóng phòng và kết thúc buổi học chung cho mọi thành viên. Tiếp tục?")) return;
      ocr.stop();
      try { await api.endSession(); } catch { return; }
    }
    if (next !== "room") {
      ocr.stop();
      media.stop();
      if (roomRecording) {
        roomRecorderRef.current?.stop();
        roomRecordStreamRef.current?.getTracks().forEach(track => track.stop());
        setRoomRecording(false);
      }
    }
    if (screen === "room" && next !== "room") { setManagedRoom(null); setRoomManagementOpen(false); }
    setAccountMenu(false);
    setRoomTool(null);
    setScreen(next);
    setMobileNav(false);
  };

  const enterRoom = async (mode: "solo" | "group", title = "Khám phá Tokyo về đêm", participantRole: "host" | "member" = "host", resumeId?: string) => {
    let resolvedTitle = title;
    let resolvedRole = participantRole;
    if (REAL_API) {
      if (mode === "group") {
        if (roomPending) return;
        setRoomPending(true); api.setError("");
        try {
          const snapshot = participantRole === "member" ? await api.joinRoom(joinCode.trim()) : await api.createRoom(title, groupLanguage, sharedVocabularyEnabled);
          resolvedTitle = snapshot.room.title;
          resolvedRole = snapshot.membership.room_role;
          setManagedRoom(snapshot); uiAction(api.refresh());
        } catch (reason) { api.setError(reason instanceof Error ? reason.message : "Chưa mở được phòng học."); return; }
        finally { setRoomPending(false); }
      } else {
        try {
          if (api.active) { api.setError("Hãy kết thúc buổi học hiện tại trước khi tạo phiên mới."); return; }
          if (resumeId) await api.resumeSession(resumeId);
          else await api.startSession(title, profile.learningLanguage);
        } catch { return; }
      }
    }
    setSelectedWord(null);
    media.stop();
    setRoomRole(resolvedRole);
    setRoomTool(null);
    setCopyError("");
    setRoomRecordNotice("");
    setCopied(false);
    setLocalMessages([]);
    setChatDraft("");
    setPanel("transcript");
    setRoomMode(mode);
    setRoomTitle(resolvedTitle);
    setDialog(null);
    setScreen("room");
  };

  const resumeHistory = async (item: HistoryRow) => {
    if (REAL_API && item.mode === "group" && !item.ended_at && item.session_id) {
      try {
        const session = await learningClient.getSession(item.session_id);
        if (!session.room_id) throw new Error("Phiên này không còn gắn với phòng học.");
        setManagedRoom(await learningClient.getRoom(session.room_id)); setRoomManagementOpen(true); setHistoryDetail(null);
      } catch (reason) { api.setError(reason instanceof Error ? reason.message : "Chưa mở được phòng học."); setHistoryDetail(null); }
      return;
    }
    await enterRoom("solo", item.title, "host", REAL_API && !item.ended_at ? item.session_id : undefined);
    setHistoryDetail(null);
  };

  const login = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (REAL_API) {
      const values = new FormData(event.currentTarget);
      setLoginStatus("loading");
      try { await api.login(email, String(values.get("password"))); }
      catch (reason) {
        const code = (reason as { code?: string } | undefined)?.code;
        if (code === "UserNotConfirmedException") setAccountView("confirm-signup");
      }
      finally { setLoginStatus("idle"); }
      return;
    }
    setLoginStatus("loading");
    window.setTimeout(() => {
      setLoginStatus("done");
      localStorage.setItem("lingualive-auth", "true");
      window.setTimeout(() => setAuthenticated(true), 420);
    }, 760);
  };

  const logout = async () => {
    if (REAL_API && api.active?.mode === "group" && api.active.status === "active" && api.active.owner_user_id === api.profile?.user_id && !window.confirm("Đăng xuất sẽ đóng phòng bạn đang làm chủ và kết thúc buổi học chung. Tiếp tục?")) return;
    ocr.stop();
    if (REAL_API) { try { await api.logout(); } catch { return; } }
    if (roomRecording) { roomRecorderRef.current?.stop(); roomRecordStreamRef.current?.getTracks().forEach(track => track.stop()); setRoomRecording(false); }
    media.stop();
    setManagedRoom(null); setRoomManagementOpen(false);
    setLoginStatus("idle");
    setAccountView(null);
    setRoomTool(null);
    localStorage.removeItem("lingualive-auth");
    setAuthenticated(false);
    setAccountMenu(false);
    setScreen("lobby");
  };

  if (!authenticated) {
    return (
      <main className="login-page">
        <SpotlightTracking />

        <section className="login-visual">
          <img
            src="https://images.unsplash.com/photo-1573455494060-c5595004fb6c?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&q=86&w=1400&h=1600"
            alt="Con phố Tokyo với những biển hiệu vào ban đêm"
          />
          <div className="login-overlay" />
          <div className="film-grain" />
          <div className="scan-line" />
          <div className="floating-captions" aria-hidden="true">
            <span className="caption-chip chip-one">酒<small>さけ · sake</small></span>
            <span className="caption-chip chip-two">Bonjour<small>xin chào</small></span>
            <span className="caption-chip chip-three">水車<small>すいしゃ</small></span>
            <span className="caption-chip chip-four">Hello<small>/həˈləʊ/</small></span>
          </div>
          <div className="login-brand brand">
            <span className="brand-mark"><Icon name="captions" size={22} /></span>
            <span>Lingua<span>Live</span></span>
          </div>
          <div className="visual-copy">
            <span><Icon name="sparkles" size={16} /> OCR · LIVE TRANSCRIPT · VOCABULARY</span>
            <blockquote>“<SplitText>{text.quote}</SplitText>”</blockquote>
            <div className="learner-proof">
              <div className="participant-stack"><span>AN</span><span>TK</span><span>JL</span><b>+2k</b></div>
              <p><strong>2.000+ người học</strong><small>đang luyện tập mỗi ngày</small></p>
            </div>
          </div>
        </section>
        <section className="login-form-side">
          <div className="aurora-mesh" aria-hidden="true" />
          <div className="dot-grid" aria-hidden="true" />
          <div className="login-top-actions">
            <MotionButton onClick={() => setLanguage(language === "vi" ? "en" : "vi")}><span>{language === "vi" ? "VN" : "EN"}</span>{language === "vi" ? "Tiếng Việt" : "English"}<Icon name="chevron" size={14} /></MotionButton>
            <ThemeToggle darkMode={darkMode} onToggle={toggleTheme} label={darkMode ? text.light : text.dark} />
          </div>
          <div className="login-card spotlight-card">
            <div className="mobile-login-brand brand">
              <span className="brand-mark"><Icon name="captions" size={22} /></span>
              <span>Lingua<span>Live</span></span>
            </div>
            <div className="login-eyebrow">{text.loginEyebrow}</div>
            <h1><SplitText>{text.loginTitle}</SplitText></h1>
            <p>{text.loginSubtitle}</p>

            {REAL_API && api.error && <p className="app-inline-error" role="alert">{api.error}</p>}
            <form onSubmit={login}>
              <label>{text.email}
                <div className={`login-input ${email.includes("@") ? "valid" : ""}`}><span>@</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="mai@example.com" required /><i>✓</i></div>
              </label>
              <label>{text.password}
                <div className="login-input"><Icon name="clock" size={17} /><input name="password" autoComplete="current-password" type={showPassword ? "text" : "password"} placeholder="••••••••" minLength={REAL_API ? 8 : 6} maxLength={128} required /><button type="button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? (language === "vi" ? "Ẩn" : "Hide") : (language === "vi" ? "Hiện" : "Show")}</button></div>
              </label>
              <div className="login-options">
                <label>{REAL_API ? "Phiên đăng nhập tối đa 8 giờ" : <><input type="checkbox" defaultChecked /> {text.remember}</>}</label>
                <button type="button" onClick={() => setAccountView("reset-password")}>{text.forgot}</button>
              </div>
              <MotionButton magnetic className={`login-submit spark-action ${loginStatus}`} type="submit" disabled={loginStatus !== "idle" || (REAL_API && api.busy)}>
                <span>{loginStatus === "idle" ? text.login : loginStatus === "loading" ? "Đang đăng nhập" : "Hoàn tất"}</span>
                {loginStatus === "loading" ? <i className="spinner" /> : loginStatus === "done" ? <i className="checkmark">✓</i> : <Icon name="chevron" size={17} />}
              </MotionButton>
            </form>
            <p className="signup-prompt">{text.noAccount} <button type="button" onClick={() => setAccountView("signup")}>{text.signup}</button></p>
            <p className="signup-prompt" style={{ marginTop: 8 }}>{language === "vi" ? "Đã nhận mã qua email?" : "Already have an email code?"} <button type="button" onClick={() => setAccountView("confirm-signup")}>{language === "vi" ? "Nhập mã xác nhận" : "Enter confirmation code"}</button></p>
          </div>
          <footer>© 2025 LinguaLive <span>{language === "vi" ? "Quyền riêng tư" : "Privacy"}</span><span>{language === "vi" ? "Điều khoản" : "Terms"}</span></footer>
        </section>
        {accountView && <AccountPanels key={accountView} view={accountView} profile={profile} initialEmail={email} onConfirmedEmail={(confirmed) => { setEmail(confirmed); api.setError(""); }} onSave={saveProfile} connected={REAL_API} onRegister={api.register} onAuthAction={api.authAction} onNavigate={setAccountView} onClose={() => setAccountView(null)} />}
      </main>
    );
  }

  return (
    <div className="app-shell">
      <SpotlightTracking />

      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="captions" size={22} />
          </span>
          <span>Lingua<span>Live</span></span>
        </div>
        <nav aria-label="Điều hướng người học" id="learner-navigation" className={`main-nav ${mobileNav ? "open" : ""}`}>
          <button className={screen === "lobby" || screen === "room" ? "active" : ""} onClick={() => goTo("lobby")}><Icon name="grid" size={18} /> {text.rooms}</button>
          <button className={screen === "library" ? "active" : ""} onClick={() => goTo("library")}><Icon name="book" size={18} /> {text.library}</button>
          <button className={screen === "history" ? "active" : ""} onClick={() => goTo("history")}><Icon name="history" size={18} /> {text.history}</button>
        </nav>
        <div className="header-actions">
          {REAL_API && managedRoom && <button className="app-btn" onClick={() => setRoomManagementOpen(true)}>Phòng của bạn</button>}
          <button className="streak-pill"><span>{REAL_API ? api.stats?.streak_days ?? "—" : 12}</span> {text.streak}</button>
          <ThemeToggle darkMode={darkMode} onToggle={toggleTheme} label={darkMode ? text.light : text.dark} />
          <div className="account-wrap">
            <button className={`avatar ${accountMenu ? "active" : ""}`} aria-label="Tài khoản người học" aria-expanded={accountMenu} onClick={() => setAccountMenu(!accountMenu)}>{profile.name.trim().split(/\s+/).map(part => part[0]).slice(-2).join("") || "B"}</button>
            {accountMenu && (
              <div className="account-menu">
                <div className="account-summary">
                  <span className="avatar large">{profile.name.trim().split(/\s+/).map(part => part[0]).slice(-2).join("") || "B"}</span>
                  <div><strong>{profile.name}</strong><small>{profile.email}</small></div>
                </div>
                <div className="account-links">
                  <button onClick={() => { setAccountMenu(false); setAccountView("profile"); }}><Icon name="user" size={17} /><span>{text.profile}<small>{language === "vi" ? "Xem và chỉnh sửa thông tin" : "View and edit your details"}</small></span><Icon name="chevron" size={15} /></button>
                  <button onClick={() => { setAccountMenu(false); setAccountView("settings"); }}><Icon name="settings" size={17} /><span>{text.settings}<small>{language === "vi" ? "Bảo mật và thông báo" : "Security and notifications"}</small></span><Icon name="chevron" size={15} /></button>
                </div>
                <div className="setting-row">
                  <span><Icon name={darkMode ? "moon" : "sun"} size={17} /> {text.appearance}</span>
                  <div className="segmented-control">
                    <button className={!darkMode ? "active" : ""} onClick={() => setDarkMode(false)}>{text.light}</button>
                    <button className={darkMode ? "active" : ""} onClick={() => setDarkMode(true)}>{text.dark}</button>
                  </div>
                </div>
                <div className="setting-row">
                  <span><Icon name="captions" size={17} /> {text.language}</span>
                  <div className="segmented-control language">
                    <button className={language === "vi" ? "active" : ""} onClick={() => setLanguage("vi")}>VI</button>
                    <button className={language === "en" ? "active" : ""} onClick={() => setLanguage("en")}>EN</button>
                  </div>
                </div>
                <button className="logout-button" onClick={logout} disabled={REAL_API && api.busy}><Icon name="logout" size={17} /> {text.logout}</button>
              </div>
            )}
          </div>
          <button className="mobile-menu" onClick={() => setMobileNav(!mobileNav)} aria-label="Mở menu" aria-expanded={mobileNav} aria-controls="learner-navigation">
            <Icon name={mobileNav ? "x" : "menu"} />
          </button>
        </div>
      </header>
      {REAL_API && api.error && <p className="app-notice app-inline-error" role="alert">{api.error}</p>}

      {screen === "lobby" ? (
        <main className="workspace lobby-workspace">
          <section className="lobby-hero">
            <div>
              <div className="eyebrow"><span className="live-dot" /> {text.ready}</div>
              <h1>{text.heroTitle.split("\n").map((line, index) => <span className="hero-title-line" key={index}><SplitText>{line}</SplitText></span>)}</h1>
              <p>{text.heroText}</p>
            </div>
            <div className="weekly-card">
              <div className="weekly-ring"><strong>{REAL_API ? api.stats?.weekly_sessions ?? 0 : 4}</strong><span>{REAL_API ? "buổi / 7 ngày" : "/ 5 buổi"}</span></div>
              <div><span>{REAL_API ? "Tiến độ của bạn" : "Mục tiêu tuần"}</span><strong>{REAL_API ? "Buổi học trong 7 ngày" : "Chỉ còn 1 buổi nữa"}</strong><small>Tiếp tục duy trì việc học của bạn</small></div>
            </div>
          </section>

          <section className="mode-grid">
            <MotionButton data-cursor="PLAY" className="mode-card featured spotlight-card" onPointerMove={tiltCard} onClick={() => enterRoom("solo", "Buổi học cá nhân")}>
              <span className="card-scene scene-solo" aria-hidden="true"><span className="scene-glyph">あ</span><span className="scene-caption">東京 · TOKYO</span><i /><i /><i /></span>
              <span className="mode-icon"><Icon name="headphones" size={25} /></span>
              <span className="mode-tag">Tập trung</span>
              <h2>{text.solo}</h2>
              <p>Tải video hoặc chia sẻ màn hình. OCR sẽ giúp bạn nhận diện, dịch và lưu từ mới.</p>
              <span className="mode-link">{text.start} <Icon name="chevron" size={16} /></span>
              <span className="card-number">01</span>
            </MotionButton>
            <MotionButton data-cursor="MỞ" className="mode-card spotlight-card" onPointerMove={tiltCard} onClick={() => setDialog("create")}>
              <span className="card-scene scene-create" aria-hidden="true"><span className="scene-glyph">語</span><span className="scene-caption">LEARN TOGETHER</span><i /><i /><i /></span>
              <span className="mode-icon coral"><Icon name="plus" size={25} /></span>
              <h2>{text.create}</h2>
              <p>Mời bạn bè cùng xem, trò chuyện và xây dựng bộ từ vựng chung trong một phòng riêng.</p>
              <span className="mode-link">{text.createAction} <Icon name="chevron" size={16} /></span>
              <span className="card-number">02</span>
            </MotionButton>
            <MotionButton data-cursor="MỞ" className="mode-card spotlight-card" onPointerMove={tiltCard} onClick={() => setDialog("join")}>
              <span className="card-scene scene-join" aria-hidden="true"><span className="scene-glyph">話</span><span className="scene-caption">A SHARED MOMENT</span><i /><i /><i /></span>
              <span className="mode-icon violet"><Icon name="people" size={25} /></span>
              <h2>{text.join}</h2>
              <p>Nhập mã mời để tham gia ngay vào buổi học đang diễn ra cùng bạn bè.</p>
              <span className="mode-link">{text.joinAction} <Icon name="chevron" size={16} /></span>
              <span className="card-number">03</span>
            </MotionButton>
            <MotionButton data-cursor="XEM" className="mode-card history-mode spotlight-card" onPointerMove={tiltCard} onClick={() => goTo("history")}>
              <span className="card-scene scene-history" aria-hidden="true"><span className="scene-glyph">学</span><span className="scene-caption">YOUR LEARNING STORY</span><i /><i /><i /></span>
              <span className="mode-icon amber"><Icon name="history" size={25} /></span>
              <div className="last-session">
                <small>Buổi gần nhất</small>
                <strong>{REAL_API ? sessionHistory[0]?.title || "Chưa có buổi học" : "Khám phá Tokyo về đêm"}</strong>
                <span>{REAL_API ? sessionHistory[0]?.date || "Bắt đầu buổi học đầu tiên" : "Hôm qua · 38 phút · 12 từ mới"}</span>
              </div>
              <h2>{text.logs}</h2>
              <p>Xem lại video, bản dịch và những từ bạn đã lưu trong các buổi học trước.</p>
              <span className="mode-link">{text.historyAction} <Icon name="chevron" size={16} /></span>
              <span className="card-number">04</span>
            </MotionButton>
          </section>

          <section className="quick-tip">
            <Icon name="sparkles" size={18} />
            <span className="rotating-tip" key={tipIndex}><strong>Mẹo nhỏ:</strong> {[
              "Bạn có thể nhấp vào bất kỳ từ nào OCR nhận diện trên video để nghe phát âm và lưu vào thư viện.",
              "Ôn lại từ mới sau mỗi buổi học giúp bạn ghi nhớ lâu hơn.",
              "Tạo bộ từ theo chủ đề rồi ôn lại những từ bạn chưa nhớ.",
            ][tipIndex]}</span>
          </section>
        </main>
      ) : screen === "history" ? (
        <main className="workspace page-workspace">
          <section className="page-heading">
            <div><div className="eyebrow">Tiến trình của bạn</div><h1>Nhật ký học tập</h1><p>Xem lại nội dung và tiếp tục những buổi học gần đây.</p></div>
            <MotionButton magnetic className="primary-action spark-action" onClick={() => goTo("lobby")}><Icon name="plus" size={17} /> Buổi học mới</MotionButton>
          </section>
          <div className="stats-row">
            <article className="spotlight-card"><span>Thời gian học</span><strong>{REAL_API ? ((api.stats?.study_duration_ms || 0) / 3600000).toFixed(2) : "8.4"}<small> giờ</small></strong><b>{REAL_API ? "Từ các phiên đã kết thúc" : "+12% tuần này"}</b><i className="mini-chart" /></article>
            <article className="spotlight-card"><span>Từ đã lưu</span><strong>{REAL_API ? savedWords.length : 124}</strong><b>{REAL_API ? "Trong thư viện của bạn" : "18 từ mới"}</b><i className="mini-chart chart-two" /></article>
            <article className="spotlight-card"><span>Chuỗi hiện tại</span><strong>{REAL_API ? api.stats?.streak_days ?? 0 : 12}<small> ngày</small></strong><b>{REAL_API ? "Ngày liên tiếp có phiên học, theo múi giờ của bạn" : "Kỷ lục: 18 ngày"}</b><i className="mini-chart chart-three" /></article>
          </div>
          <section className="session-list">
            {REAL_API && !sessionHistory.length && <p className="empty-state">Chưa có lịch sử. Hãy bắt đầu một buổi học cá nhân.</p>}
            <div className="section-title"><h2>Các buổi gần đây</h2><span>{sessionHistory.length} buổi học</span></div>
            {sessionHistory.map((session, index) => (
              <article className={`session-row session-${index + 1}`} key={session.session_id || session.title}>
                <div className={`session-thumb thumb-${index + 1}`}><Icon name={index === 0 ? "captions" : index === 1 ? "message" : "headphones"} size={24} /></div>
                <div className="session-name"><small>{session.date}</small><strong>{session.title}</strong><span>{session.language}</span></div>
                <div className="session-meta"><span><Icon name="clock" size={15} /> {session.duration}</span><span><Icon name="book" size={15} /> {session.words} từ</span></div>
                <div className="session-preview"><span>{REAL_API ? session.ended_at ? "Đã kết thúc" : "Đang học" : index === 0 ? "東京 · 喫茶店" : index === 1 ? "bonjour · merci" : "coffee · subway"}</span></div>
                <button onClick={() => setHistoryDetail(session)}>Xem lại <Icon name="chevron" size={15} /></button>
              </article>
            ))}
          </section>
        </main>
      ) : screen === "library" ? (
        <main className="workspace page-workspace">
          <section className="page-heading">
            <div><div className="eyebrow">Bộ sưu tập cá nhân</div><h1>Thư viện từ vựng</h1><p>Ôn lại những từ bạn đã bắt gặp trong các video.</p></div>
            <MotionButton magnetic className="primary-action spark-action" onClick={() => openReview("ja", REAL_API ? api.words.map(item => item.word_id) : null)}><Icon name="play" size={17} /> Bắt đầu luyện</MotionButton>
          </section>
          <div className="library-grid">
            {libraryDecks.map((collection) => (
              <article className={`collection-card ${collection.tone}`} data-cursor="LẬT" key={collection.id}>
                <span className="collection-icon"><Icon name="book" size={23} /></span>
                <small>{collection.level} · BỘ TỪ</small>
                <h2>{collection.title}</h2>
                <p>{collection.count} từ vựng đã lưu</p>
                <span className="deck-progress" style={{ "--deck-progress": `${collection.progress}%` } as React.CSSProperties}><b>{collection.progress}%</b></span>
                <button disabled={REAL_API && !collection.count} onClick={() => openReview(collection.language, REAL_API ? collection.ids : null)}>Ôn tập ngay <Icon name="chevron" size={15} /></button>
              </article>
            ))}
          </div>
          {REAL_API && <SavedVocabulary words={api.words} collections={api.collections} pending={api.busy} onReview={() => openReview("ja", api.words.map(item => item.word_id))} onReviewWords={items => openReview("ja", items.map(item => item.word_id))} onCreateCollection={api.createCollection} onRenameCollection={api.renameCollection} onDeleteRecord={api.deleteWordRecord} onSpeakRecord={word => pronounce(word.lemma, .85, word.language)} onDelete={removeWord} onSpeak={pronounce} />}
        </main>
      ) : (
      <main className="workspace room-workspace">
        <section className="learner-room-heading">
          <div><span className="learner-room-role">{roomMode === "solo" ? "HỌC CÁ NHÂN" : roomRole === "host" ? "CHỦ PHÒNG" : "THÀNH VIÊN"}</span><h1>{roomTitle}</h1><p>{roomMode === "solo" ? "Không gian riêng để tập trung vào nội dung bạn chọn." : "Phòng học nhóm · Đồng bộ từ vựng và kết quả OCR cho các thành viên."}</p></div>
          <div className="learner-room-tools">
            {REAL_API && <button className="app-btn" disabled={api.busy} onClick={() => goTo("history")}>{realGroup ? roomRole === "host" && managedRoom.room.status === "open" ? "Đóng phòng" : "Rời phòng" : "Kết thúc buổi học"}</button>}
            {(roomMode === "solo" || roomRole === "host") && canShareSource && <button className="app-btn" onClick={() => setRoomTool("source")}><Icon name="play" size={16} />{media.source ? "Đổi nguồn học" : "Chọn nguồn học"}</button>}
            <button className="app-btn" onClick={() => { void toggleRoomRecording(); }}><Icon name="camera" size={16} /> {roomRecording ? "Dừng ghi hình" : "Ghi hình buổi học"}</button>
            {roomRecordedUrl && <a className="app-btn app-btn-primary" href={roomRecordedUrl} download={`lingualive-buoi-hoc-${roomCode}.webm`}>Tải bản ghi (.webm)</a>}
            {roomMode === "group" && <button className="app-btn" onClick={() => { if (REAL_API && managedRoom) setRoomManagementOpen(true); else setRoomTool("participants"); }}><Icon name="people" size={16} /> {REAL_API && managedRoom ? "Phòng & Từ chung" : "Thành viên"}</button>}
          </div>
        </section>
        {realGroup && managedRoom.room.status === "closed" && <p className="app-notice" role="status">Chủ phòng đã kết thúc buổi học. Bạn vẫn có thể xem lại văn bản và từ vựng đã lưu.</p>}
        {roomRecordNotice && <p className="app-notice" role="status">{roomRecordNotice}</p>}
        <div className="learner-demo-strip"><span />{realGroup ? "Văn bản OCR được đồng bộ trong phòng. Rê chuột vào từ để tra nghĩa và lưu vào thư viện cá nhân." : REAL_API && media.source ? "Nhận dạng chữ từ video của bạn. Rê chuột vào văn bản để tra từ và lưu vào thư viện." : "Phiên âm và OCR bên dưới đang dùng dữ liệu mẫu. Chọn nguồn thật để bắt đầu nhận dạng."}</div>
        <input ref={media.fileRef} type="file" hidden accept="video/*" aria-label="Chọn tệp video" onChange={event => { media.openFile(event.target.files?.[0]); event.target.value = ""; setRoomTool(null); }} />
        {media.error && <p className="app-notice app-inline-error" role="alert">{media.error}</p>}
        {REAL_API && ocr.error && <p className="app-notice app-inline-error" role="alert">{ocr.error}</p>}
        {realGroup && roomSync.error && <p className="app-notice app-inline-error" role="alert">{roomSync.error}</p>}
        <div className="learning-grid">
          <section className="video-column">
            <div className="video-frame">
              <video ref={media.videoRef} className="room-live-video" hidden={!media.source} controls={media.source === "file"} muted={media.source === "screen"} playsInline onError={media.onVideoError} />
              {memberLiveFrame && <img className="room-live-video" src={memberLiveFrame.data_url} alt={memberLiveFrame.source_name || "Màn hình chủ phòng đang chia sẻ"} />}
              {REAL_API && media.source && <OcrOverlay result={ocr.result?.source_id === ocr.sourceId ? ocr.result : null} videoRef={media.videoRef} savedWords={api.words} collections={api.collections} onSave={api.saveVocabulary} />}
              {!media.source && !memberLiveFrame && <><img className="room-demo-image" src="https://images.unsplash.com/photo-1564284369929-026ba231f89b?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&q=86&w=1600&h=1000" alt="Một cửa hàng Nhật Bản với đèn lồng vào buổi tối" /><div className="video-shade" /></>}
              <div className="video-top">
                <span className="ocr-status"><Icon name="sparkles" size={15} /> {REAL_API && media.source ? ocr.status : memberLiveFrame ? `Đang xem · ${memberLiveFrame.source_name || "Màn hình chủ phòng"}` : realGroup ? managedRoom.room.status === "closed" ? "Phòng đã đóng" : "OCR · Phòng học chung" : media.source ? "Xem trước" : "OCR · Kết quả mẫu"}</span>
                {(!realGroup || media.source || !!memberLiveFrame) && <span className="quality-pill">{memberLiveFrame ? "LIVE" : "HD"}</span>}
              </div>

              {!media.source && !memberLiveFrame && realGroup && <div className="learner-room-waiting"><Icon name="people" size={32} /><strong>{managedRoom.room.status === "closed" ? "Buổi học đã kết thúc" : roomRole === "host" ? "Chọn nguồn để bắt đầu buổi học" : "Đang chờ chủ phòng chia sẻ màn hình…"}</strong><p>{roomRole === "host" ? "Chọn video hoặc màn hình rồi bấm Nhận dạng chữ. Các thành viên sẽ thấy màn hình và nhận văn bản chung." : "Khi chủ phòng chọn chia sẻ màn hình hoặc mở video, hình ảnh và văn bản nhận dạng sẽ hiển thị trực tiếp tại đây."}</p></div>}
              {!media.source && !memberLiveFrame && !realGroup && <>
              <button className={`ocr-box ocr-box-one ${selectedWord === "居酒屋" ? "selected" : ""}`} onClick={() => setSelectedWord(selectedWord === "居酒屋" ? null : "居酒屋")} aria-expanded={selectedWord === "居酒屋"}>
                <span>居酒屋</span>
                <small>izakaya · quán nhậu</small>
              </button>
              <button className={`ocr-box ocr-box-two ${selectedWord === "営業中" ? "selected" : ""}`} onClick={() => setSelectedWord(selectedWord === "営業中" ? null : "営業中")} aria-expanded={selectedWord === "営業中"}>
                <span>営業中</span>
                <small>đang mở cửa</small>
              </button>

              {inspectedWord && <div className="word-inspector" role="region" aria-label="Từ đang chọn">
                <button className="inspector-close" aria-label="Đóng từ đang chọn" onClick={() => setSelectedWord(null)}><Icon name="x" size={16} /></button>
                <span className="inspector-label">TỪ ĐANG CHỌN</span><strong>{inspectedWord.word}</strong><small>{inspectedWord.reading}</small><p>{inspectedWord.meaning}</p>
                <div><button disabled={!("speechSynthesis" in window)} onClick={() => pronounce(inspectedWord.word)}><Icon name="volume" size={16} /> Nghe</button><button onClick={() => saveWord(inspectedWord)} disabled={(REAL_API && api.busy) || savedWords.some(item => item.word === inspectedWord.word)}><Icon name="plus" size={16} />{savedWords.some(item => item.word === inspectedWord.word) ? "Đã lưu" : "Lưu từ"}</button></div>
              </div>}

              <div className="subtitle">
                <span>すみません、この近くにおすすめのカフェはありますか？</span>
                <p>Xin lỗi, gần đây có quán cà phê nào bạn đề xuất không?</p>
              </div>

              <div className="video-controls">
                <button onClick={() => setPlaying(!playing)} aria-label={playing ? "Tạm dừng" : "Phát"}>
                  {playing ? <span className="pause-icon" /> : <Icon name="play" size={22} />}
                </button>
                <button aria-label="Âm lượng"><Icon name="volume" size={21} /></button>
                <span className="timecode">{playing ? "01:47" : "01:42"} / 08:24</span>
                <div className="timeline"><span style={{ width: playing ? "25%" : "21%" }} /></div>
                <button aria-label="Phụ đề"><Icon name="captions" size={21} /></button>
                <button aria-label="Toàn màn hình"><span className="fullscreen-icon" /></button>
              </div>
              </>}
            </div>
            {media.source && <div className="learner-source-info"><span title={media.name}>{media.name}</span><div className="live-ocr-actions">{REAL_API && <button onClick={ocr.running ? ocr.stop : ocr.start}>{ocr.running ? "Dừng nhận dạng" : "Nhận dạng chữ"}</button>}<button onClick={() => { ocr.stop(); media.stop(); }}>Dừng nguồn học</button></div></div>}
            {!media.source && memberLiveFrame && <div className="learner-source-info"><span title={memberLiveFrame.source_name}>Chủ phòng đang chia sẻ: {memberLiveFrame.source_name}</span></div>}

            <div className="call-bar">
              {roomMode === "group" ? <div className="room-code"><span>{realGroup ? "Mã phòng" : "Mã phòng mẫu"}</span><strong>{roomCode}</strong><button onClick={copyRoom} aria-label="Sao chép mã phòng"><Icon name="copy" size={16} />{copied ? "Đã chép" : ""}</button></div> : <div className="learner-solo-label"><Icon name="headphones" size={18} /> Học theo nhịp của bạn</div>}
              <div className="call-controls">
                {roomMode === "group" && <><button className={!micOn ? "off" : ""} onClick={() => setMicOn(!micOn)} aria-label="Bật tắt micro">
                  <Icon name={micOn ? "mic" : "x"} />
                </button>
                <button className={!cameraOn ? "off" : ""} onClick={() => setCameraOn(!cameraOn)} aria-label="Bật tắt camera">
                  <Icon name={cameraOn ? "camera" : "x"} />
                </button>
                </>}
                <button className="leave-call" disabled={REAL_API && api.busy} onClick={() => goTo("lobby")}>{realGroup && roomRole === "host" && managedRoom.room.status === "open" ? "Đóng phòng" : "Rời phòng"}</button>
              </div>
              {roomMode === "group" && <button className="participants-label learner-participants-button" onClick={() => setRoomTool("participants")}><Icon name="people" size={18} /> {realGroup ? `${managedRoom.room.member_count} thành viên` : "5 người · Mẫu"}</button>}
            </div>
            {copyError && <p className="app-inline-error" role="status">{copyError}</p>}
          </section>

          <aside className="side-panel">
            <div className="panel-tabs">
              <button className={panel === "transcript" ? "active" : ""} onClick={() => setPanel("transcript")}>
                Phiên âm
              </button>
              {roomMode === "group" && <button className={panel === "chat" ? "active" : ""} onClick={() => setPanel("chat")}>
                Trò chuyện <span>{realGroup ? roomSync.messages.length : 3 + localMessages.length}</span>
              </button>}
            </div>

            {panel === "transcript" ? (
              <div className="transcript-panel">
                <div className="panel-label"><span>{realGroup ? "Văn bản chung của phòng" : REAL_API && media.source ? "Văn bản nhận dạng" : "Nội dung mẫu"}</span><button disabled={REAL_API && (!!media.source || realGroup)}><Icon name="sparkles" size={15} /> Dịch tự động</button></div>
                {REAL_API && (media.source || realGroup) ? <OcrTranscript results={roomResults} pending={ocr.running} emptyMessage={realGroup ? managedRoom.room.status === "closed" ? "Buổi học này chưa có kết quả nhận dạng." : roomRole === "member" ? "Đang chờ văn bản nhận dạng từ chủ phòng…" : "Chọn nguồn học rồi bấm Nhận dạng chữ để bắt đầu." : undefined} savedWords={api.words} collections={api.collections} onSave={api.saveVocabulary} /> : <TranscriptVocabulary lines={transcript} savedWords={savedWords.map(item => item.word)} onSpeak={pronounce} onSave={entry => {
                  const word = entry.lemma || entry.word;
                  saveWord({ word, reading: entry.lemmaReading || entry.kana, meaning: entry.lemmaMeaning || entry.meaning, color: "coral" });
                }} />}
                <div className="listening-card">
                  <span className="sound-wave"><i /><i /><i /><i /><i /></span>
                  <div><strong>{realGroup ? "Văn bản đồng bộ" : REAL_API && media.source ? "Nhận dạng văn bản" : "Chế độ minh họa"}</strong><small>{realGroup && !media.source ? managedRoom.room.status === "closed" ? "Buổi học đã kết thúc" : groupSourceId || memberLiveFrame ? "Tự động cập nhật từ nguồn của chủ phòng" : "Đang chờ chủ phòng bắt đầu nhận dạng" : REAL_API && media.source ? ocr.status : "Chọn nguồn học để nhận dạng chữ thật"}</small></div>
                </div>
              </div>
            ) : (
              <div className="chat-panel">
                {realGroup ? (
                  <>
                    {roomSync.messages.length === 0 && (
                      <p className="learner-chat-note">Chưa có tin nhắn nào trong phòng. Hãy gửi lời chào đầu tiên tới các thành viên!</p>
                    )}
                    {roomSync.messages.map((message, index) => {
                      const isMine = message.user_id === api.profile?.user_id;
                      const timeText = (() => {
                        try { return new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(new Date(message.created_at)); }
                        catch { return ""; }
                      })();
                      const roleLabel = message.room_role === "host" ? " · Chủ phòng" : "";
                      if (isMine) {
                        return (
                          <div className="chat-message mine" key={message.id}>
                            <div>
                              <b>Bạn{roleLabel}</b>
                              <small>{timeText}</small>
                              <p>{message.text}</p>
                            </div>
                          </div>
                        );
                      }
                      const initials = (message.display_name || "TV").split(" ").filter(Boolean).map(p => p[0]).slice(0, 2).join("").toUpperCase();
                      return (
                        <div className="chat-message" key={message.id}>
                          <span className={`mini-avatar ${index % 2 === 0 ? "violet" : "green"}`}>{initials}</span>
                          <div>
                            <b>{message.display_name}{roleLabel}</b>
                            <small>{timeText}</small>
                            <p>{message.text}</p>
                          </div>
                        </div>
                      );
                    })}
                    <form
                      className="chat-input"
                      onSubmit={event => {
                        event.preventDefault();
                        const value = chatDraft.trim();
                        if (!value) return;
                        setChatDraft("");
                        void roomSync.sendChat(value, {
                          userId: api.profile?.user_id || "local",
                          displayName: profile.name,
                          role: roomRole,
                        });
                      }}
                    >
                      <input
                        aria-label="Tin nhắn phòng học"
                        value={chatDraft}
                        onChange={event => setChatDraft(event.target.value)}
                        maxLength={500}
                        disabled={managedRoom.room.status === "closed"}
                        placeholder={managedRoom.room.status === "closed" ? "Phòng đã đóng" : "Nhập tin nhắn gửi tới mọi người trong phòng…"}
                      />
                      <button type="submit" disabled={!chatDraft.trim() || managedRoom.room.status === "closed"} aria-label="Gửi tin nhắn">
                        <Icon name="send" size={18} />
                      </button>
                    </form>
                  </>
                ) : (
                  <>
                    <div className="chat-message">
                      <span className="mini-avatar violet">AN</span>
                      <div><b>Anh</b><small>01:38</small><p>Mọi người nghe rõ không?</p></div>
                    </div>
                    <div className="chat-message">
                      <span className="mini-avatar green">JL</span>
                      <div><b>Julia</b><small>01:40</small><p>Rõ lắm! Từ trên biển hiệu vừa rồi rất hay.</p></div>
                    </div>
                    <div className="chat-message mine">
                      <div><b>Bạn</b><small>01:41</small><p>Mình đã lưu vào danh sách từ vựng rồi.</p></div>
                    </div>
                    {localMessages.map(message => <div className="chat-message mine" key={message.id}><div><b>Bạn · Bản mẫu</b><small>{message.time}</small><p>{message.text}</p></div></div>)}
                    <p className="learner-chat-note">Tin nhắn thử chỉ hiển thị trên thiết bị này, chưa gửi cho người khác.</p>
                    <form className="chat-input" onSubmit={event => { event.preventDefault(); const value = chatDraft.trim(); if (!value) return; setLocalMessages(items => [...items, { id: crypto.randomUUID(), text: value, time: new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(new Date()) }]); setChatDraft(""); }}><input aria-label="Tin nhắn thử" value={chatDraft} onChange={event => setChatDraft(event.target.value)} maxLength={500} placeholder="Viết tin nhắn thử…" /><button type="submit" disabled={!chatDraft.trim()} aria-label="Gửi tin nhắn thử"><Icon name="send" size={18} /></button></form>
                  </>
                )}
              </div>
            )}

            <div className="vocab-section">
              <div className="vocab-header">
                <div><span>Từ vựng đã lưu</span><b>{savedWords.length}</b></div>
                <button><Icon name="chevron" size={17} /></button>
              </div>
              <div className="word-list">
                {savedWords.map((item) => (
                  <article className={`word-card ${selectedWord === (item.id || item.word) ? "selected" : ""}`} key={item.id || item.word}>
                    <span className={`word-accent ${item.color}`} />
                    <button className="word-main" onClick={() => setSelectedWord(item.id || item.word)} aria-label={`Xem từ ${item.word}`}><strong>{item.word}</strong><small>{item.reading}</small></button>
                    <span className="word-meaning">{item.meaning}</span>
                    <button className="word-audio" disabled={!("speechSynthesis" in window)} onClick={() => pronounce(item.word, .85, item.language || "ja")} aria-label={`Nghe ${item.word}`}><Icon name="volume" size={15} /></button>
                    <button disabled={REAL_API && api.busy} onClick={() => removeWord(item.id || item.word)} aria-label={`Xóa ${item.word}`}>
                      <Icon name="x" size={15} />
                    </button>
                  </article>
                ))}
                {savedWords.length === 0 && <p className="empty-state">Chọn từ trên video để lưu lại.</p>}
              </div>
              <button className="review-button" onClick={() => openReview("ja", REAL_API ? api.words.map(item => item.word_id) : null)}><Icon name="book" size={18} /> Ôn tập {savedWords.length} từ</button>
            </div>
          </aside>
        </div>
      </main>
      )}

      {accountView && <AccountPanels key={accountView} view={accountView} profile={profile} onSave={saveProfile} connected={REAL_API} emailVerified={api.profile?.email_verified} onRegister={api.register} onAuthAction={api.authAction} onNavigate={setAccountView} onClose={() => setAccountView(null)} />}
      {review && <ReviewCards onReview={REAL_API ? api.reviewWord : undefined} title={REAL_API || review === "ja" ? "Ôn tập từ đã lưu" : review === "fr" ? "Tiếng Pháp du lịch · Mẫu" : "Tiếng Anh hằng ngày · Mẫu"} words={REAL_API ? realReviewWords : review === "ja" ? savedWords : review === "fr" ? [{ word: "bonjour", reading: "bon-jour", meaning: "xin chào" }, { word: "merci", reading: "mer-ci", meaning: "cảm ơn" }, { word: "voyage", reading: "vo-yage", meaning: "chuyến đi" }] : [{ word: "coffee", reading: "/ˈkɒfi/", meaning: "cà phê" }, { word: "subway", reading: "/ˈsʌbweɪ/", meaning: "tàu điện ngầm" }, { word: "quiet", reading: "/ˈkwaɪət/", meaning: "yên tĩnh" }]} onClose={() => { setReview(null); setReviewIds(null); }} />}
      {historyDetail && <AppDialog title={historyDetail.title} description={REAL_API ? "Thông tin và văn bản đã nhận dạng trong buổi học. Video chưa được lưu để phát lại." : "Thông tin phiên mẫu; chưa có video đã ghi."} onClose={() => setHistoryDetail(null)}><p className="app-notice">{historyDetail.date} · {historyDetail.duration} · {historyDetail.language}</p>{REAL_API && historyDetail.session_id && <OcrHistory key={historyDetail.session_id} sessionId={historyDetail.session_id} savedWords={api.words} collections={api.collections} onSave={api.saveVocabulary} />}<div className="app-dialog-actions"><button className="app-btn" onClick={() => setHistoryDetail(null)}>Đóng</button><button className="app-btn app-btn-primary" disabled={REAL_API && api.busy} onClick={() => { void resumeHistory(historyDetail); }}>{REAL_API && !historyDetail.ended_at ? historyDetail.mode === "group" ? "Quản lý phòng" : "Tiếp tục phiên học" : "Bắt đầu phiên mới"}</button></div></AppDialog>}
      {REAL_API && roomManagementOpen && managedRoom && <RoomManagement value={managedRoom} userId={api.profile?.user_id || ""} onChange={next => {
        if (next) { applyRoomSnapshot(next); return; }
        api.clearSession(managedRoom.session.session_id); ocr.stop(); media.stop();
        if (roomRecording) { roomRecorderRef.current?.stop(); roomRecordStreamRef.current?.getTracks().forEach(track => track.stop()); setRoomRecording(false); }
        setManagedRoom(null); setRoomManagementOpen(false); setRoomTool(null); setScreen(current => current === "room" ? "lobby" : current);
      }} onClose={() => setRoomManagementOpen(false)} onMutation={() => uiAction(api.refresh())} />}
      {roomTool === "source" && canShareSource && <AppDialog title="Bạn muốn học từ đâu?" description={REAL_API ? "Chọn nguồn để xem trên thiết bị. Khi bấm Nhận dạng chữ, các frame ảnh được gửi đến bộ OCR." : "Chọn nguồn để xem trước trên thiết bị."} onClose={() => setRoomTool(null)}><div className="learner-source-options"><button aria-label="Chia sẻ màn hình" onClick={async () => { if (await media.share()) setRoomTool(null); }} disabled={media.pending}><Icon name="camera" size={25} /><span><strong>{media.pending ? "Đang chọn cửa sổ…" : "Chia sẻ màn hình"}</strong><small>Chọn tab, cửa sổ hoặc màn hình bạn muốn học.</small></span><Icon name="chevron" size={17} /></button><button aria-label="Mở video trên máy" onClick={() => media.fileRef.current?.click()} disabled={media.pending}><Icon name="play" size={25} /><span><strong>Mở video trên máy</strong><small>Video chỉ mở trên trình duyệt; OCR nhận từng frame khi bạn bắt đầu.</small></span><Icon name="chevron" size={17} /></button></div>{media.error && <p className="app-inline-error" role="alert">{media.error}</p>}<p className="app-muted">Bạn có thể dừng chia sẻ hoặc đổi nguồn bất cứ lúc nào. Nếu trình duyệt không hỗ trợ chia sẻ màn hình, hãy mở video.</p></AppDialog>}
      {roomTool === "participants" && <AppDialog title="Thành viên trong phòng" description={realGroup ? `${managedRoom.room.member_count} thành viên · Tự động cập nhật khi có người tham gia hoặc rời phòng.` : "Danh sách minh họa cho giao diện phòng học."} onClose={() => setRoomTool(null)}>
        <div className="learner-participant-list">{realGroup ? roomSync.members.map(person => <div key={person.membership_id}><span>{person.display_name.slice(0, 2).toUpperCase()}</span><strong>{person.display_name}{person.user_id === api.profile?.user_id ? " · Bạn" : ""}</strong><small>{person.room_role === "host" ? "Chủ phòng" : "Thành viên"}</small></div>) : [{ name: roomRole === "host" ? `${profile.name} (Bạn)` : "Anh Nguyễn", role: "Chủ phòng" }, { name: roomRole === "member" ? `${profile.name} (Bạn)` : "Anh Nguyễn", role: "Thành viên" }, { name: "Julia", role: "Thành viên" }, { name: "Minh Khang", role: "Thành viên" }, { name: "Thu Hà", role: "Thành viên" }].map(person => <div key={person.name}><span>{person.name.split(" ").filter(Boolean).map(part => part[0]).slice(0, 2).join("")}</span><strong>{person.name}</strong><small>{person.role}</small></div>)}</div>
        {realGroup && !roomSync.members.length && <p className="app-muted">{managedRoom.room.status === "closed" ? "Phòng đã đóng." : roomSync.error || "Đang tải danh sách thành viên…"}</p>}
        <p className="app-notice">{roomRole === "host" ? "Chủ phòng có thể chọn nguồn học và gửi văn bản OCR cho phòng." : "Bạn có thể tra từ và lưu từ vựng từ văn bản chung. Quyền chọn nguồn học thuộc chủ phòng."}</p>
      </AppDialog>}

      {dialog && (
        <div className="dialog-backdrop" role="presentation" onMouseDown={() => setDialog(null)}>
          <section className="room-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="dialog-close" onClick={() => setDialog(null)} aria-label="Đóng"><Icon name="x" size={19} /></button>
            <span className={`dialog-icon ${dialog === "join" ? "violet" : ""}`}>
              <Icon name={dialog === "create" ? "plus" : "people"} size={25} />
            </span>
            <small>{dialog === "create" ? "PHÒNG HỌC MỚI" : "THAM GIA CÙNG BẠN BÈ"}</small>
            <h2 id="dialog-title">{dialog === "create" ? "Tạo phòng học" : "Nhập mã phòng"}</h2>
            <p>{dialog === "create" ? "Thiết lập một không gian học và chia sẻ mã mời với bạn bè." : REAL_API ? "Nhập mã phòng gồm 8 ký tự do chủ phòng gửi." : "Mã phòng được gửi bởi người tạo phòng."}</p>
            {dialog === "create" ? (
              <form onSubmit={(event) => { event.preventDefault(); enterRoom("group", roomTitle || "Phòng học mới"); }}>
                <label>Tên phòng<input value={roomTitle} onChange={(event) => setRoomTitle(event.target.value)} placeholder="Ví dụ: Luyện nghe tối thứ 6" autoFocus /></label>
                <label>Ngôn ngữ
                  <select value={groupLanguage} onChange={event => setGroupLanguage(event.target.value)}><option value="ja">Tiếng Nhật</option><option value="zh">Tiếng Trung</option></select>
                </label>
                <div className="dialog-options"><span>Cho phép thành viên lưu từ chung</span><input type="checkbox" checked={sharedVocabularyEnabled} onChange={event => setSharedVocabularyEnabled(event.target.checked)} /></div>
                <button className="dialog-submit" type="submit" disabled={roomPending}>Tạo phòng và tiếp tục <Icon name="chevron" size={16} /></button>
              </form>
            ) : (
              <form onSubmit={(event) => { event.preventDefault(); if (joinCode.trim()) enterRoom("group", "Phòng học tham gia · Mẫu", "member"); }}>
                <label>Mã phòng
                  <input className="code-input" value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} placeholder={REAL_API ? "ABCD2345" : "LINGO-3821"} maxLength={REAL_API ? 8 : 20} pattern={REAL_API ? "[A-HJ-NP-Z2-9]{8}" : undefined} autoFocus />
                </label>
                <button className="dialog-submit" type="submit" disabled={!joinCode.trim() || roomPending}>Tham gia phòng <Icon name="chevron" size={16} /></button>
                <span className="dialog-help">Chưa có mã? Hãy nhờ chủ phòng gửi liên kết mời.</span>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
