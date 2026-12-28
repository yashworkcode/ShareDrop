import User from "../models/User.js";
import { getOnlineUsernames } from "../sockets/presence.js";

export async function searchUsers(req, res) {
  try {
    const q = (req.query.q || "").toString().trim();
    if (!q) return res.json({ users: [] });
    if (q.length > 32) return res.status(400).json({ message: "Search query is too long" });

    const safe = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const users = await User.find({
      _id: { $ne: req.user._id },
      username: { $regex: safe, $options: "i" },
    })
      .select("username createdAt")
      .limit(20)
      .lean();

    const online = getOnlineUsernames();
    const result = users.map((u) => ({
      id: u._id.toString(),
      username: u.username,
      online: online.has(u.username),
    }));

    return res.json({ users: result });
  } catch (err) {
    console.error("Search error:", err);
    return res.status(500).json({ message: "Could not search users" });
  }
}
