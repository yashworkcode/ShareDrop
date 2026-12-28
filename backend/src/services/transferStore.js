/**
 * In-memory transfer authorization records.
 *
 * Lifecycle:
 *   pending   -> waiting for the receiver to accept. Expires PENDING_TTL_MS after creation.
 *   accepted  -> WebRTC signaling is allowed. Stays alive while there is signaling activity and
 *                for ACTIVE_IDLE_TTL_MS after the last touch. A multi-hour 100GB transfer does not
 *                need the server at all once the data channel is open, so this only has to cover
 *                signaling (including ICE restarts / cancel messages).
 *   finished  -> removed (completed / rejected / cancelled).
 */
const transfers = new Map(); // transferId -> record

const PENDING_TTL_MS = 10 * 60 * 1000;
const ACTIVE_IDLE_TTL_MS = 12 * 60 * 60 * 1000;

function isExpired(t, now = Date.now()) {
  if (t.status === "pending") return now - t.createdAt > PENDING_TTL_MS;
  return now - t.lastActivityAt > ACTIVE_IDLE_TTL_MS;
}

export function createTransfer({ transferId, from, to, roomCode, files }) {
  cleanup();
  if (transfers.has(transferId)) return { ok: false, message: "Transfer already exists" };
  for (const t of transfers.values()) {
    if (t.status === "pending" && ((t.from === from && t.to === to) || (t.from === to && t.to === from))) {
      return { ok: false, message: "There is already a pending transfer between these users" };
    }
  }
  const now = Date.now();
  const record = {
    transferId,
    from,
    to,
    roomCode: roomCode || null,
    files,
    totalBytes: files.reduce((a, f) => a + (Number(f.size) || 0), 0),
    status: "pending", // pending | accepted
    createdAt: now,
    lastActivityAt: now,
  };
  transfers.set(transferId, record);
  return { ok: true, transfer: record };
}

export function getTransfer(transferId) {
  const t = transfers.get(transferId);
  if (!t) return null;
  if (isExpired(t)) {
    transfers.delete(transferId);
    return null;
  }
  return t;
}

/** Record activity so a long-running accepted transfer is never expired mid-flight. */
export function touchTransfer(transferId) {
  const t = getTransfer(transferId);
  if (t) t.lastActivityAt = Date.now();
  return t;
}

export function setTransferStatus(transferId, status) {
  const t = getTransfer(transferId);
  if (!t) return null;
  t.status = status;
  t.lastActivityAt = Date.now();
  return t;
}

export function isParticipant(transferId, username) {
  const t = getTransfer(transferId);
  if (!t) return false;
  return t.from === username || t.to === username;
}

export function getPeer(transferId, username) {
  const t = getTransfer(transferId);
  if (!t) return null;
  if (t.from === username) return t.to;
  if (t.to === username) return t.from;
  return null;
}

export function removeTransfer(transferId) {
  transfers.delete(transferId);
}

export function cleanup() {
  const now = Date.now();
  for (const [id, t] of transfers.entries()) {
    if (isExpired(t, now)) transfers.delete(id);
  }
}

export function startCleanupTimer() {
  const timer = setInterval(cleanup, 60 * 1000);
  timer.unref?.();
  return timer;
}
