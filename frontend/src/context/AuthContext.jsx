import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { authApi } from '../services/api';
import { connectSocket, disconnectSocket, getSocket } from '../services/socket';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await authApi.me();
      setUser(data.user);
      connectSocket();
      return data.user;
    } catch {
      setUser(null);
      disconnectSocket();
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // If a socket connect fails due to auth, clear stale local session state.
  useEffect(() => {
    const socket = getSocket();
    const onConnectError = (err) => {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('auth') || msg.includes('unauthorized') || msg.includes('invalid')) {
        setUser(null);
      }
    };
    socket.on('connect_error', onConnectError);
    return () => socket.off('connect_error', onConnectError);
  }, []);

  const login = async (payload) => {
    const data = await authApi.login(payload);
    setUser(data.user);
    connectSocket();
    return data.user;
  };

  const register = async (payload) => {
    const data = await authApi.register(payload);
    setUser(data.user);
    connectSocket();
    return data.user;
  };

  const logout = async () => {
    try { await authApi.logout(); } catch {}
    setUser(null);
    disconnectSocket();
  };

  const updateUsername = async (username) => {
    const data = await authApi.updateProfile({ username });
    setUser(data.user);
    // Reconnect socket so server-side socket identity matches the new username
    disconnectSocket();
    connectSocket();
    return data;
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refresh, updateUsername }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
