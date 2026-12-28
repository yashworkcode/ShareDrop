# ShareDrop Frontend

React + Vite + Tailwind single-page app. Talks to the ShareDrop backend for accounts and signaling;
files go **directly between browsers** over WebRTC.

## Quick start

```bash
cp .env.example .env        # set VITE_API_URL to your backend URL
npm install
npm run dev                 # http://localhost:5173
npm run build               # static files in dist/
```

Only one setting: `VITE_API_URL` (backend base URL, no trailing slash). TURN settings live on the backend.

## Deploying

It is a static site. Vercel (`vercel.json` included), Netlify / Cloudflare Pages (`public/_redirects`
included) or any static host. Set `VITE_API_URL` at build time, then add the site's URL to the backend's
`CLIENT_URL`.

## Large files (1 GB and up)

How a received file is saved depends on the browser. The save location is chosen when you press **Accept**:

| Receiver browser | How it saves | Practical limit |
|---|---|---|
| Chrome / Edge / Opera (desktop) | Streams straight to the file (or folder, for several files) you pick | Free disk space |
| Firefox, Chrome on Android | Streams to browser storage, then triggers a normal download | Free browser storage quota |
| Browsers without either (e.g. older Safari) | Held in memory | ~1.5 GB; larger transfers are declined up front with a clear message |

The sender never loads the file into memory (it is read in 1 MB slices) and flow control means a slow receiver
cannot cause unbounded buffering. Each file is SHA-256 verified end to end (hashing runs in a Web Worker),
and the sender only reports success after the receiver confirms the file was fully written.

Both people must keep the tab open (and, on phones, the screen on — the app requests a wake lock) until it finishes.
There is no resume: if the connection drops, the transfer must be restarted.

## Project layout

```
src/
  context/   Auth, Theme, Transfer (state machine for requests, WebRTC, progress)
  utils/     webrtc.js (protocol), saveSinks.js (where files are saved), hasher.js + hashWorker.js, sha256.js
  services/  api, socket, ice, token
  pages/ components/
```
