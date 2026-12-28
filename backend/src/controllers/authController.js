import bcrypt from "bcryptjs";
import User from "../models/User.js";
import { signToken, setAuthCookie, clearAuthCookie } from "../middleware/auth.js";

function isValidGmail(email) {
  return /^[^\s@]+@gmail\.com$/i.test(email);
}

function isValidUsername(username) {
  return /^[a-zA-Z0-9_]{3,24}$/.test(username);
}

function normalizeUsername(username) {
  return String(username || "").trim();
}

function normalizeEmail(email) {
  return String(email || "").toLowerCase().trim();
}

export async function register(req, res) {
  try {
    const { username, email, password, confirmPassword } = req.body || {};
    if (!username || !email || !password || !confirmPassword) {
      return res.status(400).json({ message: "All fields are required" });
    }
    if (!isValidUsername(username)) {
      return res.status(400).json({ message: "Username must be 3-24 characters and use letters, numbers, or underscores" });
    }
    if (!isValidGmail(email)) {
      return res.status(400).json({ message: "Please use a valid Gmail address (example@gmail.com)" });
    }
    if (password.length < 8) {
      return res.status(400).json({ message: "Password must be at least 8 characters" });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ message: "Passwords do not match" });
    }

    const normalizedEmail = normalizeEmail(email);
    const normalizedUsername = normalizeUsername(username);

    const existing = await User.findOne({
      $or: [{ email: normalizedEmail }, { username: normalizedUsername }],
    });
    if (existing) {
      if (existing.email === normalizedEmail) return res.status(409).json({ message: "Email is already registered" });
      return res.status(409).json({ message: "Username is already taken" });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ username: normalizedUsername, email: normalizedEmail, passwordHash });

    const token = signToken(user._id.toString());
    setAuthCookie(res, token);
    return res.status(201).json({ user: user.toSafeJSON(), token });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: "Username or email already exists" });
    }
    console.error("Register error:", err);
    return res.status(500).json({ message: "Could not create account" });
  }
}

export async function login(req, res) {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ message: "Email and password are required" });
    if (!isValidGmail(email)) return res.status(400).json({ message: "Please use a valid Gmail address" });

    const user = await User.findOne({ email: normalizeEmail(email) });
    if (!user) return res.status(401).json({ message: "Invalid email or password" });

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(401).json({ message: "Invalid email or password" });

    const token = signToken(user._id.toString());
    setAuthCookie(res, token);
    return res.json({ user: user.toSafeJSON(), token });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ message: "Could not log in" });
  }
}

export async function me(req, res) {
  return res.json({ user: req.user.toSafeJSON() });
}

export async function logout(_req, res) {
  clearAuthCookie(res);
  return res.json({ ok: true });
}

export async function updateProfile(req, res) {
  try {
    const { username } = req.body || {};
    if (typeof username !== "string" || !isValidUsername(username)) {
      return res.status(400).json({ message: "Username must be 3-24 characters and use letters, numbers, or underscores" });
    }
    const normalizedUsername = normalizeUsername(username);
    if (normalizedUsername === req.user.username) {
      return res.json({ user: req.user.toSafeJSON() });
    }

    const existing = await User.findOne({ username: normalizedUsername, _id: { $ne: req.user._id } }).lean();
    if (existing) return res.status(409).json({ message: "Username is already taken" });

    req.user.username = normalizedUsername;
    await req.user.save();
    return res.json({ user: req.user.toSafeJSON(), note: "Username updated. Other users will see the new username in search." });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: "Username is already taken" });
    }
    console.error("Update profile error:", err);
    return res.status(500).json({ message: "Could not update profile" });
  }
}
