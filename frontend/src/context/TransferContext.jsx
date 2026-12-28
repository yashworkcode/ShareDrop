import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getSocket, connectSocket } from '../services/socket';
import { getIceServers } from '../services/ice';
import { useAuth } from './AuthContext';
import { createPeerConnection, setupChannel, sendJSON, runSender, receiveFiles } from '../utils/webrtc';
import { prepareReceiveSinks, purgeStaleTempFiles } from '../utils/saveSinks';
import { makeId, formatBytes } from '../utils/format';

const TransferContext = createContext(null);

const TERMINAL = ['completed', 'failed', 'cancelled', 'rejected'];
const BUSY = ['connecting', 'transferring', 'finalizing'];

export function TransferProvider({ children }) {
  const { user } = useAuth();
  const [socketConnected, setSocketConnected] = useState(false);
  const [incomingRequest, setIncomingRequest] = useState(null); // {transferId, fromUsername, files, roomCode}
  const [activeTransfer, setActiveTransfer] = useState(null);
  const [recentActivity, setRecentActivity] = useState([]);
  const [notice, setNotice] = useState(null); // {type, message}

  const pcRef = useRef(null);
  const channelRef = useRef(null);
  const abortRef = useRef(null);
  const pendingFilesRef = useRef(null);   // File[] for the sender
  const sinkProviderRef = useRef(null);   // where the receiver saves files (chosen on Accept click)
  const iceQueueRef = useRef([]);         // ICE candidates that arrived before the remote description
  const activeTransferRef = useRef(null);
  const incomingRef = useRef(null);
  const wakeLockRef = useRef(null);

  useEffect(() => { activeTransferRef.current = activeTransfer; }, [activeTransfer]);
  useEffect(() => { incomingRef.current = incomingRequest; }, [incomingRequest]);
  useEffect(() => { purgeStaleTempFiles(); }, []);

  const patchTransfer = (patch) => {
    const prev = activeTransferRef.current;
    if (!prev) return null;
    const next = { ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) };
    activeTransferRef.current = next;
    setActiveTransfer(next);
    return next;
  };

  const pushActivity = (entry) => {
    setRecentActivity((prev) => [{ id: makeId(), at: new Date().toISOString(), ...entry }, ...prev].slice(0, 8));
  };

  const showNotice = (type, message) => {
    setNotice({ type, message });
    window.clearTimeout(showNotice._t);
    showNotice._t = window.setTimeout(() => setNotice(null), 5500);
  };

  const cleanupConnection = () => {
    try { channelRef.current?.close(); } catch { /* ignore */ }
    try { pcRef.current?.close(); } catch { /* ignore */ }
    channelRef.current = null;
    pcRef.current = null;
    iceQueueRef.current = [];
  };

  const resetTransfer = () => {
    abortRef.current = null;
    pendingFilesRef.current = null;
    sinkProviderRef.current = null;
    activeTransferRef.current = null;
    setActiveTransfer(null);
  };

  const logEnd = (t, status, message) => pushActivity({
    direction: t.direction === 'sending' ? 'sent' : 'received',
    peer: t.peer, status, filesCount: t.files?.length || 0, totalBytes: t.totalBytes || 0, message,
  });

  const failTransfer = (message) => {
    const t = activeTransferRef.current;
    if (!t || TERMINAL.includes(t.status)) return;
    patchTransfer({ status: 'failed', error: message });
    logEnd(t, 'failed', message);
    try { abortRef.current?.abort(); } catch { /* ignore */ }
    cleanupConnection();
  };

  const markCancelled = (message = 'Cancelled') => {
    const t = activeTransferRef.current;
    if (!t || TERMINAL.includes(t.status)) return;
    patchTransfer({ status: 'cancelled', error: message });
    logEnd(t, 'cancelled');
    cleanupConnection();
  };

  const markCompleted = (extra = {}) => {
    const t = activeTransferRef.current;
    if (!t || TERMINAL.includes(t.status)) return;
    patchTransfer({ status: 'completed', bytesTransferred: t.totalBytes || t.bytesTransferred, endedAt: Date.now(), ...extra });
    logEnd(t, 'completed');
    getSocket().emit('share:complete', { transferId: t.transferId });
    setTimeout(() => cleanupConnection(), 500);
  };

  // Keep the screen awake and warn before closing the tab while a transfer is running.
  useEffect(() => {
    const running = activeTransfer && BUSY.includes(activeTransfer.status);
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    if (running) {
      window.addEventListener('beforeunload', onBeforeUnload);
      if (!wakeLockRef.current && navigator.wakeLock?.request) {
        navigator.wakeLock.request('screen').then((l) => { wakeLockRef.current = l; l.addEventListener('release', () => { wakeLockRef.current = null; }); }).catch(() => {});
      }
    }
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (!running && wakeLockRef.current) { wakeLockRef.current.release().catch(() => {}); wakeLockRef.current = null; }
    };
  }, [activeTransfer?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user) return;
    const socket = connectSocket();

    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);

    const onIncoming = (payload) => {
      if (activeTransferRef.current || incomingRef.current) {
        socket.emit('share:reject', { transferId: payload.transferId, toUsername: payload.fromUsername, reason: 'Recipient is busy' });
        return;
      }
      setIncomingRequest(payload);
    };

    const onRequestSent = ({ transferId, toUsername }) => {
      if (activeTransferRef.current?.transferId !== transferId) return;
      patchTransfer({ status: 'waiting-accept' });
      showNotice('info', `Share request sent to @${toUsername}.`);
    };

    const onRejected = ({ transferId, byUsername, reason }) => {
      const t = activeTransferRef.current;
      if (!t || t.transferId !== transferId) return;
      patchTransfer({ status: 'rejected', error: reason || 'Declined' });
      pushActivity({ direction: 'sent', peer: byUsername, status: 'rejected', filesCount: t.files?.length || 0, totalBytes: t.totalBytes || 0 });
      cleanupConnection();
    };

    const onCancelled = ({ transferId, byUsername }) => {
      if (incomingRef.current?.transferId === transferId) {
        setIncomingRequest(null);
        showNotice('info', `@${byUsername} cancelled the request.`);
        return;
      }
      if (activeTransferRef.current?.transferId !== transferId) return;
      try { abortRef.current?.abort(); } catch { /* ignore */ }
      markCancelled(`Cancelled by @${byUsername}`);
    };

    const onShareError = ({ message }) => {
      showNotice('error', message || 'Sharing error');
      const t = activeTransferRef.current;
      if (t && ['requesting', 'waiting-accept', 'connecting'].includes(t.status)) failTransfer(message || 'Sharing error');
    };

    const attachConnectionWatch = (pc) => (state) => {
      if (pcRef.current !== pc) return;
      if (state === 'failed') {
        failTransfer('Connection failed. A direct peer-to-peer link could not be established. The network may need a TURN relay.');
      } else if (state === 'disconnected') {
        // Transient drops happen (Wi-Fi roaming); only fail if it does not recover.
        setTimeout(() => {
          if (pcRef.current === pc && pc.connectionState === 'disconnected') failTransfer('Connection was interrupted.');
        }, 8000);
      }
    };

    const flushIce = async (pc, transferId) => {
      const queued = iceQueueRef.current.filter((q) => q.transferId === transferId);
      iceQueueRef.current = iceQueueRef.current.filter((q) => q.transferId !== transferId);
      for (const q of queued) { try { await pc.addIceCandidate(new RTCIceCandidate(q.candidate)); } catch { /* ignore */ } }
    };

    // Sender side: receiver accepted -> create the connection, data channel and offer
    const onAccepted = async ({ transferId, byUsername }) => {
      const t = activeTransferRef.current;
      if (!t || t.transferId !== transferId || t.direction !== 'sending') return;
      try {
        patchTransfer({ status: 'connecting' });
        const iceServers = await getIceServers();
        if (activeTransferRef.current?.transferId !== transferId) return;

        const pc = createPeerConnection({
          iceServers,
          onIceCandidate: (candidate) => socket.emit('webrtc:ice-candidate', { transferId, toUsername: byUsername, candidate }),
          onConnectionStateChange: (state) => attachConnectionWatch(pc)(state),
        });
        pcRef.current = pc;

        const channel = pc.createDataChannel('sharedrop-files', { ordered: true });
        setupChannel(channel);
        channelRef.current = channel;

        const abort = new AbortController();
        abortRef.current = abort;
        const files = pendingFilesRef.current || [];

        runSender({
          channel, files, transferId, signal: abort.signal,
          onStatus: (status) => {
            if (status === 'transferring') patchTransfer({ status: 'transferring', startedAt: Date.now(), bytesTransferred: 0 });
            else if (status === 'finalizing') patchTransfer({ status: 'finalizing' });
          },
          onProgress: ({ bytesSent, totalBytes, fileIndex, fileName }) => {
            patchTransfer({ bytesTransferred: bytesSent, totalBytes, currentFileIndex: fileIndex, currentFileName: fileName });
          },
        }).then(({ results }) => {
          const bad = results.filter((r) => r.verified === false);
          if (bad.length) {
            patchTransfer({ fileResults: results });
            failTransfer(`The receiver reported a corrupted file: ${bad.map((r) => r.name).join(', ')}`);
            return;
          }
          markCompleted({ fileResults: results });
        }).catch((e) => {
          if (e?.name === 'AbortError') markCancelled('Cancelled');
          else if (e?.peerCancelled) markCancelled(e.message || 'Cancelled by receiver');
          else failTransfer(e?.message || 'Transfer failed');
        });

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('webrtc:offer', { transferId, toUsername: byUsername, offer: pc.localDescription });
      } catch (e) {
        failTransfer(e.message || 'Could not start connection');
      }
    };

    // Receiver side: got the offer
    const onOffer = async ({ transferId, fromUsername, offer }) => {
      const t = activeTransferRef.current;
      if (!t || t.transferId !== transferId || t.direction !== 'receiving') return;
      try {
        patchTransfer({ status: 'connecting' });
        const iceServers = await getIceServers();
        if (activeTransferRef.current?.transferId !== transferId) return;

        const pc = createPeerConnection({
          iceServers,
          onIceCandidate: (candidate) => socket.emit('webrtc:ice-candidate', { transferId, toUsername: fromUsername, candidate }),
          onConnectionStateChange: (state) => attachConnectionWatch(pc)(state),
          onDataChannel: (channel) => {
            setupChannel(channel);
            channelRef.current = channel;
            const abort = new AbortController();
            abortRef.current = abort;
            patchTransfer({ status: 'transferring', startedAt: Date.now(), bytesTransferred: 0, fileResults: [] });

            receiveFiles({
              channel,
              expectedTransferId: transferId,
              signal: abort.signal,
              sinkProvider: sinkProviderRef.current,
              onMeta: ({ totalBytes, files }) => patchTransfer({ totalBytes, files }),
              onFileStart: ({ name, index, saveMode }) => patchTransfer({ currentFileName: name, currentFileIndex: index, saveMode }),
              onProgress: ({ bytesReceived, totalBytes, fileName, fileIndex }) => patchTransfer({ bytesTransferred: bytesReceived, totalBytes, currentFileName: fileName, currentFileIndex: fileIndex }),
              onFileComplete: (info) => patchTransfer((prev) => ({ fileResults: [...(prev.fileResults || []), info] })),
              onComplete: () => markCompleted(),
              onError: (err) => {
                if (err?.name === 'AbortError') markCancelled('Cancelled');
                else if (/cancelled by sender/i.test(err?.message || '')) markCancelled(err.message);
                else failTransfer(err?.message || 'Transfer failed');
              },
            });
          },
        });
        pcRef.current = pc;
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        await flushIce(pc, transferId);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc:answer', { transferId, toUsername: fromUsername, answer: pc.localDescription });
      } catch (e) {
        failTransfer(e.message || 'Could not connect');
      }
    };

    const onAnswer = async ({ transferId, answer }) => {
      const t = activeTransferRef.current;
      const pc = pcRef.current;
      if (!t || t.transferId !== transferId || !pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
        await flushIce(pc, transferId);
      } catch (e) { console.error('Failed to set remote answer', e); }
    };

    const onIce = async ({ transferId, candidate }) => {
      const t = activeTransferRef.current;
      if (!t || t.transferId !== transferId || !candidate) return;
      const pc = pcRef.current;
      // Candidates can race ahead of the offer/answer: hold them until the remote description is set.
      if (!pc || !pc.remoteDescription) { iceQueueRef.current.push({ transferId, candidate }); return; }
      try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); } catch { /* ignore */ }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('share:incoming', onIncoming);
    socket.on('share:request-sent', onRequestSent);
    socket.on('share:accepted', onAccepted);
    socket.on('share:rejected', onRejected);
    socket.on('share:cancelled', onCancelled);
    socket.on('share:error', onShareError);
    socket.on('webrtc:offer', onOffer);
    socket.on('webrtc:answer', onAnswer);
    socket.on('webrtc:ice-candidate', onIce);
    setSocketConnected(socket.connected);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('share:incoming', onIncoming);
      socket.off('share:request-sent', onRequestSent);
      socket.off('share:accepted', onAccepted);
      socket.off('share:rejected', onRejected);
      socket.off('share:cancelled', onCancelled);
      socket.off('share:error', onShareError);
      socket.off('webrtc:offer', onOffer);
      socket.off('webrtc:answer', onAnswer);
      socket.off('webrtc:ice-candidate', onIce);
    };
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const sendShareRequest = ({ toUsername, files, roomCode = null }) => {
    if (!user) return { ok: false, message: 'Not logged in' };
    if (!files || files.length === 0) return { ok: false, message: 'Select at least one file' };
    if (activeTransferRef.current) return { ok: false, message: 'Another transfer is already in progress' };

    const transferId = makeId();
    const safeFilesMeta = Array.from(files).map((f) => ({ name: f.name, size: f.size, type: f.type || 'application/octet-stream' }));
    const totalBytes = safeFilesMeta.reduce((a, f) => a + f.size, 0);

    pendingFilesRef.current = Array.from(files);
    const next = {
      transferId, direction: 'sending', peer: toUsername, files: safeFilesMeta, totalBytes,
      bytesTransferred: 0, status: 'requesting', startedAt: null, endedAt: null,
      currentFileName: null, currentFileIndex: 0, error: null, fileResults: [], saveMode: null,
    };
    activeTransferRef.current = next;
    setActiveTransfer(next);

    getSocket().emit('share:request', { toUsername, transferId, files: safeFilesMeta, roomCode });
    return { ok: true, transferId };
  };

  const acceptIncoming = async () => {
    const req = incomingRef.current;
    if (!req) return;

    // The save dialog needs a user gesture, so choose where to save BEFORE any other await.
    let provider;
    try {
      provider = await prepareReceiveSinks(req.files || []);
    } catch (e) {
      if (e?.name !== 'AbortError') showNotice('error', e?.message || 'Could not prepare saving the file');
      return; // user dismissed the dialog: keep the request open
    }

    if (incomingRef.current?.transferId !== req.transferId) return; // sender cancelled meanwhile

    const totalBytes = (req.files || []).reduce((a, f) => a + (Number(f.size) || 0), 0);
    if (!provider.canHandle(totalBytes)) {
      setIncomingRequest(null);
      getSocket().emit('share:reject', { transferId: req.transferId, toUsername: req.fromUsername, reason: 'Receiver\'s browser cannot safely store a file this large' });
      showNotice('error', `This browser would have to hold ${formatBytes(totalBytes)} in memory. Use Chrome or Edge on a computer to receive files this large.`);
      return;
    }

    sinkProviderRef.current = provider;
    setIncomingRequest(null);
    const next = {
      transferId: req.transferId, direction: 'receiving', peer: req.fromUsername,
      files: req.files || [], totalBytes, bytesTransferred: 0, status: 'connecting',
      startedAt: null, endedAt: null, currentFileName: null, currentFileIndex: 0, error: null, fileResults: [],
      saveMode: provider.mode, saveDescription: provider.description,
    };
    activeTransferRef.current = next;
    setActiveTransfer(next);
    getSocket().emit('share:accept', { transferId: req.transferId, toUsername: req.fromUsername });
  };

  const rejectIncoming = () => {
    const req = incomingRef.current;
    if (!req) return;
    setIncomingRequest(null);
    getSocket().emit('share:reject', { transferId: req.transferId, toUsername: req.fromUsername, reason: 'Declined' });
  };

  const cancelTransfer = () => {
    const t = activeTransferRef.current;
    if (!t || TERMINAL.includes(t.status)) return;
    getSocket().emit('share:cancel', { transferId: t.transferId, toUsername: t.peer });
    if (abortRef.current) {
      // runSender / receiveFiles tell the peer over the data channel and settle their own state.
      abortRef.current.abort();
      return;
    }
    markCancelled('Cancelled');
  };

  const dismissTransfer = () => {
    const t = activeTransferRef.current;
    if (t && TERMINAL.includes(t.status)) resetTransfer();
  };

  const createRoom = () => new Promise((resolve) => {
    const socket = getSocket();
    const handler = ({ roomCode }) => { socket.off('room:created', handler); resolve(roomCode); };
    socket.on('room:created', handler);
    socket.emit('room:create');
  });

  const joinRoom = (roomCode) => new Promise((resolve, reject) => {
    const socket = getSocket();
    const onJoined = (payload) => { cleanup(); resolve(payload); };
    const onError = ({ message }) => { cleanup(); reject(new Error(message || 'Could not join room')); };
    const cleanup = () => { socket.off('room:joined', onJoined); socket.off('room:error', onError); };
    socket.on('room:joined', onJoined);
    socket.on('room:error', onError);
    socket.emit('room:join', { roomCode });
  });

  const leaveRoom = (roomCode) => { getSocket().emit('room:leave', { roomCode }); };

  const value = useMemo(() => ({
    socketConnected, incomingRequest, activeTransfer, recentActivity, notice,
    sendShareRequest, acceptIncoming, rejectIncoming, cancelTransfer, dismissTransfer,
    createRoom, joinRoom, leaveRoom, showNotice,
  }), [socketConnected, incomingRequest, activeTransfer, recentActivity, notice]); // eslint-disable-line react-hooks/exhaustive-deps

  return <TransferContext.Provider value={value}>{children}</TransferContext.Provider>;
}

export function useTransfer() {
  const ctx = useContext(TransferContext);
  if (!ctx) throw new Error('useTransfer must be used within TransferProvider');
  return ctx;
}
