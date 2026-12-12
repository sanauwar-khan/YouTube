import crypto from "node:crypto";
import CommentAbuseWindow from "../Modals/CommentAbuseWindow.js";
import { getClientIp } from "./requestMetadata.js";

const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");

async function verifyTurnstile(token, ip) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return { configured: false, valid: false };
  if (typeof token !== "string" || !token.trim()) return { configured: true, valid: false };
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return { configured: true, unavailable: true, valid: false };
    const result = await response.json();
    return { configured: true, valid: result.success === true };
  } catch {
    return { configured: true, unavailable: true, valid: false };
  }
}

export const createPersistentCommentLimit = ({ action, limit, windowMs, captchaAfter = Infinity, now = Date.now, model = CommentAbuseWindow }) => async (req, res, next) => {
  const timestamp = now();
  const bucket = Math.floor(timestamp / windowMs);
  const user = String(req.auth?.sub || "guest");
  const ip = getClientIp(req) || "unknown";
  const id = hash(`${action}\0${user}\0${ip}\0${bucket}`);
  const expiresAt = new Date((bucket + 2) * windowMs);
  let record;
  try {
    await model.init();
    try {
      record = await model.findOneAndUpdate(
        { _id: id },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ).lean();
    } catch (error) {
      if (error.code !== 11000) throw error;
      record = await model.findOneAndUpdate({ _id: id }, { $inc: { count: 1 } }, { new: true }).lean();
    }
  } catch {
    return res.status(503).json({ message: "Comment protection is temporarily unavailable. Please try again shortly." });
  }

  const retryAfter = Math.max(1, Math.ceil(((bucket + 1) * windowMs - timestamp) / 1000));
  res.setHeader("Retry-After", String(retryAfter));
  if (record.count > limit) {
    return res.status(429).json({ message: "Too many requests. Please try again later.", retryAfter });
  }
  if (record.count >= captchaAfter) {
    const verification = await verifyTurnstile(req.body?.captchaToken, ip);
    if (!verification.configured) {
      return res.status(503).json({ message: "Extra verification is required, but CAPTCHA is not configured. Please try again later." });
    }
    if (verification.unavailable) {
      return res.status(503).json({ message: "CAPTCHA verification is temporarily unavailable. Please try again later." });
    }
    if (!verification.valid) {
      return res.status(428).json({ captchaRequired: true, captchaProvider: "turnstile", siteKey: process.env.TURNSTILE_SITE_KEY || null, message: "Complete the verification to continue." });
    }
  }
  return next();
};

const minute = 60_000;
const hour = 60 * minute;
export const commentPostLimit = createPersistentCommentLimit({ action: "post", limit: 8, windowMs: 15 * minute, captchaAfter: 4 });
export const commentReplyLimit = createPersistentCommentLimit({ action: "reply", limit: 8, windowMs: 15 * minute, captchaAfter: 4 });
export const commentEditLimit = createPersistentCommentLimit({ action: "edit", limit: 20, windowMs: 15 * minute });
export const commentDeleteLimit = createPersistentCommentLimit({ action: "delete", limit: 10, windowMs: 15 * minute });
export const commentReportLimit = createPersistentCommentLimit({ action: "report", limit: 5, windowMs: hour, captchaAfter: 3 });
export const commentReactionLimit = createPersistentCommentLimit({ action: "reaction", limit: 60, windowMs: 15 * minute });
export const commentModerationLimit = createPersistentCommentLimit({ action: "moderation", limit: 60, windowMs: 15 * minute });
export const commentTranslationLimit = createPersistentCommentLimit({ action: "translation", limit: 30, windowMs: hour });
export const commentMentionLimit = createPersistentCommentLimit({ action: "mention-search", limit: 120, windowMs: hour });
export const commentSubmissionLimit = (req, res, next) => (req.body?.parentId ? commentReplyLimit : commentPostLimit)(req, res, next);
