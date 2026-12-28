/**
 * WebRTC file transfer protocol (v2). Designed for multi-GB files.
 *
 * Messages are JSON text frames on a single ordered, reliable RTCDataChannel; file bytes are binary frames.
 *
 *  sender   -> receiver  { type:'meta', transferId, files:[{name,size,type}] }
 *  receiver -> sender    { type:'ready', transferId }
 *  sender   -> receiver  { type:'file-start', transferId, fileIndex, name, size, fileType }
 *  sender   -> receiver  <binary chunks>
 *  sender   -> receiver  { type:'file-end', transferId, fileIndex, sha256 }
 *  receiver -> sender    { type:'ack', transferId, bytes }       cumulative bytes received AND written
 *  sender   -> receiver  { type:'transfer-complete', transferId }
 *  receiver -> sender    { type:'done', transferId, results:[{index,name,verified}] }  all files saved
 *  either side           { type:'cancel', transferId, reason }
 *
 * Flow control: the sender never has more than MAX_IN_FLIGHT un-acked bytes outstanding, so a slow
 * receiver disk (or an open save dialog) cannot make the receiver queue unbounded data in memory.
 * The sender only reports success after the receiver says every file has been written and closed.
 */
import { createStreamHasher } from './hasher.js';

export const CHUNK_SIZE = 64 * 1024;           // size of each binary data-channel message (portable across browsers)
const READ_BLOCK = 1024 * 1024;                // how much of the file is read from disk per await
const MAX_IN_FLIGHT = 32 * 1024 * 1024;        // max un-acked bytes
const ACK_EVERY = 4 * 1024 * 1024;             // receiver acks after this many bytes are written
const BUFFER_HIGH = 8 * 1024 * 1024;           // pause sending when the channel's send buffer exceeds this
const BUFFER_LOW = 1 * 1024 * 1024;
const WRITE_BATCH = 1024 * 1024;               // receiver batches small chunks into 1MB writes
const DONE_TIMEOUT_MS = 5 * 60 * 1000;
const PROGRESS_INTERVAL_MS = 120;

export function createPeerConnection({ iceServers, onIceCandidate, onConnectionStateChange, onDataChannel }) {
  const pc = new RTCPeerConnection({ iceServers: iceServers?.length ? iceServers : [{ urls: 'stun:stun.l.google.com:19302' }] });
  pc.onicecandidate = (e) => { if (e.candidate) onIceCandidate?.(e.candidate); };
  pc.onconnectionstatechange = () => onConnectionStateChange?.(pc.connectionState);
  pc.ondatachannel = (e) => onDataChannel?.(e.channel);
  return pc;
}

export function setupChannel(channel) {
  channel.binaryType = 'arraybuffer';
  channel.bufferedAmountLowThreshold = BUFFER_LOW;
}

export function waitForChannelOpen(channel, signal) {
  if (channel.readyState === 'open') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      channel.removeEventListener('open', onOpen);
      channel.removeEventListener('error', onError);
      channel.removeEventListener('close', onClose);
      signal?.removeEventListener('abort', onAbort);
    };
    const onOpen = () => { cleanup(); resolve(); };
    const onError = (e) => { cleanup(); reject(e?.error || new Error('Data channel error')); };
    const onClose = () => { cleanup(); reject(new Error('Data channel closed before opening')); };
    const onAbort = () => { cleanup(); reject(new DOMException('Transfer cancelled', 'AbortError')); };
    channel.addEventListener('open', onOpen);
    channel.addEventListener('error', onError);
    channel.addEventListener('close', onClose);
    signal?.addEventListener('abort', onAbort);
  });
}

export function sendJSON(channel, obj) {
  if (channel.readyState !== 'open') throw new Error('Connection is not open');
  channel.send(JSON.stringify(obj));
}

function throttled(fn, ms) {
  let last = 0;
  const wrapped = (arg, force = false) => {
    const now = Date.now();
    if (force || now - last >= ms) { last = now; fn(arg); }
  };
  return wrapped;
}

/* ------------------------------------------------------------------------------------------------ */
/* Sender                                                                                            */
/* ------------------------------------------------------------------------------------------------ */

/**
 * Sends files over an (opening or open) data channel.
 * Resolves with { results } once the receiver confirms everything was saved.
 * Rejects with AbortError (local cancel), or an Error (peer cancel / connection lost / timeout).
 */
export async function runSender({ channel, files, transferId, signal, onStatus, onProgress }) {
  setupChannel(channel);

  const st = { ready: false, acked: 0, done: null, error: null };
  const waiters = new Set();
  const wake = () => { for (const w of [...waiters]) w(); };

  const onMessage = (event) => {
    if (typeof event.data !== 'string') return;
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    if (msg.transferId !== transferId) return;
    if (msg.type === 'ready') st.ready = true;
    else if (msg.type === 'ack') st.acked = Math.max(st.acked, Number(msg.bytes) || 0);
    else if (msg.type === 'done') st.done = msg;
    else if (msg.type === 'cancel') st.error = st.error || Object.assign(new Error(msg.reason || 'Transfer cancelled by receiver'), { peerCancelled: true });
    wake();
  };
  const onClose = () => {
    if (!st.done && !st.error) st.error = new Error('Connection closed before the transfer completed');
    wake();
  };
  const onAbort = () => wake();

  channel.addEventListener('message', onMessage);
  channel.addEventListener('close', onClose);
  signal?.addEventListener('abort', onAbort);

  /** Resolve when cond() is true. Reject on peer cancel, connection loss, local abort or timeout. */
  const until = (cond, timeoutMs = 0) => new Promise((resolve, reject) => {
    let timer = null;
    const finish = (fn, arg) => { waiters.delete(check); if (timer) clearTimeout(timer); fn(arg); };
    const check = () => {
      if (signal?.aborted) return finish(reject, new DOMException('Transfer cancelled', 'AbortError')), true;
      if (st.error) return finish(reject, st.error), true;
      if (cond()) return finish(resolve), true;
      return false;
    };
    if (check()) return;
    waiters.add(check);
    if (timeoutMs) timer = setTimeout(() => { if (waiters.has(check)) finish(reject, new Error('Timed out waiting for the receiver')); }, timeoutMs);
  });

  const waitBufferedLow = () => new Promise((resolve, reject) => {
    if (channel.bufferedAmount <= BUFFER_LOW) return resolve();
    const done = (fn, arg) => { channel.removeEventListener('bufferedamountlow', onLow); waiters.delete(check); fn(arg); };
    const onLow = () => { if (channel.bufferedAmount <= BUFFER_LOW) done(resolve); };
    const check = () => {
      if (signal?.aborted) return done(reject, new DOMException('Transfer cancelled', 'AbortError')), true;
      if (st.error) return done(reject, st.error), true;
      return false;
    };
    channel.addEventListener('bufferedamountlow', onLow);
    waiters.add(check);
  });

  const totalBytes = files.reduce((a, f) => a + f.size, 0);
  let bytesSent = 0;
  const report = throttled(onProgress || (() => {}), PROGRESS_INTERVAL_MS);

  let hasher = null;
  try {
    await waitForChannelOpen(channel, signal);
    sendJSON(channel, {
      type: 'meta',
      transferId,
      files: files.map((f) => ({ name: f.name, size: f.size, type: f.type || 'application/octet-stream' })),
    });
    await until(() => st.ready);
    onStatus?.('transferring');

    for (let fileIndex = 0; fileIndex < files.length; fileIndex++) {
      const file = files[fileIndex];
      hasher = createStreamHasher();
      sendJSON(channel, { type: 'file-start', transferId, fileIndex, name: file.name, size: file.size, fileType: file.type || 'application/octet-stream' });

      for (let offset = 0; offset < file.size; ) {
        if (signal?.aborted) throw new DOMException('Transfer cancelled', 'AbortError');
        const end = Math.min(offset + READ_BLOCK, file.size);
        const block = new Uint8Array(await file.slice(offset, end).arrayBuffer());
        if (block.length !== end - offset) throw new Error(`Could not read "${file.name}" (the file may have changed or been moved)`);
        await hasher.update(block.slice()); // worker takes ownership of the copy; `block` is still needed for sending

        for (let pos = 0; pos < block.length; pos += CHUNK_SIZE) {
          if (bytesSent - st.acked >= MAX_IN_FLIGHT) await until(() => bytesSent - st.acked < MAX_IN_FLIGHT / 2);
          if (channel.bufferedAmount > BUFFER_HIGH) await waitBufferedLow();
          if (channel.readyState !== 'open') throw st.error || new Error('Connection lost during transfer');
          const piece = block.subarray(pos, Math.min(pos + CHUNK_SIZE, block.length));
          channel.send(piece);
          bytesSent += piece.length;
        }
        offset = end;
        report({ bytesSent: Math.max(0, bytesSent - channel.bufferedAmount), totalBytes, fileIndex, fileName: file.name });
      }
      const sha256 = await hasher.digestHex();
      hasher = null;
      sendJSON(channel, { type: 'file-end', transferId, fileIndex, sha256 });
    }

    sendJSON(channel, { type: 'transfer-complete', transferId });
    onStatus?.('finalizing');
    report({ bytesSent: totalBytes, totalBytes, fileIndex: files.length - 1, fileName: files[files.length - 1]?.name }, true);
    await until(() => st.done, DONE_TIMEOUT_MS);
    return { bytesSent, totalBytes, results: st.done.results || [] };
  } catch (err) {
    // Tell the receiver why we stopped so it never waits on a sender that is gone.
    if (!err?.peerCancelled && channel.readyState === 'open') {
      try { sendJSON(channel, { type: 'cancel', transferId, reason: err?.name === 'AbortError' ? 'Cancelled by sender' : (err?.message || 'Sender error') }); } catch { /* ignore */ }
    }
    throw err;
  } finally {
    hasher?.dispose();
    channel.removeEventListener('message', onMessage);
    channel.removeEventListener('close', onClose);
    signal?.removeEventListener('abort', onAbort);
    waiters.clear();
  }
}

/* ------------------------------------------------------------------------------------------------ */
/* Receiver                                                                                          */
/* ------------------------------------------------------------------------------------------------ */

/**
 * Receives files. `sinkProvider.open(index, {name,size,type})` must return a sink:
 *   { mode, write(Uint8Array), close(), abort() }
 * (see saveSinks.js for the browser implementations). write() must copy or fully consume its input.
 */
export function receiveFiles({ channel, expectedTransferId, signal, sinkProvider, onMeta, onFileStart, onProgress, onFileComplete, onComplete, onError }) {
  setupChannel(channel);

  let totalBytes = 0;
  let bytesReceived = 0;
  let sinceAck = 0;
  let current = null;       // { index, name, size, type, received, sink, hasher, batch, batchLen }
  const results = [];
  let done = false;
  let queue = Promise.resolve(); // serialises async message handling so chunks are written in order
  const report = throttled(onProgress || (() => {}), PROGRESS_INTERVAL_MS);

  const safeSend = (obj) => { try { sendJSON(channel, obj); } catch { /* channel gone */ } };

  const cleanup = () => {
    channel.removeEventListener('message', onMessage);
    channel.removeEventListener('close', onClose);
    channel.removeEventListener('error', onErr);
    signal?.removeEventListener('abort', onAbort);
  };

  const finish = async (err, { notifyPeer = true } = {}) => {
    if (done) return;
    done = true;
    cleanup();
    if (err) {
      try { current?.hasher?.dispose(); await current?.sink?.abort(); } catch { /* ignore */ }
      current = null;
      if (notifyPeer) safeSend({ type: 'cancel', transferId: expectedTransferId, reason: err.name === 'AbortError' ? 'Cancelled by receiver' : (err.message || 'Receiver error') });
      onError?.(err);
    }
  };

  const flushBatch = async () => {
    if (current && current.batchLen > 0) {
      const len = current.batchLen;
      current.batchLen = 0;
      await current.sink.write(current.batch.subarray(0, len));
      await current.hasher.update(current.batch.slice(0, len)); // private copy, owned by the hashing worker
    }
  };

  const onClose = () => { if (!done) queue = queue.then(() => finish(new Error('Connection closed before the transfer completed'), { notifyPeer: false })); };
  const onErr = (e) => { if (!done) queue = queue.then(() => finish(e?.error || new Error('Data channel error'), { notifyPeer: false })); };
  const onAbort = () => { queue = queue.then(() => finish(new DOMException('Transfer cancelled', 'AbortError'))); };

  const handleText = async (msg) => {
    if (msg.transferId !== expectedTransferId) return;

    if (msg.type === 'meta') {
      totalBytes = (msg.files || []).reduce((a, f) => a + (Number(f.size) || 0), 0);
      onMeta?.({ files: msg.files || [], totalBytes });
      sendJSON(channel, { type: 'ready', transferId: expectedTransferId });
      return;
    }

    if (msg.type === 'file-start') {
      if (current) throw new Error('Protocol error: file-start before previous file ended');
      const name = String(msg.name || `file-${msg.fileIndex}`);
      const meta = { name, size: Number(msg.size) || 0, type: msg.fileType || 'application/octet-stream' };
      const sink = await sinkProvider.open(Number(msg.fileIndex), meta);
      current = { index: Number(msg.fileIndex), ...meta, received: 0, sink, hasher: createStreamHasher(), batch: new Uint8Array(WRITE_BATCH), batchLen: 0 };
      onFileStart?.({ name, index: current.index, size: meta.size, type: meta.type, saveMode: sink.mode });
      return;
    }

    if (msg.type === 'file-end') {
      if (!current || Number(msg.fileIndex) !== current.index) return;
      await flushBatch();
      const expectedHash = typeof msg.sha256 === 'string' ? msg.sha256 : null;
      const actualHash = await current.hasher.digestHex();
      const sizeOk = current.received === current.size;
      const verified = expectedHash ? (sizeOk && expectedHash === actualHash) : (sizeOk ? null : false);
      const info = { index: current.index, name: current.name, size: current.size, type: current.type, verified, expectedHash, actualHash, savedToDisk: current.sink.mode !== 'memory' };
      await current.sink.close();
      results.push({ index: info.index, name: info.name, verified });
      current = null;
      onFileComplete?.(info);
      safeSend({ type: 'ack', transferId: expectedTransferId, bytes: bytesReceived });
      sinceAck = 0;
      report({ bytesReceived, totalBytes, fileIndex: info.index, fileName: info.name }, true);
      return;
    }

    if (msg.type === 'transfer-complete') {
      done = true;
      cleanup();
      safeSend({ type: 'done', transferId: expectedTransferId, results });
      onComplete?.({ results });
      return;
    }

    if (msg.type === 'cancel') {
      await finish(new Error(msg.reason || 'Transfer cancelled by sender'), { notifyPeer: false });
    }
  };

  const handleBinary = async (data) => {
    if (!current) return;
    const u8 = new Uint8Array(data);
    current.received += u8.length;
    bytesReceived += u8.length;
    sinceAck += u8.length;

    let off = 0;
    while (off < u8.length) {
      const n = Math.min(current.batch.length - current.batchLen, u8.length - off);
      current.batch.set(u8.subarray(off, off + n), current.batchLen);
      current.batchLen += n;
      off += n;
      if (current.batchLen === current.batch.length) await flushBatch();
    }
    if (sinceAck >= ACK_EVERY) {
      // Make sure what we acknowledge has really been handed to the sink.
      await flushBatch();
      safeSend({ type: 'ack', transferId: expectedTransferId, bytes: bytesReceived });
      sinceAck = 0;
    }
    report({ bytesReceived, totalBytes, fileIndex: current.index, fileName: current.name });
  };

  const handleMessage = async (event) => {
    if (done) return;
    if (typeof event.data === 'string') {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      await handleText(msg);
    } else {
      await handleBinary(event.data);
    }
  };

  const onMessage = (event) => {
    queue = queue.then(() => handleMessage(event)).catch((err) => finish(err));
  };

  channel.addEventListener('message', onMessage);
  channel.addEventListener('close', onClose);
  channel.addEventListener('error', onErr);
  signal?.addEventListener('abort', onAbort, { once: true });

  return { cancel: onAbort };
}
