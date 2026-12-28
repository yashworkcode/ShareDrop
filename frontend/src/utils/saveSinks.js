/**
 * Where received files go. Chosen when the receiver clicks "Accept" (a user gesture, which browsers
 * require before they will show a save dialog).
 *
 *   disk    File System Access API (Chrome / Edge / Opera, desktop): bytes stream straight to a file
 *           or folder the user picks. No size limit other than free disk space.
 *   opfs    Browser-private disk storage (Firefox, Chrome on Android, ...): bytes stream to disk, then
 *           the finished file is handed to the normal "download" flow. Needs free browser quota.
 *   memory  Last resort (e.g. Safari): the whole file is held in RAM. Only safe for smaller transfers.
 */

export const MEMORY_LIMIT_BYTES = 1.5 * 1024 * 1024 * 1024;
const OPFS_DIR = 'sharedrop-tmp';

export function sanitizeFileName(name, fallback = 'file') {
  let n = String(name || '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .replace(/^[.\s]+/, '')
    .replace(/[.\s]+$/, '')
    .trim();
  if (n.length > 200) {
    const dot = n.lastIndexOf('.');
    const ext = dot > 0 && n.length - dot <= 12 ? n.slice(dot) : '';
    n = n.slice(0, 200 - ext.length) + ext;
  }
  return n || fallback;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'download';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Large blobs may still be streaming to disk; keep the URL alive for a good while.
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
}

const hasSavePicker = () => typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
const hasDirPicker = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

async function opfsUsable(totalBytes) {
  try {
    if (!navigator.storage?.getDirectory) return false;
    if (typeof FileSystemFileHandle === 'undefined' || !FileSystemFileHandle.prototype.createWritable) return false;
    const est = await navigator.storage.estimate?.();
    if (est?.quota != null && est?.usage != null && est.quota - est.usage < totalBytes * 1.05 + 64 * 1024 * 1024) return false;
    await navigator.storage.getDirectory();
    return true;
  } catch {
    return false;
  }
}

async function uniqueNameInDir(dir, wanted) {
  const clean = sanitizeFileName(wanted);
  const dot = clean.lastIndexOf('.');
  const base = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';
  for (let i = 0; i < 1000; i++) {
    const candidate = i === 0 ? clean : `${base} (${i})${ext}`;
    try {
      await dir.getFileHandle(candidate); // exists -> try next
    } catch (e) {
      if (e?.name === 'NotFoundError') return candidate;
      throw e;
    }
  }
  return `${base}-${Date.now()}${ext}`;
}

function writableSink(mode, writable) {
  return {
    mode,
    async write(chunk) { await writable.write(chunk); },
    async close() { await writable.close(); },
    async abort() { try { await writable.abort(); } catch { /* ignore */ } },
  };
}

/**
 * MUST be called directly from a click handler, before any other `await`.
 * Throws an AbortError if the user dismisses the save dialog.
 * Returns { mode, open(index, meta), canHandle(totalBytes), description }.
 */
export async function prepareReceiveSinks(files) {
  const total = files.reduce((a, f) => a + (Number(f.size) || 0), 0);

  if (files.length === 1 && hasSavePicker()) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: sanitizeFileName(files[0].name, 'download') });
      return {
        mode: 'disk',
        canHandle: () => true,
        description: 'Saving directly to the file you chose',
        async open() { return writableSink('disk', await handle.createWritable()); },
      };
    } catch (e) {
      if (e?.name === 'AbortError') throw e;
      // SecurityError / NotAllowedError etc.: fall through to the other strategies.
    }
  } else if (files.length > 1 && hasDirPicker()) {
    try {
      const dir = await window.showDirectoryPicker({ mode: 'readwrite' });
      return {
        mode: 'disk',
        canHandle: () => true,
        description: `Saving directly into the folder "${dir.name}"`,
        async open(_index, meta) {
          const name = await uniqueNameInDir(dir, meta.name);
          const handle = await dir.getFileHandle(name, { create: true });
          return writableSink('disk', await handle.createWritable());
        },
      };
    } catch (e) {
      if (e?.name === 'AbortError') throw e;
    }
  }

  if (await opfsUsable(total)) {
    return {
      mode: 'opfs',
      canHandle: () => true,
      description: 'Streaming to browser storage, then downloading when finished',
      async open(index, meta) {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(OPFS_DIR, { create: true });
        const tmpName = `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`;
        const handle = await dir.getFileHandle(tmpName, { create: true });
        const writable = await handle.createWritable();
        return {
          mode: 'opfs',
          async write(chunk) { await writable.write(chunk); },
          async abort() {
            try { await writable.abort(); } catch { /* ignore */ }
            try { await dir.removeEntry(tmpName); } catch { /* ignore */ }
          },
          async close() {
            await writable.close();
            const file = await handle.getFile(); // disk-backed File, not a RAM copy
            downloadBlob(file, sanitizeFileName(meta.name, `file-${index}`));
            setTimeout(() => { dir.removeEntry(tmpName).catch(() => {}); }, 15 * 60 * 1000);
          },
        };
      },
    };
  }

  return {
    mode: 'memory',
    canHandle: (bytes) => bytes <= MEMORY_LIMIT_BYTES,
    description: 'This browser can only buffer the file in memory',
    async open(index, meta) {
      const chunks = [];
      return {
        mode: 'memory',
        async write(chunk) { chunks.push(chunk.slice()); }, // copy: the caller reuses its buffer
        async abort() { chunks.length = 0; },
        async close() {
          const blob = new Blob(chunks, { type: meta.type || 'application/octet-stream' });
          chunks.length = 0;
          downloadBlob(blob, sanitizeFileName(meta.name, `file-${index}`));
        },
      };
    },
  };
}

/** Remove leftovers from interrupted receives (call once at app start). */
export async function purgeStaleTempFiles() {
  try {
    if (!navigator.storage?.getDirectory) return;
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(OPFS_DIR);
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    for await (const [name, handle] of dir.entries()) {
      try {
        const f = await handle.getFile();
        if (f.lastModified < cutoff) await dir.removeEntry(name);
      } catch { /* ignore */ }
    }
  } catch { /* directory doesn't exist: nothing to purge */ }
}
