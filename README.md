# ShareDrop v2

Two independent projects:

- `sharedrop-backend/`  — API + signaling server (Node/Express/Socket.IO/MongoDB). See its README.
- `sharedrop-frontend/` — React web app (Vite). See its README.

Run both locally: start MongoDB, then in two terminals `npm install && npm run dev` in each folder
(copy each `.env.example` to `.env` first; set `JWT_SECRET` in the backend).
