import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import Session from "../Modals/Session.js";

const sessionSecret = () => {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must be configured with at least 32 characters");
  }
  return process.env.JWT_SECRET;
};

export const extractBearerToken = (authorization) => {
  const match = String(authorization || "").trim().match(/^Bearer\s+(\S+)$/i);
  return match?.[1] || null;
};

export const issueSession = async (user, firebaseUid, claims = {}) => {
  const jti = crypto.randomUUID();
  const ttl = process.env.SESSION_TTL || "7d";
  const token = jwt.sign(
    { sub: String(user._id), email: user.email, firebaseUid, admin: claims.admin === true },
    sessionSecret(),
    { expiresIn: ttl, jwtid: jti }
  );
  const decoded = jwt.decode(token);
  await Session.create({
    userId: user._id,
    jti,
    firebaseUid,
    expiresAt: new Date(decoded.exp * 1000),
  });
  return token;
};

export const setSessionCookie = (res, token) => {
  const production=process.env.NODE_ENV==="production";
  res.cookie("yourtube_session", token, {
    httpOnly: true,
    secure: production,
    sameSite: production ? "none" : "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
};

const requestToken = (req) => {
  const bearer = extractBearerToken(req.get("authorization"));
  const cookie = (req.headers.cookie || "").split(";").map((part) => part.trim()).find((part) => part.startsWith("yourtube_session="));
  if (bearer) return bearer;
  if (!cookie) return null;
  try { return decodeURIComponent(cookie.slice("yourtube_session=".length)); }
  catch { return ""; }
};

export const requireAuth = async (req, res, next) => {
  const token = requestToken(req);
  if (!token) return res.status(401).json({ message: "Authentication required" });
  let claims;
  try {
    claims = jwt.verify(token, sessionSecret());
  } catch {
    return res.status(401).json({ message: "Session expired or invalid" });
  }
  try {
    const session = await Session.findOne({ jti: claims.jti, userId: claims.sub, revokedAt: null }).lean();
    if (!session || session.expiresAt <= new Date()) {
      return res.status(401).json({ message: "Session revoked or expired" });
    }
    req.auth = claims;
    req.session = session;
    next();
  } catch {
    return res.status(503).json({ message: "Session validation is temporarily unavailable" });
  }
};

export const optionalAuth = async (req, res, next) => {
  if (!requestToken(req)) {
    if ((req.headers.cookie || "").split(";").some((part) => part.trim().startsWith("yourtube_session="))) {
      return res.status(401).json({ message: "Session expired or invalid" });
    }
    return next();
  }
  return requireAuth(req, res, next);
};

export const optionalLogoutAuth = (req, res, next) => {
  const token = requestToken(req);
  if (!token) {
    req.auth = null;
    return next();
  }

  try {
    req.auth = jwt.verify(token, sessionSecret());
  } catch {
    req.auth = null;
  }
  return next();
};

export const requireUser = (req, res, next) => {
  const requestedUserId =
    req.body?.userId ||
    req.body?.userid ||
    req.params.userId ||
    req.params.id;
  if (!requestedUserId || String(requestedUserId) !== String(req.auth?.sub)) {
    return res.status(403).json({ message: "Forbidden: user identity mismatch" });
  }
  next();
};

export const requireAdmin = (req, res, next) => {
  if (req.auth?.admin !== true) return res.status(403).json({ message: "Administrator access required" });
  next();
};
