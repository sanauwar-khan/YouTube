import test from "node:test";
import assert from "node:assert/strict";
import { getMentionQuery, insertMention, normalizeMentionHandle } from "../src/lib/commentMentionUtils.mjs";

test("mention query is recognized at the caret for Latin and Unicode input", () => {
  assert.equal(getMentionQuery("Hello @ali", 10), "ali");
  const hindi = "नमस्ते @का";
  assert.equal(getMentionQuery(hindi, hindi.length), "का");
  assert.equal(getMentionQuery("@ali world", 10), null);
});

test("mention selection replaces only the active token and returns caret location", () => {
  assert.deepEqual(insertMention("Hi @ali there", 7, "alice"), { value: "Hi @alice there", caret: 9 });
});

test("mention handles normalize display names without losing Unicode letters", () => {
  assert.equal(normalizeMentionHandle(" A User! "), "auser");
  assert.equal(normalizeMentionHandle("हिन्दी User"), "हिन्दीuser");
});
