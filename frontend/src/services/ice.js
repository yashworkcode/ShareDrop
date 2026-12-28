import { api } from './api';

const FALLBACK = [{ urls: 'stun:stun.l.google.com:19302' }];
let cache = null; // { servers, fetchedAt, ttlMs }

/** ICE servers (STUN + short-lived TURN credentials) from the backend. Falls back to public STUN. */
export async function getIceServers() {
  if (cache && Date.now() - cache.fetchedAt < cache.ttlMs) return cache.servers;
  try {
    const data = await api('/api/ice');
    const ttlMs = Math.max(60_000, ((data.ttlSeconds || 3600) * 1000) / 2);
    cache = { servers: data.iceServers?.length ? data.iceServers : FALLBACK, fetchedAt: Date.now(), ttlMs };
    return cache.servers;
  } catch {
    return cache?.servers || FALLBACK;
  }
}

export const clearIceCache = () => { cache = null; };
