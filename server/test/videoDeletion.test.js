import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile, access, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const { deleteVideo } = await import("../controllers/video.js");
const Video = (await import("../Modals/video.js")).default;
const videoRoutes = (await import("../routes/video.js")).default;

const ownerId = "64b000000000000000000001";
const otherUserId = "64b000000000000000000004";
const videoId = "64b000000000000000000002";
const uploadsDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "uploads");

const makeResponse = () => ({
  statusCode: 200,
  body: undefined,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const mockVideo = (t, item) => {
  let selectedFields;
  t.mock.method(Video, "findById", (id) => {
    assert.equal(String(id), videoId);
    return {
      select(fields) {
        selectedFields = fields;
        return Promise.resolve(item);
      },
    };
  });
  return () => selectedFields;
};

test("video owner can delete their video and its stored media file", async (t) => {
  await mkdir(uploadsDirectory, { recursive: true });
  const filename = `test-delete-${randomUUID()}.mp4`;
  const filePath = path.join(uploadsDirectory, filename);
  await writeFile(filePath, "temporary test media");
  t.after(() => rm(filePath, { force: true }));

  let deleteCalls = 0;
  const selectedFields = mockVideo(t, {
    _id: videoId,
    uploader: ownerId,
    filepath: filename,
    async deleteOne() { deleteCalls += 1; },
  });
  const response = makeResponse();

  await deleteVideo({ auth: { sub: ownerId, admin: false }, params: { videoId } }, response);

  assert.equal(selectedFields(), "+filepath uploader");
  assert.equal(deleteCalls, 1);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { success: true, videoId, cleanupWarning: false });
  await assert.rejects(access(filePath));
});

test("another authenticated user cannot delete the video", async (t) => {
  let deleteCalls = 0;
  mockVideo(t, {
    _id: videoId,
    uploader: ownerId,
    filepath: "not-deleted.mp4",
    async deleteOne() { deleteCalls += 1; },
  });
  const response = makeResponse();

  await deleteVideo({ auth: { sub: otherUserId, admin: false }, params: { videoId } }, response);

  assert.equal(response.statusCode, 403);
  assert.equal(deleteCalls, 0);
});

test("an authenticated administrator can delete a video", async (t) => {
  let deleteCalls = 0;
  mockVideo(t, {
    _id: videoId,
    uploader: ownerId,
    filepath: "not-present.mp4",
    async deleteOne() { deleteCalls += 1; },
  });
  const response = makeResponse();

  await deleteVideo({ auth: { sub: otherUserId, admin: true }, params: { videoId } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(deleteCalls, 1);
});

test("missing media files do not prevent video deletion", async (t) => {
  let deleteCalls = 0;
  mockVideo(t, {
    _id: videoId,
    uploader: ownerId,
    filepath: `missing-${randomUUID()}.mp4`,
    async deleteOne() { deleteCalls += 1; },
  });
  const response = makeResponse();

  await deleteVideo({ auth: { sub: ownerId, admin: false }, params: { videoId } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.cleanupWarning, false);
  assert.equal(deleteCalls, 1);
});

test("unauthenticated requests are rejected by the video delete route", async () => {
  const deleteRoute = videoRoutes.stack.find(
    (layer) => layer.route?.path === "/:videoId" && layer.route.methods.delete
  )?.route;
  assert.ok(deleteRoute, "DELETE /:videoId route is registered");
  assert.equal(deleteRoute.stack.length, 2, "authentication middleware runs before the controller");

  const response = makeResponse();
  let controllerReached = false;
  await deleteRoute.stack[0].handle(
    { get: () => undefined, headers: {} },
    response,
    () => { controllerReached = true; }
  );

  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.body, { message: "Authentication required" });
  assert.equal(controllerReached, false);
});
