import { createHash } from "node:crypto";
import mongoose from "mongoose";

const MAX_TRACKED_VIEW_KEYS = 100_000;

export const validateVideoId = (req, res, next) => {
  if (!mongoose.isObjectIdOrHexString(req.params.videoId)) {
    return res.status(400).json({ message: "Invalid video ID" });
  }
  return next();
};

export const createViewTracker = ({ cooldownMs = 30 * 60 * 1000, now = Date.now } = {}) => {
  const views = new Map();
  let operations = 0;
  const middleware = (req, _res, next) => {
    const currentTime = now();
    if (++operations % 128 === 0) {
      for (const [key, expiresAt] of views) if (expiresAt <= currentTime) views.delete(key);
    }
    const identity = req.auth?.sub
      ? `user:${req.auth.sub}`
      : `guest:${req.ip || req.socket?.remoteAddress || "unknown"}:${String(req.get?.("user-agent") || req.headers?.["user-agent"] || "").slice(0, 256)}`;
    const key = createHash("sha256").update(`${identity}\0${req.params.videoId}`).digest("hex");
    if ((views.get(key) || 0) > currentTime) {
      req.viewAlreadyCounted = true;
    } else {
      if (views.size >= MAX_TRACKED_VIEW_KEYS) {
        for (const [storedKey, expiresAt] of views) if (expiresAt <= currentTime) views.delete(storedKey);
      }
      if (views.size >= MAX_TRACKED_VIEW_KEYS) {
        req.viewAlreadyCounted = true;
        return next();
      }
      views.set(key, currentTime + cooldownMs);
      req.viewAlreadyCounted = false;
      req.releaseViewClaim = () => views.delete(key);
    }
    return next();
  };
  return middleware;
};

export const trackVideoView = createViewTracker();
