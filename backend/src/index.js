import http from "http";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";
import { Server } from "socket.io";
import { config, isAllowedOrigin } from "./config.js";
import authRoutes from "./routes/authRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import iceRoutes from "./routes/iceRoutes.js";
import { notFound, errorHandler } from "./middleware/errorMiddleware.js";
import { setupSocket } from "./sockets/index.js";
import { startCleanupTimer } from "./services/transferStore.js";

const app = express();
const server = http.createServer(app);

if (config.trustProxy) app.set("trust proxy", config.trustProxy);
app.disable("x-powered-by");
app.use(helmet());

const corsOrigin = (origin, cb) => cb(null, isAllowedOrigin(origin));
app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, name: "ShareDrop API", db: mongoose.connection.readyState === 1 });
});

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/ice", iceRoutes);

app.use(notFound);
app.use(errorHandler);

const io = new Server(server, {
  cors: { origin: corsOrigin, credentials: true, methods: ["GET", "POST"] },
  // Only small signaling messages (SDP / ICE) pass through the server. File bytes never do.
  maxHttpBufferSize: 256 * 1024,
  pingInterval: 20_000,
  pingTimeout: 30_000,
});

setupSocket(io);
startCleanupTimer();

async function start() {
  try {
    await mongoose.connect(config.mongoUri);
    console.log("MongoDB connected");
    server.listen(config.port, () => {
      console.log(`ShareDrop API listening on port ${config.port}`);
      console.log(`Allowed client origins: ${config.clientOrigins.join(", ")}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err.message);
    process.exit(1);
  }
}

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  io.close(() => {
    server.close(async () => {
      await mongoose.disconnect().catch(() => {});
      process.exit(0);
    });
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

start();
