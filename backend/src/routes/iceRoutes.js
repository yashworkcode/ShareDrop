import { Router } from "express";
import crypto from "crypto";
import { requireAuth } from "../middleware/auth.js";
import { config } from "../config.js";

const router = Router();

/**
 * Returns ICE servers for WebRTC. When TURN_URLS + TURN_SECRET are configured, issues short-lived
 * credentials using coturn's REST API scheme (use-auth-secret), so no long-lived TURN password is
 * ever shipped in the frontend bundle.
 */
router.get("/", requireAuth, (req, res) => {
  const iceServers = [];
  if (config.stunUrls.length) iceServers.push({ urls: config.stunUrls });

  if (config.turn.urls.length && config.turn.secret) {
    const expiresAt = Math.floor(Date.now() / 1000) + config.turn.ttlSeconds;
    const username = `${expiresAt}:${req.user._id.toString()}`;
    const credential = crypto.createHmac("sha1", config.turn.secret).update(username).digest("base64");
    iceServers.push({ urls: config.turn.urls, username, credential });
  }

  res.set("Cache-Control", "no-store");
  res.json({ iceServers, ttlSeconds: config.turn.ttlSeconds });
});

export default router;
