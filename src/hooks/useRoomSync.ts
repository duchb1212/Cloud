import { useCallback, useEffect, useRef, useState } from "react";
import { ApiFailure, learningClient, type OcrResult, type RoomChatMessage, type RoomLiveFrame, type RoomMember, type RoomSnapshot } from "../api/learning";
import { loadRoomOcrResults, type RoomOcrState } from "../api/roomOcr";

type Props = { enabled: boolean; value: RoomSnapshot | null; roomCode?: string; onSnapshot: (value: RoomSnapshot) => void };

function mergeMessages(existing: RoomChatMessage[], incoming: RoomChatMessage[]): RoomChatMessage[] {
  const map = new Map<string, RoomChatMessage>();
  for (const item of existing) map.set(item.id, item);
  for (const item of incoming) map.set(item.id, item);
  return [...map.values()].sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-100);
}

export default function useRoomSync({ enabled, value, roomCode, onSnapshot }: Props) {
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [results, setResults] = useState<OcrResult[]>([]);
  const [liveFrame, setLiveFrame] = useState<RoomLiveFrame | null>(null);
  const [messages, setMessages] = useState<RoomChatMessage[]>([]);
  const [error, setError] = useState("");
  const [accessLost, setAccessLost] = useState(false);
  const callback = useRef(onSnapshot); callback.current = onSnapshot;
  const latest = useRef(value); latest.current = value;
  const channelRef = useRef<BroadcastChannel | null>(null);
  const roomId = value?.room.room_id;
  const userId = value?.membership.user_id;
  const effectiveCode = value?.room.code || roomCode || "";

  useEffect(() => {
    if (!effectiveCode || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(`lingualive-room-${effectiveCode}`);
    channelRef.current = channel;
    channel.onmessage = (event) => {
      const data = event.data as { type?: string; frame?: RoomLiveFrame | null; message?: RoomChatMessage } | undefined;
      if (!data) return;
      if (data.type === "frame") {
        setLiveFrame(data.frame || null);
      } else if (data.type === "chat" && data.message) {
        setMessages((prev) => mergeMessages(prev, [data.message!]));
      }
    };
    return () => {
      channel.close();
      if (channelRef.current === channel) channelRef.current = null;
    };
  }, [effectiveCode]);

  useEffect(() => {
    setMembers([]); setResults([]); setLiveFrame(null); setMessages([]); setError(""); setAccessLost(false);
    if (!enabled || !roomId) return;
    const controller = new AbortController();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let state: RoomOcrState | null = null;
    const current = () => !cancelled && !controller.signal.aborted && latest.current?.room.room_id === roomId;
    const refresh = async () => {
      try {
        const snapshot = await learningClient.getRoom(roomId);
        if (!current()) return;
        const known = latest.current;
        if (!known || (known.room.version <= snapshot.room.version && known.session.version <= snapshot.session.version && known.session.latest_seq <= snapshot.session.latest_seq)) {
          callback.current(snapshot);
        }
        if (!state || state.sourceId !== snapshot.session.current_source_id) setResults([]);
        const [nextMembers, liveState] = await Promise.all([
          learningClient.roomMembers(roomId),
          learningClient.getRoomLive(roomId, controller.signal).catch(() => null),
        ]);
        if (!current()) return;
        setMembers(nextMembers);
        if (liveState) {
          setLiveFrame(liveState.frame);
          if (Array.isArray(liveState.messages)) {
            setMessages((prev) => mergeMessages(prev, liveState.messages));
          }
        }
        const next = await loadRoomOcrResults(snapshot.session, state, controller.signal);
        if (!current()) return;
        const newest = latest.current;
        if (newest && (newest.session.version > snapshot.session.version || newest.session.current_source_id !== snapshot.session.current_source_id)) return;
        state = next; setResults(next.results); setError("");
      } catch (reason) {
        if (!current()) return;
        if (reason instanceof ApiFailure && reason.status === 403 && reason.code === "FORBIDDEN") setAccessLost(true);
        setError(reason instanceof Error ? reason.message : "Chưa đồng bộ được dữ liệu phòng học.");
      } finally {
        if (current()) timer = setTimeout(() => { void refresh(); }, 1500);
      }
    };
    void refresh();
    return () => { cancelled = true; controller.abort(); clearTimeout(timer); };
  }, [enabled, roomId, userId]);

  const publishFrame = useCallback(async (payload: { data_url: string | null; width?: number; height?: number; source_name?: string }) => {
    const frameObj: RoomLiveFrame | null = payload.data_url
      ? {
          data_url: payload.data_url,
          width: payload.width || 640,
          height: payload.height || 360,
          source_name: payload.source_name || "Màn hình chủ phòng",
          updated_at: new Date().toISOString(),
        }
      : null;
    try {
      channelRef.current?.postMessage({ type: "frame", frame: frameObj });
    } catch { /* ignore BroadcastChannel errors */ }
    if (enabled && roomId) {
      try {
        await learningClient.putRoomFrame(roomId, payload);
      } catch { /* ignore transient frame upload errors */ }
    }
  }, [enabled, roomId]);

  const sendChat = useCallback(async (text: string, sender: { userId: string; displayName: string; role: "host" | "member" }) => {
    const clean = text.trim();
    if (!clean) return;
    if (enabled && roomId) {
      try {
        const created = await learningClient.sendRoomChat(roomId, clean);
        setMessages((prev) => mergeMessages(prev, [created]));
        try { channelRef.current?.postMessage({ type: "chat", message: created }); } catch { /* ignore */ }
        return;
      } catch {
        // Fallback to local/BroadcastChannel message if backend endpoint is not yet updated
      }
    }
    const fallbackMsg: RoomChatMessage = {
      id: crypto.randomUUID(),
      user_id: sender.userId,
      display_name: sender.displayName,
      room_role: sender.role,
      text: clean,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => mergeMessages(prev, [fallbackMsg]));
    try { channelRef.current?.postMessage({ type: "chat", message: fallbackMsg }); } catch { /* ignore */ }
  }, [enabled, roomId]);

  // Never display a previous room or source while a new polling request is pending.
  const currentResults = enabled && value ? results.filter(result => result.session_id === value.session.session_id && result.source_id === value.session.current_source_id) : [];
  return {
    members: enabled ? members : [],
    results: currentResults,
    liveFrame,
    messages,
    publishFrame,
    sendChat,
    error: enabled ? error : "",
    accessLost: enabled && accessLost,
  };
}
