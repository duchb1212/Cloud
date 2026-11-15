import { useEffect, useRef, useState } from "react";
import { ApiFailure, learningClient, type OcrResult, type RoomMember, type RoomSnapshot } from "../api/learning";
import { loadRoomOcrResults, type RoomOcrState } from "../api/roomOcr";

type Props = { enabled: boolean; value: RoomSnapshot | null; onSnapshot: (value: RoomSnapshot) => void };

export default function useRoomSync({ enabled, value, onSnapshot }: Props) {
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [results, setResults] = useState<OcrResult[]>([]);
  const [error, setError] = useState("");
  const [accessLost, setAccessLost] = useState(false);
  const callback = useRef(onSnapshot); callback.current = onSnapshot;
  const latest = useRef(value); latest.current = value;
  const roomId = value?.room.room_id;
  const userId = value?.membership.user_id;

  useEffect(() => {
    setMembers([]); setResults([]); setError(""); setAccessLost(false);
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
        if (known && (known.room.version > snapshot.room.version || known.session.version > snapshot.session.version || known.session.latest_seq > snapshot.session.latest_seq)) return;
        callback.current(snapshot);
        if (!state || state.sourceId !== snapshot.session.current_source_id) setResults([]);
        const nextMembers = await learningClient.roomMembers(roomId);
        if (!current()) return;
        setMembers(nextMembers);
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
        if (current()) timer = setTimeout(() => { void refresh(); }, 3000);
      }
    };
    void refresh();
    return () => { cancelled = true; controller.abort(); clearTimeout(timer); };
  }, [enabled, roomId, userId]);

  // Never display a previous room or source while a new polling request is pending.
  const currentResults = enabled && value ? results.filter(result => result.session_id === value.session.session_id && result.source_id === value.session.current_source_id) : [];
  return { members: enabled ? members : [], results: currentResults, error: enabled ? error : "", accessLost: enabled && accessLost };
}
