const MAX_TRACKED_KEYS = 50_000;

export const createRateLimiter = ({
  limit,
  windowMs,
  keyGenerator = (req) => String(req.ip || req.socket?.remoteAddress || "unknown").slice(0, 128),
  skip = () => false,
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
        res.setHeader("Retry-After", String(Math.ceil(windowMs / 1000)));
        return res.status(429).json({ message: "Too many requests. Please try again later." });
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
      return res.status(429).json({ message: "Too many requests. Please try again later." });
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
  skip: (req) => req.method === "OPTIONS" || req.path?.startsWith("/video/media/"),
});
export const loginRateLimit = ipRateLimit(10, WINDOW_15_MINUTES);
export const otpRateLimit = ipRateLimit(5, WINDOW_15_MINUTES);
export const commentRateLimit = ipRateLimit(30, WINDOW_15_MINUTES);
export const uploadRateLimit = ipRateLimit(5, WINDOW_1_HOUR);
export const captionUploadRateLimit = ipRateLimit(20, WINDOW_1_HOUR);
export const viewRateLimit = ipRateLimit(60, WINDOW_15_MINUTES);
export const paymentRateLimit = ipRateLimit(20, WINDOW_15_MINUTES);
export const downloadRateLimit = ipRateLimit(30, WINDOW_15_MINUTES);
export const meetingRateLimit = ipRateLimit(60, WINDOW_15_MINUTES);
