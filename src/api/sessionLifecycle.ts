import { ApiFailure, learningClient, type StudySession } from "./learning";

type SessionClient = Pick<typeof learningClient, "endSession" | "getRoom" | "closeRoom" | "leaveRoom">;

// A member leaves their membership; only the host closes the shared session.
export async function finishStudySession(session: StudySession, client: SessionClient = learningClient) {
  if (session.mode === "solo") {
    if (session.status === "active") await client.endSession(session);
    return;
  }
  if (!session.room_id) throw new Error("Phiên học nhóm chưa có mã định danh phòng.");
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const current = await client.getRoom(session.room_id);
      if (current.room.status === "closed" || current.membership.left_at !== null) return;
      if (current.room.host_user_id === current.membership.user_id) await client.closeRoom(current.room);
      else await client.leaveRoom(session.room_id);
      return;
    } catch (reason) {
      // Another tab may already have left, closed, or lost access to this room.
      if (reason instanceof ApiFailure && ((reason.status === 403 && reason.code === "FORBIDDEN") || reason.code === "ROOM_CLOSED" || reason.code === "ROOM_NOT_FOUND")) return;
      if (!(reason instanceof ApiFailure) || reason.code !== "VERSION_CONFLICT" || attempt === 2) throw reason;
    }
  }
}
