import test from "node:test";
import assert from "node:assert/strict";
import video from "../Modals/video.js";
import { createRateLimiter, generalApiRateLimit, meetingRateLimit, meetingReadRateLimit } from "../lib/rateLimit.js";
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

test("meeting status polling is isolated from the general API IP bucket", () => {
  const req = { method: "GET", path: "/api/meetings/0123456789abcdef0123456789abcdef", ip: "198.51.100.9", auth: { sub: "meeting-poll-user" } };
  const res = fakeResponse();
  let advanced = false;
  generalApiRateLimit(req, res, () => { advanced = true; });
  assert.equal(advanced, true);
  assert.equal(res.headers["ratelimit-limit"], undefined);
});

test("meeting write limits are per authenticated user and return an exact retry time", () => {
  const invoke = (userId, ip = "198.51.100.10") => {
    const req = { auth: { sub: userId }, ip };
    const res = fakeResponse();
    let advanced = false;
    meetingRateLimit(req, res, () => { advanced = true; });
    return { advanced, res };
  };
  assert.equal(invoke("meeting-user-a").advanced, true, "one legitimate write is accepted");
  for (let attempt = 1; attempt < 60; attempt += 1) assert.equal(invoke("meeting-user-a").advanced, true);
  const limited = invoke("meeting-user-a");
  assert.equal(limited.advanced, false);
  assert.equal(limited.res.statusCode, 429);
  assert.equal(limited.res.body.message, "Meeting request limit reached.");
  assert.equal(limited.res.body.retryAfter, 900);
  assert.equal(limited.res.headers["retry-after"], "900");
  assert.equal(invoke("meeting-user-b").advanced, true, "another user behind the same IP remains independent");
});

test("meeting polling has a separate bounded read allowance", () => {
  const req = { auth: { sub: "meeting-read-user" }, ip: "198.51.100.11" };
  for (let attempt = 0; attempt < 360; attempt += 1) {
    let advanced = false;
    meetingReadRateLimit(req, fakeResponse(), () => { advanced = true; });
    assert.equal(advanced, true);
  }
  const limited = fakeResponse();
  let advanced = false;
  meetingReadRateLimit(req, limited, () => { advanced = true; });
  assert.equal(advanced, false);
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.body.message, "Meeting status request limit reached.");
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
