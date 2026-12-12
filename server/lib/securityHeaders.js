export const createSecurityHeaders = ({ production = process.env.NODE_ENV === "production" } = {}) =>
  (_req, res, next) => {
    res.setHeader("Content-Security-Policy", "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    // Video and caption resources are intentionally consumed cross-origin by the frontend.
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Origin-Agent-Cluster", "?1");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    res.setHeader("X-Download-Options", "noopen");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
    if (production) res.setHeader("Strict-Transport-Security", "max-age=31536000");
    return next();
  };

export const getTrustProxySetting = (value) => value === "true" ? 1 : false;
