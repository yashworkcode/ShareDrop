import { Router } from "express";
import rateLimit from "express-rate-limit";
import { requireAuth } from "../middleware/auth.js";
import { searchUsers } from "../controllers/userController.js";

const router = Router();

const searchLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many searches. Please slow down." },
});

router.get("/search", requireAuth, searchLimiter, searchUsers);

export default router;
