import { io } from 'socket.io-client';
import { API_BASE } from './api';
import { getToken } from './token';

let socket = null;

export function getSocket() {
  if (socket) return socket;
  socket = io(API_BASE, {
    withCredentials: true,
    autoConnect: false,
    transports: ['websocket', 'polling'],
    // Evaluated on every (re)connect so a fresh login is always picked up.
    auth: (cb) => cb({ token: getToken() }),
  });
  return socket;
}

export function connectSocket() {
  const s = getSocket();
  if (!s.connected) s.connect();
  return s;
}

export function disconnectSocket() {
  if (socket) socket.disconnect();
}
