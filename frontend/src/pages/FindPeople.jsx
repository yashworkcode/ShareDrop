import { useEffect, useState } from 'react';
import { Search, Send, Wifi, WifiOff, Loader2 } from 'lucide-react';
import { userApi } from '../services/api';
import { useTransfer } from '../context/TransferContext';
import { initials } from '../utils/format';
import { getSocket } from '../services/socket';

export default function FindPeoplePage() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [files, setFiles] = useState([]);
  const { sendShareRequest, showNotice, activeTransfer } = useTransfer();

  // Debounced search
  useEffect(() => {
    const q = query.trim();
    if (!q) { setResults([]); setError(''); return; }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const data = await userApi.search(q);
        if (!cancelled) {
          setResults(data.users || []);
          setError('');
        }
      } catch (e) {
        if (!cancelled) setError(e.message || 'Search failed');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query]);

  // Live presence updates
  useEffect(() => {
    const socket = getSocket();
    const onUpdate = ({ username, online }) => {
      setResults((prev) => prev.map((u) => u.username === username ? { ...u, online } : u));
      setSelectedUser((prev) => prev && prev.username === username ? { ...prev, online } : prev);
    };
    socket.on('presence:update', onUpdate);
    return () => socket.off('presence:update', onUpdate);
  }, []);

  const openShare = (user) => {
    setSelectedUser(user);
    setFiles([]);
  };

  const onSend = () => {
    if (!selectedUser) return;
    if (files.length === 0) { showNotice('error', 'Select at least one file to share.'); return; }
    const res = sendShareRequest({ toUsername: selectedUser.username, files });
    if (!res.ok) { showNotice('error', res.message); return; }
    showNotice('info', `Share request sent to @${selectedUser.username}.`);
    setSelectedUser(null);
    setFiles([]);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">Find people</h1>
        <p className="mt-2 text-white/50">Search by username and send a file-sharing request.</p>
      </div>

      <div className="panel p-4 sm:p-5">
        <label className="label" htmlFor="search">Search username</label>
        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-white/35" />
          <input
            id="search"
            className="input pl-11"
            placeholder="Search for people..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
          {loading && <Loader2 className="absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40 animate-spin" />}
        </div>
      </div>

      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div>}

      <div className="space-y-3">
        {query.trim() && !loading && results.length === 0 && !error && (
          <div className="panel p-8 text-center text-white/45 text-sm">No users found for "{query.trim()}".</div>
        )}

        {results.map((u) => (
          <div key={u.id || u.username} className="panel p-4 flex items-center gap-4">
            <div className="h-11 w-11 rounded-full bg-white/[0.06] border border-white/10 flex items-center justify-center text-sm font-semibold text-white/85 flex-shrink-0">
              {initials(u.username)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium text-white truncate">@{u.username}</p>
                <span className={`inline-flex items-center gap-1.5 text-xs ${u.online ? 'text-emerald-300' : 'text-white/35'}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${u.online ? 'bg-emerald-400' : 'bg-white/25'}`} />
                  {u.online ? 'Online' : 'Offline'}
                </span>
              </div>
              <p className="text-xs text-white/35 mt-0.5">Share files directly and privately</p>
            </div>
            <button
              onClick={() => openShare(u)}
              className="btn-secondary px-4 py-2.5"
              disabled={!u.online || !!activeTransfer}
              title={!u.online ? 'User is offline' : 'Send files'}
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Share</span>
            </button>
          </div>
        ))}

        {!query.trim() && (
          <div className="panel p-8 text-center">
            <div className="mx-auto mb-3 h-10 w-10 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center">
              <Search className="h-4 w-4 text-white/50" />
            </div>
            <p className="text-sm text-white/55">Type a username to find someone on ShareDrop.</p>
            <p className="text-xs text-white/35 mt-1">Email addresses are never shown in search results.</p>
          </div>
        )}
      </div>

      {/* Share modal */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-lg panel p-6 bg-[#141416] shadow-soft">
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <h2 className="text-lg font-semibold text-white">Share with @{selectedUser.username}</h2>
                <p className="text-sm text-white/45 mt-1">Select files and send a sharing request.</p>
              </div>
              <span className={`inline-flex items-center gap-1.5 text-xs mt-1 ${selectedUser.online ? 'text-emerald-300' : 'text-white/35'}`}>
                {selectedUser.online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                {selectedUser.online ? 'Online' : 'Offline'}
              </span>
            </div>

            <div className="space-y-4">
              <div>
                <label className="label" htmlFor="share-files">Files</label>
                <input
                  id="share-files"
                  type="file"
                  multiple
                  onChange={(e) => setFiles(Array.from(e.target.files || []))}
                  className="block w-full text-sm text-white/70 file:mr-4 file:rounded-lg file:border-0 file:bg-white/10 file:px-4 file:py-2.5 file:text-sm file:font-medium file:text-white hover:file:bg-white/15"
                />
                {files.length > 0 && (
                  <p className="mt-2 text-xs text-white/45">{files.length} file{files.length !== 1 ? 's' : ''} selected</p>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button onClick={() => setSelectedUser(null)} className="btn-secondary">Cancel</button>
                <button onClick={onSend} className="btn-primary" disabled={!selectedUser.online || files.length === 0 || !!activeTransfer}>
                  Send request
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
