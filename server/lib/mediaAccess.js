import jwt from "jsonwebtoken";

const secret = () => {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must be configured with at least 32 characters");
  }
  return process.env.JWT_SECRET;
};

export const createMediaToken = ({ videoId, userId, scope, downloadId, captionId, deviceId }) => {
  if (!videoId || !["watch", "download", "caption"].includes(scope)) {
    throw new Error("A video ID and valid media scope are required");
  }
  if (scope === "download" && (!userId || !downloadId || !deviceId)) {
    throw new Error("Download capabilities require a user and download record");
  }
  if (scope === "caption" && !captionId) {
    throw new Error("Subtitle capabilities require a caption track");
  }
  return jwt.sign(
    { videoId: String(videoId), userId: userId ? String(userId) : null, scope, downloadId: downloadId ? String(downloadId) : null, captionId: captionId ? String(captionId) : null, deviceId: deviceId ? String(deviceId) : null },
    secret(),
    { expiresIn: scope === "download" ? "30m" : "15m", audience: "yourtube-media" }
  );
};

export const verifyMediaToken = (token, videoId) => {
  const claims = jwt.verify(token, secret(), { audience: "yourtube-media" });
  if (String(claims.videoId) !== String(videoId) || !["watch", "download", "caption"].includes(claims.scope)) {
    throw new Error("Invalid media capability");
  }
  return claims;
};
