const onlineByUsername = new Map(); // username -> Set(socketId)

export function markOnline(username, socketId) {
  if (!onlineByUsername.has(username)) onlineByUsername.set(username, new Set());
  onlineByUsername.get(username).add(socketId);
}

export function markOffline(username, socketId) {
  const set = onlineByUsername.get(username);
  if (!set) return;
  set.delete(socketId);
  if (set.size === 0) onlineByUsername.delete(username);
}

export function isOnline(username) {
  return onlineByUsername.has(username);
}

export function getOnlineUsernames() {
  return new Set(onlineByUsername.keys());
}

export function getSocketsForUser(io, username) {
  const ids = onlineByUsername.get(username);
  if (!ids) return [];
  return [...ids].map((id) => io.sockets.sockets.get(id)).filter(Boolean);
}
