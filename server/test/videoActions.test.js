import test from "node:test";
import assert from "node:assert/strict";

const {
  addVideoToPlaylist,
  createPlaylist,
  listPlaylists,
  markVideoNotInterested,
  reportVideo,
} = await import("../controllers/features.js");
const { getallvideo } = await import("../controllers/video.js");
const Video = (await import("../Modals/video.js")).default;
const Playlist = (await import("../Modals/Playlist.js")).default;
const VideoReport = (await import("../Modals/VideoReport.js")).default;
const VideoPreference = (await import("../Modals/VideoPreference.js")).default;
const Subscription = (await import("../Modals/Subscription.js")).default;
const Like = (await import("../Modals/like.js")).default;

const userId = "64b000000000000000000001";
const videoId = "64b000000000000000000002";
const playlistId = "64b000000000000000000003";

const makeResponse = () => {
  const response = {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  return response;
};

test("playlist creation trims names and binds playlist ownership and video", async (t) => {
  let created;
  t.mock.method(Video, "exists", async () => ({ _id: videoId }));
  t.mock.method(Playlist, "create", async (document) => {
    created = document;
    return document;
  });
  const response = makeResponse();

  await createPlaylist(
    { auth: { sub: userId }, body: { name: "  Favorites  ", videoId } },
    response
  );

  assert.equal(response.statusCode, 201);
  assert.equal(created.ownerId, userId);
  assert.equal(created.name, "Favorites");
  assert.equal(created.normalizedName, "favorites");
  assert.deepEqual(created.videoIds, [videoId]);
});

test("playlist listing is scoped to the authenticated owner", async (t) => {
  const expected = [{ _id: playlistId, name: "Favorites", videoIds: [] }];
  const query = {
    select(fields) {
      assert.equal(fields, "_id name videoIds");
      return this;
    },
    sort(fields) {
      assert.deepEqual(fields, { updatedAt: -1 });
      return this;
    },
    async lean() {
      return expected;
    },
  };
  t.mock.method(Playlist, "find", (filter) => {
    assert.deepEqual(filter, { ownerId: userId });
    return query;
  });
  const response = makeResponse();

  await listPlaylists({ auth: { sub: userId } }, response);

  assert.deepEqual(response.body, expected);
});

test("playlist additions are owner-scoped and report duplicate videos without duplicating them", async (t) => {
  let filter;
  let update;
  t.mock.method(Video, "exists", async () => ({ _id: videoId }));
  t.mock.method(Playlist, "updateOne", async (query, operation) => {
    filter = query;
    update = operation;
    return { matchedCount: 1, modifiedCount: 0 };
  });
  const response = makeResponse();

  await addVideoToPlaylist(
    { auth: { sub: userId }, params: { playlistId }, body: { videoId } },
    response
  );

  assert.deepEqual(filter, { _id: playlistId, ownerId: userId });
  assert.deepEqual(update, { $addToSet: { videoIds: videoId } });
  assert.deepEqual(response.body, { success: true, added: false });
});

test("video reports reject invalid reasons and prevent duplicate submissions", async (t) => {
  let createCalls = 0;
  t.mock.method(Video, "exists", async () => ({ _id: videoId }));
  t.mock.method(VideoReport, "create", async () => {
    createCalls += 1;
    const error = new Error("duplicate report");
    error.code = 11000;
    throw error;
  });
  const invalidResponse = makeResponse();
  await reportVideo(
    { auth: { sub: userId }, params: { videoId }, body: { reason: "invalid" } },
    invalidResponse
  );
  assert.equal(invalidResponse.statusCode, 400);
  assert.equal(createCalls, 0);

  const response = makeResponse();

  await reportVideo(
    { auth: { sub: userId }, params: { videoId }, body: { reason: "spam" } },
    response
  );

  assert.equal(response.statusCode, 409);
  assert.match(response.body.message, /already reported/);
});

test("not-interested preferences are persisted idempotently for the authenticated user", async (t) => {
  let filter;
  let update;
  let options;
  t.mock.method(Video, "exists", async () => ({ _id: videoId }));
  t.mock.method(VideoPreference, "updateOne", async (query, operation, settings) => {
    filter = query;
    update = operation;
    options = settings;
    return { upsertedCount: 1 };
  });
  const response = makeResponse();

  await markVideoNotInterested(
    { auth: { sub: userId }, params: { videoId } },
    response
  );

  assert.deepEqual(filter, { userId, videoId });
  assert.deepEqual(update, { $setOnInsert: { userId, videoId, notInterested: true } });
  assert.deepEqual(options, { upsert: true });
  assert.deepEqual(response.body, { success: true });
});

test("authenticated video feeds exclude saved not-interested videos", async (t) => {
  let query;
  t.mock.method(Subscription, "findOne", () => ({
    sort: async () => null,
  }));
  t.mock.method(VideoPreference, "distinct", async (field, filter) => {
    assert.equal(field, "videoId");
    assert.deepEqual(filter, { userId, notInterested: true });
    return [videoId];
  });
  t.mock.method(Video, "find", (filter) => {
    query = filter;
    return { select: async () => [] };
  });
  t.mock.method(Like, "find", () => ({
    select() {
      return this;
    },
    async lean() {
      return [];
    },
  }));
  const response = makeResponse();

  await getallvideo(
    { auth: { sub: userId }, query: { excludeNotInterested: "true" } },
    response
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(query, { isPremium: { $ne: true }, _id: { $nin: [videoId] } });
  assert.deepEqual(response.body, []);
});
