import test from "node:test";
import assert from "node:assert/strict";
import { findMentionSuggestions, resolveCommentMentions } from "../lib/commentMentions.js";
import { normalizeUsername } from "../lib/usernames.js";
import { normalizeLanguageCode, translateText } from "../lib/commentTranslation.js";
import { createPersistentCommentLimit } from "../lib/commentAbuseProtection.js";
import Comment from "../Modals/comment.js";
import { editcomment, getallcomment } from "../controllers/comment.js";
import { reactComment, translateComment } from "../controllers/features.js";
import User from "../Modals/Auth.js";

const fakeUserModel = (users) => ({
  find() {
    return { select() { return this; }, limit() { return this; }, lean: async () => users };
  },
});

test("mention autocomplete returns only public ID and normalized username fields", async () => {
  const result = await findMentionSuggestions("ali", { userModel: fakeUserModel([
    { _id: "abc123456789", username: "alicesmith_3456789" },
  ]) });
  assert.deepEqual(result, [{ userId: "abc123456789", username: "alicesmith_3456789" }]);
  assert.equal(normalizeUsername("Alice Smith"), "alicesmith");
});

test("mentions resolve to unique registered user references and reject unknown or ambiguous names", async () => {
  const users = [
    { _id: "abc123456789", username: "alice_3456789" },
    { _id: "def123456789", username: "alice_3456789" },
  ];
  const repeated = await resolveCommentMentions("Hi @alice_3456789 and @alice_3456789", { userModel: fakeUserModel(users.slice(0, 1)) });
  assert.equal(repeated.error, null);
  assert.equal(repeated.mentions.length, 1);
  assert.equal(String(repeated.mentions[0].userId), "abc123456789");
  assert.match((await resolveCommentMentions("@missing", { userModel: fakeUserModel(users) })).error, /not a registered username/);
  assert.match((await resolveCommentMentions("@alice_3456789", { userModel: fakeUserModel(users) })).error, /not a registered username/);
});

test("translation validates languages, preserves source detection, and rejects empty provider responses", async () => {
  assert.equal(normalizeLanguageCode("hi-IN"), "hi-in");
  assert.equal(normalizeLanguageCode("not a language!"), null);
  const translated = await translateText("Hello", "hi", {
    apiKey: "test-key",
    fetchImpl: async () => ({ ok: true, json: async () => ({ data: { translations: [{ translatedText: "नमस्ते", detectedSourceLanguage: "en" }] } }) }),
  });
  assert.deepEqual(translated, { text: "नमस्ते", sourceLanguage: "en" });
  await assert.rejects(translateText("Hello", "hi", {
    apiKey: "test-key", fetchImpl: async () => ({ ok: true, json: async () => ({ data: { translations: [] } }) }),
  }), /no translated text/);
  await assert.rejects(translateText("Hello", "xx", {
    apiKey: "test-key", fetchImpl: async () => ({ ok: false, status: 400 }),
  }), (error) => error.status === 400 && /not supported/.test(error.message));
  await assert.rejects(translateText("Hello", "hi", {
    apiKey: "test-key", fetchImpl: async () => { throw new Error("timeout"); },
  }), (error) => error.status === 503 && /timed out/.test(error.message));
  await assert.rejects(translateText("Hello", "hi", { apiKey: "", fetchImpl: async () => assert.fail("must not call provider") }), (error) => error.status === 503);
});

test("persistent comment limits share buckets between limiter instances and fail closed on store errors", async () => {
  const rows = new Map();
  const model = {
    init: async () => {},
    findOneAndUpdate(filter, update) {
      const current = rows.get(filter._id) || { _id: filter._id, count: 0 };
      current.count += update.$inc.count;
      rows.set(filter._id, current);
      return { lean: async () => current };
    },
  };
  const createResponse = () => ({ headers: {}, statusCode: 200, setHeader(key, value) { this.headers[key] = value; return this; }, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });
  const req = { auth: { sub: "user-1" }, ip: "127.0.0.1", body: {}, headers: {} };
  const limitA = createPersistentCommentLimit({ action: "post-test", limit: 2, windowMs: 60_000, model, now: () => 120_000 });
  const limitB = createPersistentCommentLimit({ action: "post-test", limit: 2, windowMs: 60_000, model, now: () => 120_000 });
  for (const limit of [limitA, limitB]) {
    const response = createResponse(); let nextCalled = false;
    await limit(req, response, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
  }
  const response = createResponse(); let nextCalled = false;
  await limitA(req, response, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(response.statusCode, 429);

  const failing = createPersistentCommentLimit({ action: "db-error", limit: 1, windowMs: 60_000, model: { init: async () => { throw new Error("unavailable"); } } });
  const failedResponse = createResponse();
  await failing(req, failedResponse, () => assert.fail("must not bypass storage failure"));
  assert.equal(failedResponse.statusCode, 503);
});

test("Turnstile tokens are verified server-side before passing a challenged request", async (t) => {
  const oldSecret = process.env.TURNSTILE_SECRET_KEY;
  const oldSiteKey = process.env.TURNSTILE_SITE_KEY;
  process.env.TURNSTILE_SECRET_KEY = "test-secret";
  process.env.TURNSTILE_SITE_KEY = "test-site";
  t.after(() => {
    if (oldSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY; else process.env.TURNSTILE_SECRET_KEY = oldSecret;
    if (oldSiteKey === undefined) delete process.env.TURNSTILE_SITE_KEY; else process.env.TURNSTILE_SITE_KEY = oldSiteKey;
  });
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const body = String(options.body);
    return { ok: true, json: async () => ({ success: body.includes("response=valid-token") }) };
  });
  let count = 0;
  const model = {
    init: async () => {},
    findOneAndUpdate(filter, update) {
      count += update.$inc.count;
      return { lean: async () => ({ _id: filter._id, count, expiresAt: new Date() }) };
    },
  };
  const limiter = createPersistentCommentLimit({ action: "captcha-test", limit: 5, captchaAfter: 2, windowMs: 60_000, model });
  const response = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await limiter({ auth: { sub: "user-2" }, ip: "127.0.0.1", body: {}, headers: {} }, response, () => {});
  const challenged = { ...response, statusCode: 200 };
  await limiter({ auth: { sub: "user-2" }, ip: "127.0.0.1", body: {}, headers: {} }, challenged, () => assert.fail("missing token must require CAPTCHA"));
  assert.equal(challenged.statusCode, 428);
  const accepted = { ...response, statusCode: 200 };
  await limiter({ auth: { sub: "user-2" }, ip: "127.0.0.1", body: { captchaToken: "valid-token" }, headers: {} }, accepted, () => { accepted.next = true; });
  assert.equal(accepted.next, true);
  const denied = { ...response, statusCode: 200 };
  await limiter({ auth: { sub: "user-2" }, ip: "127.0.0.1", body: { captchaToken: "invalid-token" }, headers: {} }, denied, () => assert.fail("invalid CAPTCHA must not pass"));
  assert.equal(denied.statusCode, 428);
});

test("simultaneous edits use a version compare-and-set and return a conflict to the loser", async (t) => {
  let storedVersion = 0;
  let reads = 0;
  let releaseReads;
  const bothRead = new Promise((resolve) => { releaseReads = resolve; });
  const original = { _id: "507f1f77bcf86cd799439011", userid: "user-1", commentbody: "original", version: 0, createdAt: new Date(), updatedAt: new Date(), deleted: false };
  t.mock.method(Comment, "findOne", async () => {
    reads += 1;
    if (reads === 2) releaseReads();
    await bothRead;
    return { ...original, version: storedVersion };
  });
  t.mock.method(Comment, "findOneAndUpdate", async (filter, update) => {
    if ((filter.version === 0 || filter.$or?.some((condition) => condition.version === 0 || condition.version?.$exists === false)) && storedVersion === 0) {
      storedVersion += update.$inc.version;
      return { ...original, version: storedVersion, commentbody: update.$set.commentbody };
    }
    return null;
  });
  const call = (body) => {
    const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
    return editcomment({ params: { id: "507f1f77bcf86cd799439011" }, auth: { sub: "user-1" }, body: { commentbody: body, expectedVersion: 0 } }, response).then(() => response);
  };
  const results = await Promise.all([call("first edit"), call("second edit")]);
  assert.deepEqual(results.map((response) => response.statusCode).sort(), [200, 409]);
  assert.equal(storedVersion, 1);
  assert.match(results.find((response) => response.statusCode === 409).body.message, /Reload the latest comment/);
});

test("deleted parent comments remain in the comment response so replies retain their hierarchy", async (t) => {
  const parent = { _id: "parent", videoid: "video", parentId: null, deleted: true, commentbody: "This comment has been deleted.", moderationStatus: "visible", mentions: [] };
  const reply = { _id: "reply", videoid: "video", parentId: "parent", deleted: false, commentbody: "A reply", moderationStatus: "visible", mentions: [] };
  const query = { populate() { return this; }, lean: async () => [parent, reply] };
  t.mock.method(Comment, "find", (filter) => { assert.equal(filter.moderationStatus, undefined); return query; });
  const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await getallcomment({ params: { videoid: "507f1f77bcf86cd799439011" }, query: { sort: "newest" } }, response);
  assert.equal(response.body.length, 2);
  assert.equal(response.body[0]._id, "parent");
  assert.equal(response.body.some((item) => item.parentId === "parent"), true);
});

test("translation controller serves cached text and skips translation when source matches preference", async (t) => {
  const oldKey = process.env.GOOGLE_TRANSLATE_API_KEY;
  delete process.env.GOOGLE_TRANSLATE_API_KEY;
  t.after(() => { if (oldKey === undefined) delete process.env.GOOGLE_TRANSLATE_API_KEY; else process.env.GOOGLE_TRANSLATE_API_KEY = oldKey; });
  t.mock.method(User, "findById", () => ({ select() { return this; }, lean: async () => ({ preferredLanguage: "hi" }) }));
  let currentTarget;
  t.mock.method(Comment, "findById", () => ({ select: async () => currentTarget }));
  const run = async (target) => {
    currentTarget = target;
    const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await translateComment({ params: { id: "507f1f77bcf86cd799439011" }, auth: { sub: "viewer" } }, response);
    return response;
  };
  const cached = await run({ commentbody: "Hello", originalLanguage: "en", translations: [{ language: "hi", text: "नमस्ते", sourceLanguage: "en" }] });
  assert.deepEqual(cached.body, { text: "नमस्ते", translated: true, language: "hi", sourceLanguage: "en", cached: true });
  const sameLanguage = await run({ commentbody: "नमस्ते", originalLanguage: "hi", translations: [] });
  assert.equal(sameLanguage.body.translated, false);
  assert.equal(sameLanguage.body.text, "नमस्ते");
});

test("comment likes and dislikes continue toggling against the authenticated user identity", async (t) => {
  const doc = { _id: "507f1f77bcf86cd799439011", likes: [], dislikes: [], deleted: false, moderationStatus: "visible", async save() {} };
  t.mock.method(Comment, "findById", async () => doc);
  const react = async (type) => {
    const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await reactComment({ params: { id: doc._id }, auth: { sub: "507f1f77bcf86cd799439012" }, body: { type } }, response);
    return response;
  };
  assert.deepEqual((await react("like")).body, { likes: 1, dislikes: 0 });
  assert.deepEqual((await react("like")).body, { likes: 0, dislikes: 0 });
  assert.deepEqual((await react("dislike")).body, { likes: 0, dislikes: 1 });
});
