import test from "node:test";
import assert from "node:assert/strict";
import video from "../Modals/video.js";
import { createRateLimiter, generalApiRateLimit } from "../lib/rateLimit.js";
import { createSecurityHeaders, getTrustProxySetting } from "../lib/securityHeaders.js";
import { createViewTracker, validateVideoId } from "../lib/viewProtection.js";
import { handleview } from "../controllers/history.js";

const fakeResponse = () => {
  const response = { headers: {}, statusCode: 200, body: null };
  response.setHeader = (name, value) => { response.headers[name.toLowerCase()] = value; };
  response.status = (code) => { response.statusCode = code; return response; };
  response.json = (body) => { response.body = body; return response; };
  return response;
};

test("invalid video IDs are rejected before reaching view handling", () => {
  for (const videoId of ["not-an-object-id", "abcdefghijkl"]) {
    const req = { params: { videoId } };
    const res = fakeResponse();
    let calledNext = false;
    validateVideoId(req, res, () => { calledNext = true; });
    assert.equal(res.statusCode, 400);
    assert.equal(calledNext, false);
  }
});

test("valid video IDs pass validation and the view endpoint increments once", async () => {
  const id = "6b184308b80c46fe5685d1fa";
  const req = { params: { videoId: id }, viewAlreadyCounted: false };
  const res = fakeResponse();
  let calledNext = false;
  validateVideoId(req, res, () => { calledNext = true; });
  assert.equal(calledNext, true);

  const original = video.findByIdAndUpdate;
  let query;
  video.findByIdAndUpdate = async (...args) => { query = args; return { _id: id }; };
  try {
    await handleview(req, res);
  } finally {
    video.findByIdAndUpdate = original;
  }
  assert.deepEqual(query, [id, { $inc: { views: 1 } }]);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { viewed: true });
});

test("repeated views are deduplicated per viewer and video for the cooldown window", () => {
  let currentTime = 1000;
  const track = createViewTracker({ cooldownMs: 500, now: () => currentTime });
  const req = { params: { videoId: "6b184308b80c46fe5685d1fa" }, auth: { sub: "user-a" }, ip: "10.0.0.1" };
  const call = (request) => track(request, {}, () => {});

  call(req);
  assert.equal(req.viewAlreadyCounted, false);
  const sameUser = { ...req, viewAlreadyCounted: undefined, releaseViewClaim: undefined };
  call(sameUser);
  assert.equal(sameUser.viewAlreadyCounted, true);
  const otherUser = { ...req, auth: { sub: "user-b" } };
  call(otherUser);
  assert.equal(otherUser.viewAlreadyCounted, false);

  currentTime += 501;
  const afterCooldown = { ...req, viewAlreadyCounted: undefined, releaseViewClaim: undefined };
  call(afterCooldown);
  assert.equal(afterCooldown.viewAlreadyCounted, false);
});

test("rate limiter admits requests within limit, rejects excess, and resets its window", () => {
  let currentTime = 1000;
  const limit = createRateLimiter({ limit: 2, windowMs: 1000, now: () => currentTime });
  const call = () => {
    const res = fakeResponse();
    let advanced = false;
    limit({ ip: "192.0.2.1" }, res, () => { advanced = true; });
    return { res, advanced };
  };
  assert.equal(call().advanced, true);
  assert.equal(call().advanced, true);
  const rejected = call();
  assert.equal(rejected.advanced, false);
  assert.equal(rejected.res.statusCode, 429);
  assert.equal(rejected.res.headers["retry-after"], "1");
  assert.equal(rejected.res.headers["ratelimit-limit"], "2");
  currentTime += 1000;
  assert.equal(call().advanced, true);
});

test("general API limiting leaves video streaming and preflight requests unthrottled", () => {
  for (const req of [
    { method: "GET", path: "/video/media/6b184308b80c46fe5685d1fa", ip: "198.51.100.7" },
    { method: "OPTIONS", path: "/video/upload", ip: "198.51.100.7" },
  ]) {
    const res = fakeResponse();
    let advanced = false;
    generalApiRateLimit(req, res, () => { advanced = true; });
    assert.equal(advanced, true);
    assert.equal(res.headers["ratelimit-limit"], undefined);
  }
});

test("security headers protect API responses without blocking cross-origin media", () => {
  for (const production of [false, true]) {
    const req = {};
    const res = fakeResponse();
    let advanced = false;
    createSecurityHeaders({ production })(req, res, () => { advanced = true; });
    assert.equal(advanced, true);
    assert.match(res.headers["content-security-policy"], /default-src 'none'/);
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["x-frame-options"], "DENY");
    assert.equal(res.headers["cross-origin-resource-policy"], "cross-origin");
    assert.equal(res.headers["strict-transport-security"], production ? "max-age=31536000" : undefined);
  }
});

test("reverse proxy trust is disabled by default and limited to one configured hop", () => {
  assert.equal(getTrustProxySetting(undefined), false);
  assert.equal(getTrustProxySetting("false"), false);
  assert.equal(getTrustProxySetting("true"), 1);
  assert.equal(getTrustProxySetting("2"), false);
});
