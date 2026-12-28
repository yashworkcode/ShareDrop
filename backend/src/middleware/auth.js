import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { config } from "../config.js";

const COOKIE_NAME = "sharedrop_token";

export function signToken(userId) {
  return jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: "7d" });
}

export function verifyToken(token) {
  return jwt.verify(token, config.jwtSecret);
}

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: config.cookieSameSite,
  // SameSite=None is only accepted by browsers together with Secure.
  secure: config.isProd || config.cookieSameSite === "none",
  path: "/",
});

export function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: 7 * 24 * 60 * 60 * 1000 });
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

function readToken(req) {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7);
  return req.cookies?.[COOKIE_NAME] || null;
}

export async function requireAuth(req, res, next) {
  try {
    const token = readToken(req);
    if (!token) return res.status(401).json({ message: "Authentication required" });
    const payload = verifyToken(token);
    const user = await User.findById(payload.sub);
    if (!user) return res.status(401).json({ message: "Invalid session" });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ message: "Invalid or expired session" });
  }
}

export function getTokenFromSocket(socket) {
  // Bearer token (works across sites, e.g. frontend and backend on different domains) first.
  const authToken = socket.handshake.auth?.token;
  if (authToken) return authToken;
  const cookieHeader = socket.handshake.headers?.cookie || "";
  const match = cookieHeader.match(/(?:^|;\s*)sharedrop_token=([^;]+)/);
  if (match) return decodeURIComponent(match[1]);
  return null;
}
