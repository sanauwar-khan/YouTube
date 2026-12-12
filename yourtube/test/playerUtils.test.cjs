const test = require("node:test");
const assert = require("node:assert/strict");
const { getPreviewTargetTime } = require("../src/lib/playerUtils.js");

test("timeline preview seeks within the duration and clamps outside the range", () => {
  assert.equal(getPreviewTargetTime(150, 100, 100, 200), 100);
  assert.equal(getPreviewTargetTime(50, 100, 100, 200), 0);
  assert.equal(getPreviewTargetTime(250, 100, 100, 200), 200);
});

test("timeline preview rejects invalid geometry and duration", () => {
  assert.equal(getPreviewTargetTime(100, 100, 0, 200), null);
  assert.equal(getPreviewTargetTime(100, 100, 100, 0), null);
  assert.equal(getPreviewTargetTime(Number.NaN, 100, 100, 200), null);
});
