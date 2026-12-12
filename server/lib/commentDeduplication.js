import crypto from "node:crypto";
import CommentSubmission from "../Modals/CommentSubmission.js";

export function fingerprintComment(userId, videoId, text) {
  return crypto.createHash("sha256")
    .update(JSON.stringify([String(userId), String(videoId), text]))
    .digest("hex");
}

export async function claimCommentSubmission(userId, videoId, text, now = Date.now(), model = CommentSubmission) {
  const fingerprint = fingerprintComment(userId, videoId, text);
  const expiresAt = new Date(now + 60_000);
  await model.init();
  const refreshed = await model.findOneAndUpdate(
    { fingerprint, expiresAt: { $lte: new Date(now) } },
    { $set: { expiresAt } },
    { new: true }
  );
  if (refreshed) return { fingerprint };
  try {
    await model.create({ fingerprint, expiresAt });
    return { fingerprint };
  } catch (error) {
    if (error.code === 11000) return null;
    throw error;
  }
}

export async function releaseCommentSubmission(claim, model = CommentSubmission) {
  if (claim?.fingerprint) await model.deleteOne({ fingerprint: claim.fingerprint });
}
