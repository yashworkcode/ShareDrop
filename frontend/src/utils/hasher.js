import { createSha256 } from './sha256.js';

const MAX_PENDING = 16 * 1024 * 1024; // bytes queued to the worker before update() applies backpressure

function inlineHasher() {
  const h = createSha256();
  return {
    async update(u8) { h.update(u8); },
    async digestHex() { return h.digestHex(); },
    dispose() {},
  };
}

/**
 * Streaming SHA-256 hasher. Uses a Web Worker when available (browser), otherwise hashes inline.
 * update(u8) TAKES OWNERSHIP of u8's underlying buffer: pass a private copy (e.g. `chunk.slice()`).
 */
export function createStreamHasher() {
  if (typeof Worker === 'undefined') return inlineHasher();

  let worker;
  try {
    worker = new Worker(new URL('./hashWorker.js', import.meta.url), { type: 'module' });
  } catch {
    return inlineHasher();
  }

  let pending = 0;
  let drainWaiters = [];
  let failed = null;
  let digestResolve = null;
  let digestReject = null;

  const releaseWaiters = () => { const w = drainWaiters; drainWaiters = []; w.forEach((f) => f()); };

  worker.onmessage = (e) => {
    const m = e.data;
    if (m.t === 'ack') {
      pending -= m.n;
      if (pending <= MAX_PENDING / 2) releaseWaiters();
    } else if (m.t === 'digest') {
      digestResolve?.(m.hex);
    }
  };
  worker.onerror = () => {
    failed = new Error('Hashing worker failed');
    releaseWaiters();
    digestReject?.(failed);
  };

  return {
    async update(u8) {
      if (failed) throw failed;
      pending += u8.length;
      worker.postMessage({ t: 'u', buf: u8.buffer, off: u8.byteOffset, len: u8.length }, [u8.buffer]);
      if (pending > MAX_PENDING) await new Promise((r) => drainWaiters.push(r));
      if (failed) throw failed;
    },
    digestHex() {
      return new Promise((resolve, reject) => {
        if (failed) return reject(failed);
        digestResolve = resolve;
        digestReject = reject;
        worker.postMessage({ t: 'd' });
      }).finally(() => worker.terminate());
    },
    dispose() { worker.terminate(); releaseWaiters(); },
  };
}
