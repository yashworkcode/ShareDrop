// Runs SHA-256 off the main thread so hashing never stalls the UI or the data channel.
import { createSha256 } from './sha256.js';

const hash = createSha256();

self.onmessage = (e) => {
  const m = e.data;
  if (m.t === 'u') {
    hash.update(new Uint8Array(m.buf, m.off, m.len));
    self.postMessage({ t: 'ack', n: m.len });
  } else if (m.t === 'd') {
    self.postMessage({ t: 'digest', hex: hash.digestHex() });
  }
};
