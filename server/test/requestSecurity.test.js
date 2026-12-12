import test from "node:test";
import assert from "node:assert/strict";
import cors from "cors";
import { createCsrfProtection, createOriginPolicy } from "../lib/requestSecurity.js";
import { setSessionCookie } from "../middleware/auth.js";

const productionPolicy = (clientUrl = "https://app.example.com") =>
  createOriginPolicy({ nodeEnv: "production", clientUrl });

test("CORS allows only an explicitly configured production frontend origin", () => {
  const policy = productionPolicy("https://app.example.com,https://admin.example.com");
  assert.equal(policy.isAllowed("https://app.example.com"), true);
  assert.equal(policy.isAllowed("https://admin.example.com"), true);
  assert.equal(policy.isAllowed("https://untrusted.example.net"), false);
});

test("production policy rejects wildcard and arbitrary localhost origins", () => {
  assert.equal(productionPolicy("*").isAllowed("https://app.example.com"), false);
  const policy = productionPolicy("https://app.example.com");
  assert.equal(policy.isAllowed("http://localhost:3000"), false);
  assert.equal(policy.isAllowed("http://localhost:4999"), false);
  assert.equal(policy.isAllowed("http://127.0.0.1:3000"), false);
});

test("development preserves loopback origins while production does not", () => {
  const development = createOriginPolicy({ nodeEnv: "development", clientUrl: "http://localhost:3000" });
  assert.equal(development.isAllowed("http://localhost:3000"), true);
  assert.equal(development.isAllowed("http://localhost:4999"), true);
  assert.equal(development.isAllowed("http://127.0.0.1:5050"), true);
});

test("CSRF accepts trusted Origin and Referer, rejects untrusted sources", () => {
  const policy = productionPolicy();
  const csrf = createCsrfProtection(policy);
  const run = (headers) => {
    let status;
    let body;
    let advanced = false;
    const req = { method: "POST", headers, get(name) { return headers[name.toLowerCase()]; } };
    const res = { status(value) { status = value; return this; }, json(value) { body = value; return this; } };
    csrf(req, res, () => { advanced = true; });
    return { status, body, advanced };
  };

  assert.equal(run({ origin: "https://app.example.com" }).advanced, true);
  assert.equal(run({ referer: "https://app.example.com/account" }).advanced, true);
  assert.equal(run({ origin: "https://evil.example.net" }).status, 403);
  assert.equal(run({ referer: "not a URL" }).status, 403);
  assert.equal(run({ cookie: "yourtube_session=token" }).status, 403);
});

test("headerless Razorpay-style webhook/server-to-server requests remain permitted", () => {
  const csrf = createCsrfProtection(productionPolicy());
  let advanced = false;
  csrf(
    { method: "POST", path: "/webhooks/razorpay", headers: {}, get: () => undefined },
    { status() { return this; }, json() { return this; } },
    () => { advanced = true; },
  );
  assert.equal(advanced, true);
});

test("OPTIONS preflight succeeds for a trusted origin and rejects an untrusted origin", async () => {
  const policy = productionPolicy();
  const runPreflight = (origin) => new Promise((resolve) => {
    const headers = {};
    const req = { method: "OPTIONS", headers: {
      origin,
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
    } };
    const res = {
      statusCode: 200,
      setHeader(name, value) { headers[name.toLowerCase()] = value; },
      getHeader(name) { return headers[name.toLowerCase()]; },
      end() { resolve({ status: this.statusCode, headers }); },
    };
    cors(policy.corsOptions)(req, res, (error) => resolve({ status: error?.status || 200, error, headers }));
  });

  const allowed = await runPreflight("https://app.example.com");
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers["access-control-allow-origin"], "https://app.example.com");
  assert.equal(allowed.headers["access-control-allow-credentials"], "true");

  const rejected = await runPreflight("https://evil.example.net");
  assert.equal(rejected.status, 403);
});

test("session cookies remain HttpOnly and Secure in production with cross-site-compatible SameSite", () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  let cookie;
  try {
    setSessionCookie({ cookie: (_name, _value, options) => { cookie = options; } }, "test-token");
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.secure, true);
  assert.equal(cookie.sameSite, "none");
  assert.equal(cookie.path, "/");
  assert.equal(cookie.domain, undefined);
});
