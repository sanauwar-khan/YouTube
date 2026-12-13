const MAX_TRACKED_KEYS = 50_000;

export const createRateLimiter = ({
  limit,
  windowMs,
  keyGenerator = (req) => String(req.ip || req.socket?.remoteAddress || "unknown").slice(0, 128),
  skip = () => false,
  message = "Too many requests. Please try again later.",
  now = Date.now,
} = {}) => {
  if (!Number.isInteger(limit) || limit < 1 || !Number.isFinite(windowMs) || windowMs < 1) {
    throw new TypeError("A positive request limit and window are required");
  }

  const buckets = new Map();
  let operations = 0;
  return (req, res, next) => {
    if (skip(req)) return next();
    const currentTime = now();
    if (++operations % 256 === 0) {
      for (const [key, bucket] of buckets) if (bucket.resetAt <= currentTime) buckets.delete(key);
    }

    const key = String(keyGenerator(req) || "unknown");
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= currentTime) {
      if (buckets.size >= MAX_TRACKED_KEYS) {
        const retryAfter = Math.ceil(windowMs / 1000);
        res.setHeader("Retry-After", String(retryAfter));
        return res.status(429).json({ message, retryAfter });
      }
      bucket = { count: 0, resetAt: currentTime + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    const remaining = Math.max(0, limit - bucket.count);
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - currentTime) / 1000));
    res.setHeader("RateLimit-Policy", `${limit};w=${Math.ceil(windowMs / 1000)}`);
    res.setHeader("RateLimit-Limit", String(limit));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(resetSeconds));
    if (bucket.count > limit) {
      res.setHeader("Retry-After", String(resetSeconds));
      return res.status(429).json({ message, retryAfter: resetSeconds });
    }
    return next();
  };
};

const WINDOW_15_MINUTES = 15 * 60 * 1000;
const WINDOW_1_HOUR = 60 * 60 * 1000;
const ipRateLimit = (limit, windowMs) => createRateLimiter({ limit, windowMs });

export const generalApiRateLimit = createRateLimiter({
  limit: 300,
  windowMs: WINDOW_15_MINUTES,
  skip: (req) => req.method === "OPTIONS" || req.path?.startsWith("/video/media/") || req.path === "/api/meetings" || req.path?.startsWith("/api/meetings/") || req.path === "/user/login" || req.path === "/user/verify-otp",
});
const authIpLimit = (message) => createRateLimiter({
  limit: 300,
  windowMs: WINDOW_15_MINUTES,
  message,
});
export const loginIpRateLimit = authIpLimit("Too many sign-in requests from this network. Please retry after the indicated wait.");
export const loginRateLimit = createRateLimiter({
  limit: 10,
  windowMs: WINDOW_15_MINUTES,
  keyGenerator: (req) => `firebase-user:${String(req.firebaseUser?.uid || "unverified")}`,
  message: "Too many sign-in attempts for this account. Please retry after the indicated wait.",
});
export const otpIpRateLimit = authIpLimit("Too many verification requests from this network. Please retry after the indicated wait.");
export const otpRateLimit = createRateLimiter({
  limit: 5,
  windowMs: WINDOW_15_MINUTES,
  keyGenerator: (req) => /^[a-f\d]{24}$/i.test(String(req.body?.auditId || ""))
    ? `otp-challenge:${String(req.body.auditId).toLowerCase()}`
    : `otp-invalid:${String(req.ip || req.socket?.remoteAddress || "unknown")}`,
  message: "Too many verification attempts for this code. Please sign in again for a new code.",
});
export const commentRateLimit = ipRateLimit(30, WINDOW_15_MINUTES);
export const uploadRateLimit = ipRateLimit(5, WINDOW_1_HOUR);
export const captionUploadRateLimit = ipRateLimit(20, WINDOW_1_HOUR);
export const viewRateLimit = ipRateLimit(60, WINDOW_15_MINUTES);
export const paymentRateLimit = ipRateLimit(20, WINDOW_15_MINUTES);
export const downloadRateLimit = ipRateLimit(30, WINDOW_15_MINUTES);
const meetingKey = (req) => req.auth?.sub ? `user:${String(req.auth.sub)}` : String(req.ip || req.socket?.remoteAddress || "unknown");
export const meetingRateLimit = createRateLimiter({
  limit: 60,
  windowMs: WINDOW_15_MINUTES,
  keyGenerator: meetingKey,
  message: "Meeting request limit reached.",
});
export const meetingReadRateLimit = createRateLimiter({
  limit: 360,
  windowMs: WINDOW_15_MINUTES,
  keyGenerator: meetingKey,
  message: "Meeting status request limit reached.",
});
