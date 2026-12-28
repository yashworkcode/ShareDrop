/** Central, validated configuration. Loaded once at startup. */
import "dotenv/config";

const isProd = process.env.NODE_ENV === "production";

const PLACEHOLDER_SECRETS = new Set([
  "change_this_to_a_long_random_secret",
  "sharedrop-dev-secret-change-me",
  "",
]);

function parseList(value, fallback) {
  const list = String(value || fallback || "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return list;
}

const jwtSecret = process.env.JWT_SECRET || "";
if (isProd && (PLACEHOLDER_SECRETS.has(jwtSecret) || jwtSecret.length < 32)) {
  throw new Error("JWT_SECRET must be set to a random value of at least 32 characters in production");
}

export const config = {
  isProd,
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/sharedrop",
  // Comma-separated list of allowed frontend origins, e.g. "https://app.example.com,http://localhost:5173"
  clientOrigins: parseList(process.env.CLIENT_URL, "http://localhost:5173"),
  jwtSecret: jwtSecret || "sharedrop-dev-secret-change-me",
  // Set to 1 when running behind a reverse proxy / PaaS (Render, Railway, Fly, nginx...).
  trustProxy: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY : false,
  // Frontend and backend on different sites need SameSite=None; Secure. Same-site can use "lax".
  cookieSameSite: (process.env.COOKIE_SAMESITE || (isProd ? "none" : "lax")).toLowerCase(),
  turn: {
    urls: parseList(process.env.TURN_URLS, ""),
    // Shared secret configured as `static-auth-secret` in coturn (use-auth-secret mode).
    secret: process.env.TURN_SECRET || "",
    ttlSeconds: Number(process.env.TURN_TTL_SECONDS) || 3600,
  },
  stunUrls: parseList(process.env.STUN_URLS, "stun:stun.l.google.com:19302,stun:global.stun.twilio.com:3478"),
};

export function isAllowedOrigin(origin) {
  if (!origin) return true; // non-browser clients / same-origin
  return config.clientOrigins.includes(origin.replace(/\/+$/, ""));
}
