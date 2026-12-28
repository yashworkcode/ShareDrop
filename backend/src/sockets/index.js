import User from "../models/User.js";
import { getTokenFromSocket, verifyToken } from "../middleware/auth.js";
import { markOnline, markOffline, getSocketsForUser, isOnline } from "./presence.js";
import { createTransfer, getTransfer, setTransferStatus, touchTransfer, isParticipant, getPeer, removeTransfer } from "../services/transferStore.js";

// In-memory room tracking (ephemeral). Rooms are for optional nearby/code sharing.
const rooms = new Map(); // roomCode -> { hostUsername, members: Set<username> }

function safeRoomCode(code) {
  return /^[A-Z0-9]{6}$/.test(code || "");
}

function makeRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function emitToUser(io, username, event, payload) {
  for (const s of getSocketsForUser(io, username)) s.emit(event, payload);
}

function makeRateLimiter(limit, windowMs) {
  const hits = new Map(); // key -> {count, resetAt}
  return (key) => {
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || now > entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  };
}

const canRequest = makeRateLimiter(20, 60_000);
const canSignal = makeRateLimiter(400, 60_000);

function sanitizeFiles(files) {
  if (!Array.isArray(files)) return [];
  return files.slice(0, 200).map((f) => {
    const sizeNum = Number(f?.size);
    return {
      name: String(f?.name || "file").slice(0, 255),
      size: Number.isFinite(sizeNum) && sizeNum >= 0 ? Math.floor(sizeNum) : 0,
      type: String(f?.type || "application/octet-stream").slice(0, 100),
    };
  });
}

export function setupSocket(io) {
  io.use(async (socket, next) => {
    try {
      const token = getTokenFromSocket(socket);
      if (!token) return next(new Error("Authentication required"));
      const payload = verifyToken(token);
      const user = await User.findById(payload.sub).select("username email");
      if (!user) return next(new Error("Invalid session"));
      socket.user = { id: user._id.toString(), username: user.username, email: user.email };
      next();
    } catch {
      next(new Error("Authentication required"));
    }
  });

  io.on("connection", (socket) => {
    const { username } = socket.user;
    markOnline(username, socket.id);
    socket.join(`user:${username}`);
    io.emit("presence:update", { username, online: true });

    socket.emit("session:ready", { username });

    socket.on("presence:query", ({ usernames } = {}) => {
      if (!Array.isArray(usernames)) return;
      const status = {};
      for (const name of usernames.slice(0, 50)) {
        if (typeof name === "string") status[name] = isOnline(name);
      }
      socket.emit("presence:status", status);
    });

    // --- Room (optional QR/code sharing) ---
    socket.on("room:create", () => {
      let code = makeRoomCode();
      while (rooms.has(code)) code = makeRoomCode();
      rooms.set(code, { hostUsername: username, members: new Set([username]) });
      socket.join(`room:${code}`);
      socket.emit("room:created", { roomCode: code });
    });

    socket.on("room:join", ({ roomCode } = {}) => {
      const code = String(roomCode || "").toUpperCase().trim();
      if (!safeRoomCode(code)) return socket.emit("room:error", { message: "Invalid room code" });
      const room = rooms.get(code);
      if (!room) return socket.emit("room:error", { message: "Room not found" });
      room.members.add(username);
      socket.join(`room:${code}`);
      socket.emit("room:joined", { roomCode: code, hostUsername: room.hostUsername });
      socket.to(`room:${code}`).emit("room:peer-joined", { username, roomCode: code });
    });

    socket.on("room:leave", ({ roomCode } = {}) => {
      const code = String(roomCode || "").toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) return;
      room.members.delete(username);
      socket.leave(`room:${code}`);
      socket.to(`room:${code}`).emit("room:peer-left", { username, roomCode: code });
      if (room.members.size === 0) rooms.delete(code);
    });

    // --- Share request flow ---
    // payload: { toUsername, files: [{name,size,type}], transferId, roomCode? }
    socket.on("share:request", (payload = {}) => {
      try {
        if (!canRequest(username)) return socket.emit("share:error", { message: "Too many requests. Please slow down." });

        const toUsername = String(payload?.toUsername || "").trim();
        const transferId = String(payload?.transferId || "").trim();
        const files = sanitizeFiles(payload?.files);
        const roomCode = payload?.roomCode ? String(payload.roomCode).toUpperCase().trim() : null;

        if (!toUsername || !transferId || files.length === 0) {
          return socket.emit("share:error", { message: "Invalid share request" });
        }
        if (!/^[A-Za-z0-9-]{8,64}$/.test(transferId)) {
          return socket.emit("share:error", { message: "Invalid transfer id" });
        }
        if (toUsername === username) {
          return socket.emit("share:error", { message: "You cannot share files with yourself" });
        }
        if (!isOnline(toUsername)) {
          return socket.emit("share:error", { message: "User is not online" });
        }

        const totalSize = files.reduce((a, b) => a + b.size, 0);
        if (totalSize <= 0) return socket.emit("share:error", { message: "Files are empty or invalid" });
        // Soft metadata guardrail. Actual transfer feasibility depends on browser/device/network.
        if (totalSize > 1024 * 1024 * 1024 * 200) {
          return socket.emit("share:error", { message: "Transfer is too large for this version" });
        }

        if (roomCode) {
          if (!safeRoomCode(roomCode)) return socket.emit("share:error", { message: "Invalid room code" });
          const room = rooms.get(roomCode);
          if (!room || !room.members.has(username) || !room.members.has(toUsername)) {
            return socket.emit("share:error", { message: "Both users must be in the same room" });
          }
        }

        const created = createTransfer({ transferId, from: username, to: toUsername, roomCode, files });
        if (!created.ok) return socket.emit("share:error", { message: created.message });

        emitToUser(io, toUsername, "share:incoming", {
          transferId,
          fromUsername: username,
          files,
          roomCode,
        });
        socket.emit("share:request-sent", { transferId, toUsername });
      } catch (err) {
        console.error("share:request error", err);
        socket.emit("share:error", { message: "Could not send share request" });
      }
    });

    socket.on("share:accept", ({ transferId, toUsername } = {}) => {
      const tid = String(transferId || "");
      const target = String(toUsername || ""); // sender
      const t = getTransfer(tid);
      if (!t || t.to !== username || t.from !== target) return;
      if (t.status !== "pending") return;
      setTransferStatus(tid, "accepted");
      emitToUser(io, target, "share:accepted", { transferId: tid, byUsername: username });
    });

    socket.on("share:reject", ({ transferId, toUsername, reason } = {}) => {
      const tid = String(transferId || "");
      const target = String(toUsername || "");
      const t = getTransfer(tid);
      if (!t || t.to !== username || t.from !== target) return;
      setTransferStatus(tid, "rejected");
      emitToUser(io, target, "share:rejected", { transferId: tid, byUsername: username, reason: String(reason || "Declined").slice(0, 120) });
      removeTransfer(tid);
    });

    socket.on("share:cancel", ({ transferId, toUsername } = {}) => {
      const tid = String(transferId || "");
      const target = String(toUsername || "");
      const t = getTransfer(tid);
      if (!t || !isParticipant(tid, username) || getPeer(tid, username) !== target) return;
      setTransferStatus(tid, "cancelled");
      emitToUser(io, target, "share:cancelled", { transferId: tid, byUsername: username });
      removeTransfer(tid);
    });

    // Either participant reports the transfer finished (or failed) so the record can be freed.
    socket.on("share:complete", ({ transferId } = {}) => {
      const tid = String(transferId || "");
      if (!isParticipant(tid, username)) return;
      removeTransfer(tid);
    });

    // --- WebRTC signaling (server only relays messages) ---
    socket.on("webrtc:offer", ({ transferId, toUsername, offer } = {}) => {
      if (!canSignal(username)) return;
      const tid = String(transferId || "");
      const target = String(toUsername || "");
      const t = getTransfer(tid);
      if (!t || t.from !== username || t.to !== target || t.status !== "accepted") return;
      touchTransfer(tid);
      if (!offer || typeof offer !== "object" || typeof offer.type !== "string" || typeof offer.sdp !== "string") return;
      emitToUser(io, target, "webrtc:offer", { transferId: tid, fromUsername: username, offer: { type: offer.type, sdp: offer.sdp } });
    });

    socket.on("webrtc:answer", ({ transferId, toUsername, answer } = {}) => {
      if (!canSignal(username)) return;
      const tid = String(transferId || "");
      const target = String(toUsername || "");
      const t = getTransfer(tid);
      if (!t || t.to !== username || t.from !== target || t.status !== "accepted") return;
      touchTransfer(tid);
      if (!answer || typeof answer !== "object" || typeof answer.type !== "string" || typeof answer.sdp !== "string") return;
      emitToUser(io, target, "webrtc:answer", { transferId: tid, fromUsername: username, answer: { type: answer.type, sdp: answer.sdp } });
    });

    socket.on("webrtc:ice-candidate", ({ transferId, toUsername, candidate } = {}) => {
      if (!canSignal(username)) return;
      const tid = String(transferId || "");
      const target = String(toUsername || "");
      const t = getTransfer(tid);
      if (!t || !isParticipant(tid, username) || getPeer(tid, username) !== target) return;
      if (t.status !== "accepted") return;
      touchTransfer(tid);
      if (!candidate || typeof candidate !== "object") return;
      // Only forward minimal ICE candidate fields
      const safeCandidate = {
        candidate: typeof candidate.candidate === "string" ? candidate.candidate : "",
        sdpMid: typeof candidate.sdpMid === "string" ? candidate.sdpMid : null,
        sdpMLineIndex: Number.isInteger(candidate.sdpMLineIndex) ? candidate.sdpMLineIndex : null,
        usernameFragment: typeof candidate.usernameFragment === "string" ? candidate.usernameFragment : undefined,
      };
      emitToUser(io, target, "webrtc:ice-candidate", { transferId: tid, fromUsername: username, candidate: safeCandidate });
    });

    socket.on("disconnect", () => {
      markOffline(username, socket.id);
      if (!isOnline(username)) {
        io.emit("presence:update", { username, online: false });
        for (const [code, room] of rooms.entries()) {
          if (room.members.has(username)) {
            room.members.delete(username);
            socket.to(`room:${code}`).emit("room:peer-left", { username, roomCode: code });
            if (room.members.size === 0) rooms.delete(code);
          }
        }
      }
    });
  });
}
