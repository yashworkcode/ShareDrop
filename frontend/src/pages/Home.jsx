import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTransfer } from '../context/TransferContext';
import { Upload, File as FileIcon, X, Wifi, WifiOff, Copy, Check, QrCode, LogIn, ArrowRight, Clock, ShieldCheck } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { formatBytes } from '../utils/format';

function statusLabel(status) {
  const map = { requesting: 'Requesting...', 'waiting-accept': 'Waiting for acceptance', connecting: 'Connecting', transferring: 'Transferring', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled', rejected: 'Declined' };
  return map[status] || status;
}

export default function HomePage() {
  const { user } = useAuth();
  const { socketConnected, sendShareRequest, activeTransfer, recentActivity, createRoom, joinRoom, leaveRoom, showNotice } = useTransfer();
  const location = useLocation();
  const fileInputRef = useRef(null);

  const [selectedFiles, setSelectedFiles] = useState([]);
  const [dragOver, setDragOver] = useState(false);
  const [targetUsername, setTargetUsername] = useState('');
  const [joinedRoom, setJoinedRoom] = useState(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [busyRoom, setBusyRoom] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const code = (params.get('room') || '').trim().toUpperCase();
    if (code) setJoinCodeInput(code);
  }, [location.search]);

  const totalSize = useMemo(() => selectedFiles.reduce((a, f) => a + f.size, 0), [selectedFiles]);

  const onFiles = (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    setSelectedFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}-${f.size}-${f.lastModified}`));
      const next = [...prev];
      for (const f of files) {
        const key = `${f.name}-${f.size}-${f.lastModified}`;
        if (!seen.has(key)) { next.push(f); seen.add(key); }
      }
      return next;
    });
  };

  const onDrop = (e) => { e.preventDefault(); setDragOver(false); onFiles(e.dataTransfer.files); };
  const removeFile = (idx) => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx));
  const clearFiles = () => setSelectedFiles([]);

  const handleSend = () => {
    const to = targetUsername.trim().replace(/^@/, '');
    if (!to) { showNotice('error', 'Enter a username to share with.'); return; }
    if (selectedFiles.length === 0) { showNotice('error', 'Select at least one file.'); return; }
    const res = sendShareRequest({ toUsername: to, files: selectedFiles, roomCode: joinedRoom?.roomCode || null });
    if (!res.ok) showNotice('error', res.message);
  };

  const handleCreateRoom = async () => {
    setBusyRoom(true);
    try {
      const code = await createRoom();
      setJoinedRoom({ roomCode: code, hostUsername: user.username });
      showNotice('info', `Room created: ${code}`);
    } catch (e) { showNotice('error', e.message || 'Could not create room'); }
    finally { setBusyRoom(false); }
  };

  const handleJoinRoom = async () => {
    const code = joinCodeInput.trim().toUpperCase();
    if (!code) return;
    setBusyRoom(true);
    try {
      const res = await joinRoom(code);
      setJoinedRoom(res);
      showNotice('info', `Joined room ${res.roomCode}`);
    } catch (e) { showNotice('error', e.message || 'Could not join room'); }
    finally { setBusyRoom(false); }
  };

  const handleLeaveRoom = () => {
    if (joinedRoom?.roomCode) leaveRoom(joinedRoom.roomCode);
    setJoinedRoom(null);
  };

  const copyCode = async () => {
    const code = joinedRoom?.roomCode;
    if (!code) return;
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {}
  };

  const roomLink = joinedRoom?.roomCode ? `${window.location.origin}/?room=${joinedRoom.roomCode}` : '';

  return (
    <div className="space-y-8">
      <section className="pt-4 sm:pt-8">
        <div className="max-w-3xl">
          <p className="text-sm font-medium text-brand-400 mb-3 tracking-wide">Private. Direct. No uploads.</p>
          <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight text-white">
            Share files. <span className="text-white/50">Simply.</span>
          </h1>
          <p className="mt-4 text-base sm:text-lg text-white/55 max-w-2xl">
            Private, fast and direct file sharing. Send files device-to-device with WebRTC.
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <section className="panel p-5 sm:p-6">
            <div className="flex items-center justify-between gap-4 mb-4">
              <div>
                <h2 className="text-base font-semibold text-white">Select files</h2>
                <p className="text-sm text-white/45 mt-1">Choose files to send directly to another person.</p>
              </div>
              {selectedFiles.length > 0 && (
                <button onClick={clearFiles} className="text-sm text-white/50 hover:text-white transition">Clear</button>
              )}
            </div>

            <div
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              className={`relative rounded-2xl border border-dashed px-6 py-10 text-center transition ${dragOver ? 'border-brand-400 bg-brand-500/10' : 'border-white/15 bg-white/[0.02] hover:bg-white/[0.03]'}`}
            >
              <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
              <div className="mx-auto mb-4 h-12 w-12 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center">
                <Upload className="h-5 w-5 text-white/70" />
              </div>
              <p className="text-white font-medium">Drag and drop files here</p>
              <p className="mt-1 text-sm text-white/45">or choose files from your device</p>
              <button onClick={() => fileInputRef.current?.click()} className="btn-primary mt-5">Select Files</button>
              <p className="mt-4 text-xs text-white/35">Files are sent directly between devices. They are never uploaded to the server.</p>
            </div>

            {selectedFiles.length > 0 && (
              <div className="mt-5 space-y-2">
                <div className="flex items-center justify-between text-sm text-white/55 px-1">
                  <span>{selectedFiles.length} file{selectedFiles.length !== 1 ? 's' : ''} selected</span>
                  <span>{formatBytes(totalSize)}</span>
                </div>
                <div className="max-h-56 overflow-auto space-y-2 pr-1">
                  {selectedFiles.map((file, idx) => (
                    <div key={`${file.name}-${file.size}-${file.lastModified}-${idx}`} className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2.5">
                      <div className="h-9 w-9 rounded-lg bg-white/[0.04] flex items-center justify-center flex-shrink-0">
                        <FileIcon className="h-4 w-4 text-white/60" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm text-white truncate">{file.name}</div>
                        <div className="text-xs text-white/40">{formatBytes(file.size)}</div>
                      </div>
                      <button onClick={() => removeFile(idx)} className="p-2 text-white/35 hover:text-white transition" aria-label="Remove file">
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="panel p-5 sm:p-6">
            <h2 className="text-base font-semibold text-white">Send to a person</h2>
            <p className="text-sm text-white/45 mt-1 mb-4">Enter a username to send a sharing request. You can also find people from the Find People page.</p>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1">
                <label className="sr-only" htmlFor="target-username">Username</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-white/35">@</span>
                  <input id="target-username" className="input pl-9" placeholder="username" value={targetUsername} onChange={(e) => setTargetUsername(e.target.value)} />
                </div>
              </div>
              <button onClick={handleSend} className="btn-primary sm:min-w-[160px]" disabled={!socketConnected || !!activeTransfer}>
                Send request <ArrowRight className="h-4 w-4" />
              </button>
            </div>
            {joinedRoom && (
              <p className="mt-3 text-xs text-white/45">
                Room <span className="text-brand-400 font-medium">{joinedRoom.roomCode}</span> is active. The recipient must be in the same room for room-based sharing.
              </p>
            )}
          </section>

          <section className="panel p-5 sm:p-6">
            <div className="flex items-center gap-2 mb-4">
              <Clock className="h-4 w-4 text-white/50" />
              <h2 className="text-base font-semibold text-white">Recent activity</h2>
            </div>
            {recentActivity.length === 0 ? (
              <p className="text-sm text-white/40">No transfers yet. Your recent sharing activity will appear here.</p>
            ) : (
              <div className="space-y-3">
                {recentActivity.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-4 py-2 border-b border-white/5 last:border-0">
                    <div className="min-w-0">
                      <p className="text-sm text-white">
                        {item.direction === 'sent' ? 'Sent to' : 'Received from'} <span className="text-white/80 font-medium">@{item.peer}</span>
                      </p>
                      <p className="text-xs text-white/40 mt-0.5">
                        {item.filesCount} file{item.filesCount !== 1 ? 's' : ''} · {formatBytes(item.totalBytes || 0)}
                      </p>
                    </div>
                    <span className={`text-xs px-2.5 py-1 rounded-full border ${item.status === 'completed' ? 'text-emerald-300 border-emerald-500/20 bg-emerald-500/10' : item.status === 'failed' ? 'text-red-300 border-red-500/20 bg-red-500/10' : 'text-white/60 border-white/10 bg-white/[0.03]'}`}>
                      {statusLabel(item.status)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="space-y-6">
          <section className="panel p-5">
            <h2 className="text-sm font-semibold text-white mb-4">Connection status</h2>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-white/55">Account</span>
                <span className="text-sm text-white">@{user?.username}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-white/55">Signaling</span>
                <span className={`inline-flex items-center gap-2 text-sm ${socketConnected ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {socketConnected ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
                  {socketConnected ? 'Connected' : 'Disconnected'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-white/55">Transfer mode</span>
                <span className="text-sm text-white/80">WebRTC P2P</span>
              </div>
            </div>
            <p className="mt-4 text-xs text-white/35 leading-relaxed">
              Files transfer directly between devices. Some networks may require a self-hosted TURN server (coturn) for connectivity.
            </p>
          </section>

          <section className="panel p-5">
            <div className="flex items-center gap-2 mb-2">
              <QrCode className="h-4 w-4 text-white/60" />
              <h2 className="text-sm font-semibold text-white">Nearby / Room code</h2>
            </div>
            <p className="text-xs text-white/45 mb-4 leading-relaxed">
              Optional alternative for sharing without searching. Create a room and share the code or QR.
            </p>

            {!joinedRoom ? (
              <div className="space-y-3">
                <button onClick={handleCreateRoom} className="btn-secondary w-full" disabled={busyRoom || !socketConnected}>Create room code</button>
                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-white/10" />
                  <span className="text-xs text-white/30">or join</span>
                  <div className="h-px flex-1 bg-white/10" />
                </div>
                <div className="flex gap-2">
                  <input className="input uppercase tracking-widest" placeholder="CODE" value={joinCodeInput} onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())} maxLength={6} />
                  <button onClick={handleJoinRoom} className="btn-secondary px-4" disabled={busyRoom || !socketConnected}><LogIn className="h-4 w-4" /></button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4 text-center">
                  <p className="text-xs text-white/45 mb-2">Room code</p>
                  <div className="text-2xl font-semibold tracking-[0.25em] text-white">{joinedRoom.roomCode}</div>
                  <button onClick={copyCode} className="mt-3 inline-flex items-center gap-2 text-xs text-white/55 hover:text-white transition">
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy code'}
                  </button>
                </div>
                <div className="flex justify-center rounded-xl bg-white p-3 w-fit mx-auto">
                  <QRCodeCanvas value={roomLink || joinedRoom.roomCode} size={140} bgColor="#ffffff" fgColor="#111111" />
                </div>
                <p className="text-xs text-white/40 text-center">Scan or share this code. Both users must be in the same room to send a room-based request.</p>
                <button onClick={handleLeaveRoom} className="btn-secondary w-full">Leave room</button>
              </div>
            )}
          </section>

          <section className="panel p-5">
            <div className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center flex-shrink-0">
                <ShieldCheck className="h-4 w-4 text-white/60" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">Integrity & limits</h3>
                <p className="mt-1 text-xs text-white/45 leading-relaxed">
                  Files are verified with SHA-256 after transfer. Very large files depend on browser/device memory unless the File System Access API is available for disk streaming.
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
