import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Like from "../Modals/like.js";
import Video from "../Modals/video.js";
import { handlelike } from "../controllers/like.js";
import { getReactionTransition } from "../lib/reactionTransition.js";
import { getReactionCounts } from "../lib/reactionCounts.js";

process.env.JWT_SECRET ??=
  "unit-test-reaction-secret-that-is-long-enough-to-sign-media-tokens";

const userId = "64b000000000000000000001";
const secondUserId = "64b000000000000000000004";
const videoId = "64b000000000000000000002";

const makeResponse = () => ({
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
});

const mockReactionDatabase = (t, { transactionUnavailable = false } = {}) => {
  const reactions = new Map();
  const counts = { Like: 0, Dislike: 0 };
  const keyFor = (viewer, videoid) => `${viewer}:${videoid}`;

  t.mock.method(mongoose, "startSession", async () => ({
    withTransaction: async (operation) => {
      if (transactionUnavailable) {
        const error = new Error(
          "Transaction numbers are only allowed on a replica set member or mongos"
        );
        error.code = 20;
        error.codeName = "IllegalOperation";
        throw error;
      }
      return operation();
    },
    endSession: async () => {},
  }));
  t.mock.method(Video, "findById", () => ({
    select() {
      return this;
    },
    session() {
      return this;
    },
    async lean() {
      return { _id: videoId, ...counts };
    },
  }));
  t.mock.method(Video, "updateOne", async (_filter, update) => {
    for (const [field, delta] of Object.entries(update.$inc || {})) {
      counts[field] += delta;
    }
    if (update.$set) {
      Object.assign(counts, update.$set);
    }
    for (const field of ["Like", "Dislike"]) {
      assert.ok(counts[field] >= 0);
    }
    return { matchedCount: 1 };
  });
  t.mock.method(Like, "findOne", (filter) => ({
    session() {
      return this;
    },
    async lean() {
      return reactions.get(keyFor(filter.viewer, filter.videoid)) || null;
    },
  }));
  t.mock.method(Like, "create", async (input) => {
    const document = Array.isArray(input) ? input[0] : input;
    const key = keyFor(document.viewer, document.videoid);
    if (reactions.has(key)) {
      const error = new Error("duplicate reaction");
      error.code = 11000;
      throw error;
    }
    reactions.set(key, { _id: `${key}:reaction`, ...document });
    return Array.isArray(input) ? [document] : document;
  });
  t.mock.method(Like, "updateOne", async (filter, update) => {
    const reaction = [...reactions.values()].find(
      (row) =>
        row._id === filter._id &&
        (filter.reaction === undefined || row.reaction === filter.reaction)
    );
    if (reaction) Object.assign(reaction, update.$set);
    return { matchedCount: reaction ? 1 : 0 };
  });
  t.mock.method(Like, "deleteOne", async (filter) => {
    for (const [key, reaction] of reactions) {
      if (
        reaction._id === filter._id &&
        (filter.reaction === undefined ||
          (filter.reaction.$exists === false
            ? reaction.reaction === undefined
            : reaction.reaction === filter.reaction))
      ) {
        reactions.delete(key);
      }
    }
    return { deletedCount: 1 };
  });
  t.mock.method(Like, "aggregate", () => ({
    session() {
      return this;
    },
    async exec() {
      const totals = new Map();
      for (const row of reactions.values()) {
        const videoid = String(row.videoid);
        const reaction = row.reaction || "like";
        const key = `${videoid}:${reaction}`;
        totals.set(key, (totals.get(key) || 0) + 1);
      }
      return [...totals].map(([key, count]) => {
        const [videoid, reaction] = key.split(":");
        return { _id: { videoid, reaction }, count };
      });
    },
  }));

  return { reactions, counts };
};

const requestReaction = async (viewer, requestedReaction, body = {}) => {
  const response = makeResponse();
  await handlelike(
    {
      auth: { sub: viewer },
      params: { videoId },
      body: { ...body, reaction: requestedReaction },
    },
    response
  );
  return response;
};

test("reaction transitions implement Like, Dislike, toggle-off, and switching", () => {
  assert.deepEqual(getReactionTransition(null, "like"), {
    previousReaction: null,
    nextReaction: "like",
    likeDelta: 1,
    dislikeDelta: 0,
  });
  assert.deepEqual(getReactionTransition("like", "like"), {
    previousReaction: "like",
    nextReaction: null,
    likeDelta: -1,
    dislikeDelta: 0,
  });
  assert.deepEqual(getReactionTransition(null, "dislike"), {
    previousReaction: null,
    nextReaction: "dislike",
    likeDelta: 0,
    dislikeDelta: 1,
  });
  assert.deepEqual(getReactionTransition("dislike", "dislike"), {
    previousReaction: "dislike",
    nextReaction: null,
    likeDelta: 0,
    dislikeDelta: -1,
  });
  assert.deepEqual(getReactionTransition("like", "dislike"), {
    previousReaction: "like",
    nextReaction: "dislike",
    likeDelta: -1,
    dislikeDelta: 1,
  });
  assert.deepEqual(getReactionTransition("dislike", "like"), {
    previousReaction: "dislike",
    nextReaction: "like",
    likeDelta: 1,
    dislikeDelta: -1,
  });
});

test("reaction counts use deduplicated persisted reaction aggregates", async () => {
  let pipeline;
  const Reaction = {
    aggregate(stages) {
      pipeline = stages;
      return {
        async exec() {
          return [
            { _id: { videoid: videoId, reaction: "like" }, count: 3 },
            { _id: { videoid: videoId, reaction: "dislike" }, count: 1 },
          ];
        },
      };
    },
  };

  const counts = await getReactionCounts(Reaction, [videoId]);

  assert.deepEqual(counts.get(videoId), { Like: 3, Dislike: 1 });
  assert.ok(pipeline[0].$match.videoid.$in[0] instanceof mongoose.Types.ObjectId);
  assert.equal(String(pipeline[0].$match.videoid.$in[0]), videoId);
  assert.deepEqual(pipeline[1], { $sort: { updatedAt: -1, createdAt: -1, _id: 1 } });
  assert.deepEqual(pipeline[2].$group._id, { videoid: "$videoid", viewer: "$viewer" });
});

test("reaction writes atomically update counts and use the authenticated user", async (t) => {
  const { reactions, counts } = mockReactionDatabase(t);

  for (const [reaction, expected] of [
    ["like", { reaction: "like", likeCount: 1, dislikeCount: 0 }],
    ["like", { reaction: null, likeCount: 0, dislikeCount: 0 }],
    ["dislike", { reaction: "dislike", likeCount: 0, dislikeCount: 1 }],
    ["dislike", { reaction: null, likeCount: 0, dislikeCount: 0 }],
    ["like", { reaction: "like", likeCount: 1, dislikeCount: 0 }],
    ["dislike", { reaction: "dislike", likeCount: 0, dislikeCount: 1 }],
    ["like", { reaction: "like", likeCount: 1, dislikeCount: 0 }],
  ]) {
    const response = await requestReaction(userId, reaction, {
      userId: secondUserId,
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.reaction, expected.reaction);
    assert.equal(response.body.likeCount, expected.likeCount);
    assert.equal(response.body.dislikeCount, expected.dislikeCount);
    assert.equal(typeof response.body.likeCount, "number");
    assert.equal(typeof response.body.dislikeCount, "number");
  }

  assert.equal(reactions.size, 1);
  assert.equal([...reactions.values()][0].viewer, userId);
  assert.deepEqual(counts, { Like: 1, Dislike: 0 });
});

test("different users contribute independent reactions to the same video", async (t) => {
  const { reactions, counts } = mockReactionDatabase(t);

  await requestReaction(userId, "like");
  await requestReaction(secondUserId, "like");
  await requestReaction(secondUserId, "dislike");

  assert.equal(reactions.size, 2);
  assert.deepEqual(counts, { Like: 1, Dislike: 1 });
});

test("standalone MongoDB uses atomic compare-and-set and avoids duplicate rapid reactions", async (t) => {
  const { reactions, counts } = mockReactionDatabase(t, {
    transactionUnavailable: true,
  });

  const responses = await Promise.all([
    requestReaction(userId, "like"),
    requestReaction(userId, "like"),
  ]);

  assert.deepEqual(
    responses.map((response) => response.statusCode),
    [200, 200]
  );
  assert.equal(reactions.size, 0);
  assert.deepEqual(counts, { Like: 0, Dislike: 0 });
});

test("video listings restore the authenticated user's reaction state", async (t) => {
  const { getallvideo } = await import("../controllers/video.js");
  const Subscription = (await import("../Modals/Subscription.js")).default;
  const file = {
    _id: videoId,
    Like: 4,
    Dislike: 2,
    captions: [],
    toObject() {
      return { _id: videoId, Like: 4, Dislike: 2, filepath: "private.mp4" };
    },
  };
  t.mock.method(Subscription, "findOne", () => ({
    sort: async () => null,
  }));
  t.mock.method(Video, "find", () => ({
    select: async () => [file],
  }));
  t.mock.method(Like, "find", () => ({
    select() {
      return this;
    },
    async lean() {
      return [{ videoid: videoId, reaction: "dislike" }];
    },
  }));
  t.mock.method(Like, "aggregate", () => ({
    async exec() {
      return [
        { _id: { videoid: videoId, reaction: "like" }, count: 4 },
        { _id: { videoid: videoId, reaction: "dislike" }, count: 2 },
      ];
    },
  }));
  const response = makeResponse();

  await getallvideo({ auth: { sub: userId }, query: {} }, response);

  assert.equal(response.body[0].userReaction, "dislike");
  assert.equal(response.body[0].Like, 4);
  assert.equal(response.body[0].Dislike, 2);
  assert.equal("filepath" in response.body[0], false);
});

test("reaction collection has a unique user/video constraint", () => {
  const uniqueReactionIndex = Like.schema.indexes().find(
    ([keys, options]) =>
      keys.viewer === 1 && keys.videoid === 1 && options.unique === true
  );
  assert.ok(uniqueReactionIndex);
});

test("invalid reactions are rejected before starting a transaction", async (t) => {
  let started = false;
  t.mock.method(mongoose, "startSession", async () => {
    started = true;
    throw new Error("should not start");
  });
  const response = makeResponse();

  await handlelike(
    {
      auth: { sub: userId },
      params: { videoId },
      body: { reaction: "love" },
    },
    response
  );

  assert.equal(response.statusCode, 400);
  assert.equal(started, false);
});
