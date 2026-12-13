import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "unit-test-session-secret-with-more-than-thirty-two-characters";
const { extractBearerToken, optionalLogoutAuth, requireAuth } = await import("../middleware/auth.js");
const { classifyFirebaseLoginError, logout } = await import("../controllers/auth.js");
const { canJoinMeetingWithInvite, getMeetingCapacity, joinMeeting } = await import("../controllers/meetings.js");
const MeetingRoom = (await import("../Modals/MeetingRoom.js")).default;
const { validateServiceAccount, verifyFirebaseIdToken } = await import("../lib/firebaseAdmin.js");
const { validateComment } = await import("../lib/commentValidation.js");
const { createMediaToken, verifyMediaToken } = await import("../lib/mediaAccess.js");
const { sortComments } = await import("../lib/commentSorting.js");
const { isInCurrentDownloadDay } = await import("../lib/downloadQuota.js");
const { isCapturedRazorpayPayment, verifyRazorpaySignature } = await import("../lib/razorpayVerification.js");
const { calculateSubscriptionExpiry, getBillingCycleMonths } = await import("../lib/billing.js");
const { getAutomaticTheme } = await import("../lib/theme.js");
const { getClientIp } = await import("../lib/requestMetadata.js");
const { canUseMeetingPeerId, createMeetingPeerGrant, verifyMeetingPeerGrant } = await import("../lib/meetingPeerGrant.js");
const { claimCommentSubmission, releaseCommentSubmission } = await import("../lib/commentDeduplication.js");

test("Firebase bearer extraction rejects missing or malformed authorization headers", () => {
  assert.equal(extractBearerToken("Bearer token-value"), "token-value");
  assert.equal(extractBearerToken("bearer token-value"), "token-value");
  assert.equal(extractBearerToken("Bearer"), null);
  assert.equal(extractBearerToken("Basic token-value"), null);
  assert.equal(extractBearerToken("Bearer token value"), null);
  assert.equal(extractBearerToken(undefined), null);
});

test("Firebase ID token verification rejects malformed tokens without initializing Admin", async () => {
  await assert.rejects(
    verifyFirebaseIdToken("Bearer not-a-token"),
    (error) => error.code === "auth/argument-error"
  );
});

test("protected routes reject missing and invalid session credentials", async () => {
  for (const headers of [{}, { cookie: "yourtube_session=invalid" }]) {
    let statusCode = 0;
    let responseBody;
    let continued = false;
    const req = { get: () => undefined, headers };
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        responseBody = body;
        return this;
      },
    };

    await requireAuth(req, res, () => { continued = true; });
    assert.equal(statusCode, 401);
    assert.equal(continued, false);
    assert.match(responseBody.message, /Authentication required|Session expired or invalid/);
  }
});

test("Firebase login distinguishes token, account, credential, and availability errors", () => {
  assert.deepEqual(classifyFirebaseLoginError({ code: "auth/id-token-expired" }), {
    status: 401,
    message: "Firebase ID token has expired.",
  });
  assert.deepEqual(classifyFirebaseLoginError({ code: "auth/invalid-id-token" }), {
    status: 401,
    message: "Firebase ID token is invalid or malformed.",
  });
  assert.deepEqual(classifyFirebaseLoginError({ code: "auth/user-disabled" }), {
    status: 403,
    message: "This Firebase account is disabled.",
  });
  assert.deepEqual(classifyFirebaseLoginError({ code: "app/invalid-credential" }), {
    status: 503,
    message: "Firebase Admin credentials are invalid or unavailable; check the backend configuration.",
  });
  assert.deepEqual(classifyFirebaseLoginError({ code: "ECONNRESET" }), {
    status: 503,
    message: "Firebase token verification is temporarily unavailable.",
  });
});

test("Firebase Admin service-account validation reports missing and mismatched fields safely", () => {
  const account = {
    type: "service_account",
    project_id: "fir-8556b",
    client_email: "firebase-admin@example.invalid",
  };
  assert.throws(
    () => validateServiceAccount(account, "fir-8556b"),
    (error) => error.code === "FIREBASE_ADMIN_CONFIGURATION" && /private_key/.test(error.message)
  );
  assert.throws(
    () => validateServiceAccount({ ...account, project_id: "different-project" }, "fir-8556b"),
    (error) => error.code === "FIREBASE_ADMIN_CONFIGURATION" && /must match FIREBASE_PROJECT_ID/.test(error.message)
  );
});

test("Firebase Admin initialization reports unavailable credentials without crashing", async () => {
  const previousProject = process.env.FIREBASE_PROJECT_ID;
  const previousCredentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const previousInlineCredentials = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  process.env.FIREBASE_PROJECT_ID = "test-project";
  process.env.GOOGLE_APPLICATION_CREDENTIALS = "/path-that-does-not-exist/firebase-admin.json";
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  try {
    await assert.rejects(
      verifyFirebaseIdToken("a.b.c"),
      (error) =>
        error.code === "FIREBASE_ADMIN_CONFIGURATION" &&
        /GOOGLE_APPLICATION_CREDENTIALS cannot be read/.test(error.message)
    );
  } finally {
    if (previousProject === undefined) delete process.env.FIREBASE_PROJECT_ID;
    else process.env.FIREBASE_PROJECT_ID = previousProject;
    if (previousCredentialPath === undefined) delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    else process.env.GOOGLE_APPLICATION_CREDENTIALS = previousCredentialPath;
    if (previousInlineCredentials === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = previousInlineCredentials;
  }
});

test("logout auth accepts missing and invalid cookies only to clear them", () => {
  const requests = [
    { get: () => "", headers: {} },
    { get: () => "", headers: { cookie: "yourtube_session=invalid" } },
  ];

  for (const req of requests) {
    let continued = false;
    optionalLogoutAuth(req, {}, () => { continued = true; });
    assert.equal(continued, true);
    assert.equal(req.auth, null);
  }
});

test("logout auth attaches claims from a valid session token", () => {
  const token = jwt.sign(
    { sub: "logout-user", firebaseUid: "firebase-user" },
    process.env.JWT_SECRET,
    { expiresIn: "1h", jwtid: "logout-session" }
  );
  const req = { get: () => `Bearer ${token}`, headers: {} };
  let continued = false;

  optionalLogoutAuth(req, {}, () => { continued = true; });
  assert.equal(continued, true);
  assert.equal(req.auth.sub, "logout-user");
  assert.equal(req.auth.jti, "logout-session");
});

test("logout clears the session cookie when no active session is present", async () => {
  let clearedCookie;
  let responseBody;
  const res = {
    clearCookie(name, options) {
      clearedCookie = { name, options };
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  await logout({ auth: null }, res);
  assert.equal(clearedCookie.name, "yourtube_session");
  assert.equal(clearedCookie.options.path, "/");
  assert.deepEqual(responseBody, { success: true });
});

test("comment validation accepts Unicode text and rejects empty or oversized content", () => {
  assert.equal(validateComment("नमस्ते, welcome").error, null);
  assert.match(validateComment(" ").error, /1–1000/);
  assert.match(validateComment("a".repeat(1001)).error, /1–1000/);
});

test("comment validation rejects non-string request values", () => {
  for (const value of [null, 42, {}, ["valid-looking text"]]) {
    assert.match(validateComment(value).error, /1–1000/);
  }
});

test("comment submissions are atomically deduplicated and releasable after write failure", async () => {
  const rows = new Map();
  const model = {
    async init() {},
    async findOneAndUpdate(filter, update) {
      const current = rows.get(filter.fingerprint);
      if (!current || current.expiresAt > filter.expiresAt.$lte) return null;
      current.expiresAt = update.$set.expiresAt;
      return current;
    },
    async create(row) {
      if (rows.has(row.fingerprint)) {
        const error = new Error("duplicate key");
        error.code = 11000;
        throw error;
      }
      rows.set(row.fingerprint, row);
      return row;
    },
    async deleteOne(filter) {
      rows.delete(filter.fingerprint);
    },
  };
  const attempts = await Promise.all([
    claimCommentSubmission("user-1", "video-1", "same text", 1000, model),
    claimCommentSubmission("user-1", "video-1", "same text", 1000, model),
  ]);
  assert.equal(attempts.filter(Boolean).length, 1);
  const winner = attempts.find(Boolean);
  await releaseCommentSubmission(winner, model);
  assert.ok(await claimCommentSubmission("user-1", "video-1", "same text", 1000, model));
});

test("comment validation rejects configured profanity and disguised malicious links", () => {
  assert.match(validateComment("shit").error, /blocked language/);
  assert.match(validateComment("go hxxps://example.com").error, /Links/);
  assert.match(validateComment("go example[.]com").error, /Links/);
});

test("media capabilities are scoped to a video and expire through JWT validation", () => {
  const token = createMediaToken({ videoId: "video-1", userId: "user-1", scope: "watch" });
  assert.equal(verifyMediaToken(token, "video-1").userId, "user-1");
  assert.throws(() => verifyMediaToken(token, "video-2"));
});

test("media capabilities reject unsupported scopes", () => {
  assert.throws(() => createMediaToken({ videoId: "video-1", scope: "admin" }));
});

test("comment sorting uses reaction counts and preserves newest/oldest order", () => {
  const rows = [
    { _id: "a", createdAt: "2026-01-01", likes: ["1"] },
    { _id: "b", createdAt: "2026-01-03", likes: ["1", "2"] },
    { _id: "c", createdAt: "2026-01-02", likes: ["1", "2"], reportCount: 2 },
  ];
  assert.deepEqual(sortComments(rows, "liked").map((row) => row._id), ["b", "c", "a"]);
  assert.deepEqual(sortComments(rows, "oldest").map((row) => row._id), ["a", "c", "b"]);
  assert.deepEqual(sortComments(rows, "relevant").map((row) => row._id), ["b", "a", "c"]);
});

test("interrupted download reservations are reusable only within the same quota day", () => {
  const dayStart = new Date("2026-12-08T00:00:00+05:30");
  assert.equal(isInCurrentDownloadDay({ downloadedAt: "2026-12-08T00:01:00+05:30" }, dayStart), true);
  assert.equal(isInCurrentDownloadDay({ downloadedAt: "2026-12-07T23:59:59+05:30" }, dayStart), false);
  assert.equal(isInCurrentDownloadDay({ downloadedAt: "not-a-date" }, dayStart), false);
});

test("Razorpay signatures are verified and payments must match a captured order", () => {
  const secret = "local-test-secret";
  const orderId = "order_test_1";
  const paymentId = "pay_test_1";
  const signature = crypto.createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  assert.equal(verifyRazorpaySignature(orderId, paymentId, signature, secret), true);
  assert.equal(verifyRazorpaySignature(orderId, paymentId, `${signature.slice(0, -2)}00`, secret), false);
  const expected = { paymentId, orderId, amountPaise: 9900, currency: "INR" };
  assert.equal(isCapturedRazorpayPayment({ id: paymentId, order_id: orderId, status: "captured", amount: 9900, currency: "INR" }, expected), true);
  assert.equal(isCapturedRazorpayPayment({ id: paymentId, order_id: orderId, status: "authorized", amount: 9900, currency: "INR" }, expected), false);
  assert.equal(isCapturedRazorpayPayment({ id: paymentId, order_id: orderId, status: "captured", amount: 1, currency: "INR" }, expected), false);
});

test("subscription billing cycles calculate calendar-safe expiries", () => {
  assert.equal(getBillingCycleMonths("monthly"), 1);
  assert.equal(getBillingCycleMonths("quarterly"), 3);
  assert.equal(getBillingCycleMonths("yearly"), 12);
  assert.equal(getBillingCycleMonths("unknown"), null);
  assert.equal(calculateSubscriptionExpiry(new Date("2024-01-31T12:00:00Z"), "monthly").toISOString(), "2024-02-29T12:00:00.000Z");
  assert.throws(() => calculateSubscriptionExpiry(new Date(), "unknown"), /valid start date and billing cycle/);
});

test("automatic theme boundaries use India Standard Time", () => {
  assert.equal(getAutomaticTheme(new Date("2026-12-08T23:29:00Z")), "dark");
  assert.equal(getAutomaticTheme(new Date("2026-12-08T23:30:00Z")), "light");
  assert.equal(getAutomaticTheme(new Date("2026-12-08T06:29:00Z")), "light");
  assert.equal(getAutomaticTheme(new Date("2026-12-08T06:30:00Z")), "dark");
});

test("client IP metadata comes from Express's trusted request address", () => {
  assert.equal(getClientIp({ ip: "203.0.113.1", headers: { "x-forwarded-for": "198.51.100.2" }, socket: { remoteAddress: "127.0.0.1" } }), "203.0.113.1");
  assert.equal(getClientIp({ headers: { "x-forwarded-for": "198.51.100.2" }, socket: { remoteAddress: "127.0.0.1" } }), "127.0.0.1");
});

test("meeting peer grants bind signaling identities to an admitted room participant", () => {
  const grant = createMeetingPeerGrant({ roomId: "room-1", userId: "user-2", peerId: "peer-2" });
  assert.deepEqual(
    (({ roomId, userId, peerId }) => ({ roomId, userId, peerId }))(verifyMeetingPeerGrant(grant)),
    { roomId: "room-1", userId: "user-2", peerId: "peer-2" }
  );
  assert.throws(() => verifyMeetingPeerGrant(`${grant.slice(0, -1)}x`));

  const participants = [{ userId: "user-2", peerId: "peer-2" }];
  assert.equal(canUseMeetingPeerId({ roomId: "room-1", hostUserId: "host", userId: "user-3", peerId: "peer-2", participants }), false);
  assert.equal(canUseMeetingPeerId({ roomId: "room-1", hostUserId: "host", userId: "user-2", peerId: "peer-2", participants }), false);
  assert.equal(canUseMeetingPeerId({ roomId: "room-1", hostUserId: "host", userId: "user-3", peerId: "room-1", participants }), false);
});

test("authenticated meeting admission accepts room IDs, validates invite tokens, and respects locks", () => {
  const inviteToken = "private-invitation-token";
  const inviteHash = crypto.createHash("sha256").update(inviteToken).digest("hex");
  assert.equal(canJoinMeetingWithInvite({
    inviteToken: undefined,
    inviteHash,
    locked: false,
    isHost: false,
  }), true);
  assert.equal(canJoinMeetingWithInvite({
    inviteToken,
    inviteHash,
    locked: true,
    isHost: false,
  }), true);
  assert.equal(canJoinMeetingWithInvite({
    inviteToken: "wrong-token",
    inviteHash,
    locked: false,
    isHost: false,
  }), false);
  assert.equal(canJoinMeetingWithInvite({
    inviteToken: null,
    inviteHash,
    locked: true,
    isHost: false,
  }), false);
  assert.equal(canJoinMeetingWithInvite({
    inviteToken: null,
    inviteHash,
    locked: true,
    isHost: true,
  }), true);
  assert.equal(canJoinMeetingWithInvite({
    inviteToken: null,
    inviteHash,
    locked: true,
    isHost: false,
    isExistingParticipant: true,
  }), true);
  assert.equal(canJoinMeetingWithInvite({
    inviteToken: null,
    inviteHash,
    locked: true,
    isHost: false,
    isExistingParticipant: false,
  }), false);
});

test("Room ID admission reconnects an existing user without adding a duplicate participant", async (t) => {
  const roomId = "0123456789abcdef0123456789abcdef";
  const room = {
    _id: "meeting-record",
    roomId,
    hostUserId: "host-user",
    inviteHash: crypto.createHash("sha256").update("invite").digest("hex"),
    participants: [{ userId: "host-user", peerId: roomId, joinedAt: new Date(), lastSeenAt: new Date() }],
    kickedUsers: [],
    capacity: 8,
    locked: false,
    save: async () => {},
  };
  let admissionWrites = 0;
  t.mock.method(MeetingRoom, "findOne", async (query) => {
    assert.equal(query.roomId, roomId);
    return room;
  });
  t.mock.method(MeetingRoom, "findOneAndUpdate", async (_query, update) => {
    admissionWrites += 1;
    if (update.$push) {
      room.participants.push({ ...update.$push.participants });
    } else {
      const participant = room.participants.find((entry) => entry.userId === "joining-user");
      participant.peerId = update.$set["participants.$.peerId"];
      participant.joinedAt = update.$set["participants.$.joinedAt"];
      participant.lastSeenAt = update.$set["participants.$.lastSeenAt"];
    }
    return room;
  });

  const admit = async (peerId) => {
    let statusCode = 200;
    let responseBody;
    const response = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        responseBody = body;
        return this;
      },
    };
    await joinMeeting({
      params: { roomId },
      body: { peerId },
      auth: { sub: "joining-user" },
    }, response);
    return { statusCode, responseBody };
  };

  const first = await admit("peer-user-1234");
  assert.equal(first.statusCode, 200);
  assert.equal(first.responseBody.roomId, roomId);
  assert.equal(first.responseBody.participants.length, 2);

  const reconnect = await admit("peer-user-5678");
  assert.equal(reconnect.statusCode, 200);
  assert.equal(reconnect.responseBody.participants.length, 2);
  assert.equal(reconnect.responseBody.participants.find((entry) => entry.userId === "joining-user").peerId, "peer-user-5678");
  assert.equal(admissionWrites, 2);
});

test("meeting admission rejects malformed room IDs and full rooms", async (t) => {
  const invoke = async (roomId, body) => {
    let statusCode = 200;
    let responseBody;
    const response = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(value) {
        responseBody = value;
        return this;
      },
    };
    await joinMeeting({ params: { roomId }, body, auth: { sub: "new-user" } }, response);
    return { statusCode, responseBody };
  };

  const invalid = await invoke("invalid-room-id", { peerId: "peer-user-1234" });
  assert.equal(invalid.statusCode, 400);

  const roomId = "abcdef0123456789abcdef0123456789";
  const activeParticipants = Array.from({ length: 8 }, (_, index) => ({
    userId: `user-${index}`,
    peerId: `peer-user-${index}`,
    joinedAt: new Date(),
    lastSeenAt: new Date(),
  }));
  const room = {
    _id: "full-meeting-record",
    roomId,
    hostUserId: "user-0",
    inviteHash: crypto.createHash("sha256").update("invite").digest("hex"),
    participants: activeParticipants,
    kickedUsers: [],
    capacity: 8,
    locked: false,
  };
  t.mock.method(MeetingRoom, "findOne", async () => room);
  t.mock.method(MeetingRoom, "findOneAndUpdate", async () => null);

  const full = await invoke(roomId, { peerId: "peer-user-new" });
  assert.equal(full.statusCode, 409);
  assert.match(full.responseBody.message, /full/);
});

test("meeting capacity cannot exceed eight participants", () => {
  const previous = process.env.MEETING_MAX_PARTICIPANTS;
  process.env.MEETING_MAX_PARTICIPANTS = "20";
  try {
    assert.equal(getMeetingCapacity(), 8);
  } finally {
    if (previous === undefined) delete process.env.MEETING_MAX_PARTICIPANTS;
    else process.env.MEETING_MAX_PARTICIPANTS = previous;
  }
});
