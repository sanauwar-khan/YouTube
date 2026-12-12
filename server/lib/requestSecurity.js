const isLoopbackDevelopmentOrigin = (origin) =>
  /^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin);

const parseConfiguredOrigins = (clientUrl) =>
  String(clientUrl || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .flatMap((value) => {
      if (value === "*") return [];
      try {
        const url = new URL(value);
        if (!["http:", "https:"].includes(url.protocol)) return [];
        if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return [];
        return [url.origin];
      } catch {
        return [];
      }
    });

export const createOriginPolicy = ({ nodeEnv = process.env.NODE_ENV, clientUrl = process.env.CLIENT_URL } = {}) => {
  const production = nodeEnv === "production";
  const configuredOrigins = new Set(parseConfiguredOrigins(clientUrl || (production ? "" : "http://localhost:3000")));
  const isAllowed = (origin) => {
    if (typeof origin !== "string" || !origin || origin === "null") return false;
    if (configuredOrigins.has(origin)) return true;
    return !production && isLoopbackDevelopmentOrigin(origin);
  };

  return {
    isAllowed,
    corsOptions: {
      credentials: true,
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (isAllowed(origin)) return callback(null, true);
        const error = new Error("Origin not allowed");
        error.status = 403;
        return callback(error);
      },
    },
  };
};

export const createCsrfProtection = (originPolicy) => (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) return next();

  const originHeader = req.get?.("origin") ?? req.headers?.origin;
  const refererHeader = req.get?.("referer") ?? req.headers?.referer;
  let requestOrigin = originHeader;
  if (!requestOrigin && refererHeader) {
    try {
      requestOrigin = new URL(refererHeader).origin;
    } catch {
      return res.status(403).json({ message: "Request origin could not be verified" });
    }
  }

  if (requestOrigin) {
    if (!originPolicy.isAllowed(requestOrigin)) {
      return res.status(403).json({ message: "Request origin is not allowed" });
    }
    return next();
  }

  // Browser session cookies are ambient credentials, so a mutation using one
  // must include an Origin or Referer that can be checked. Headerless
  // server-to-server calls (including provider callbacks) remain supported.
  const hasSessionCookie = (req.headers?.cookie || "")
    .split(";")
    .some((part) => part.trim().startsWith("yourtube_session="));
  if (hasSessionCookie) return res.status(403).json({ message: "Request origin is required" });
  return next();
};
