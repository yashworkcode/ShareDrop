import { getToken, setToken } from './token';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/+$/, '');

export async function api(path, options = {}) {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });

  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const err = new Error(data?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

const remember = (data) => { if (data?.token) setToken(data.token); return data; };

export const authApi = {
  register: async (payload) => remember(await api('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) })),
  login: async (payload) => remember(await api('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) })),
  logout: async () => { try { return await api('/api/auth/logout', { method: 'POST' }); } finally { setToken(null); } },
  me: () => api('/api/auth/me'),
  updateProfile: (payload) => api('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(payload) }),
};

export const userApi = {
  search: (q) => api(`/api/users/search?q=${encodeURIComponent(q)}`),
};

export { API_BASE };
