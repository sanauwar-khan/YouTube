import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  createSafeVideoStorageFilename,
  hasVideoMagicBytes,
  hasWebVttSignature,
  isVideoUploadSizeAllowed,
  isWebVttUpload,
  MAX_VIDEO_UPLOAD_BYTES,
  sanitizeUploadDisplayFilename,
  validateReceivedVideo,
  validateVideoUpload,
} from "../lib/uploadValidation.js";
import { access } from "node:fs/promises";
import { readdir } from "node:fs/promises";
import { Readable } from "node:stream";
import { createVideoUploadMiddleware } from "../filehelper/filehelper.js";

const signatures = {
  ".mp4": (() => { const b=Buffer.alloc(16);b.writeUInt32BE(16,0);b.write("ftyp",4);b.write("isom",8);return b; })(),
  ".mov": (() => { const b=Buffer.alloc(16);b.writeUInt32BE(16,0);b.write("ftyp",4);b.write("qt  ",8);return b; })(),
  ".webm": Buffer.from([0x1a,0x45,0xdf,0xa3,0x87,0x42,0x82,0x84,0x77,0x65,0x62,0x6d]),
  ".avi": Buffer.from("RIFF\x04\x00\x00\x00AVI ", "binary"),
};
const mimes = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".avi": "video/x-msvideo" };

const multipartRequest = ({ filename, mime, content }) => {
  const boundary = "yourtube-test-boundary";
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const request = Readable.from([body]);
  request.headers = { "content-type": `multipart/form-data; boundary=${boundary}`, "content-length": String(body.length) };
  request.method = "POST";
  return request;
};

test("valid MP4, WebM, QuickTime MOV, and AVI signatures are accepted", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "yourtube-upload-valid-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [extension, content] of Object.entries(signatures)) {
    const filePath = path.join(directory, `fixture${extension}`);
    await writeFile(filePath, content);
    assert.equal(hasVideoMagicBytes(extension, content), true, `${extension} magic bytes`);
    assert.equal(await validateVideoUpload({ path: filePath, originalname: `fixture${extension}`, mimetype: mimes[extension], size: content.length }), true, `${extension} upload`);
  }
});

test("unsupported and mismatched signatures are rejected", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "yourtube-upload-invalid-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, "not-a-video.mp4");
  await writeFile(filePath, Buffer.from("this is not an MP4 file"));
  assert.equal(await validateVideoUpload({ path: filePath, originalname: "not-a-video.mp4", mimetype: "video/mp4", size: 23 }), false);
  assert.equal(hasVideoMagicBytes(".mp4", signatures[".mov"]), false);
});

test("extension and MIME mismatches are rejected", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "yourtube-upload-mismatch-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, "clip.mp4");
  await writeFile(filePath, signatures[".mp4"]);
  assert.equal(await validateVideoUpload({ path: filePath, originalname: "clip.webm", mimetype: "video/mp4", size: 16 }), false);
  assert.equal(await validateVideoUpload({ path: filePath, originalname: "clip.mp4", mimetype: "video/webm", size: 16 }), false);
});

test("the 100 MB upload ceiling rejects oversized uploads and permits its boundary", () => {
  assert.equal(MAX_VIDEO_UPLOAD_BYTES, 100 * 1024 * 1024);
  assert.equal(isVideoUploadSizeAllowed(MAX_VIDEO_UPLOAD_BYTES), true);
  assert.equal(isVideoUploadSizeAllowed(MAX_VIDEO_UPLOAD_BYTES + 1), false);
  assert.equal(isVideoUploadSizeAllowed(-1), false);
});

test("malicious client filenames never become storage paths", () => {
  const storageName = createSafeVideoStorageFilename("video/mp4");
  assert.match(storageName, /^[0-9a-f-]{36}\.mp4$/i);
  assert.equal(path.basename(storageName), storageName);
  assert.equal(sanitizeUploadDisplayFilename("../../escape.mp4"), "escape.mp4");
  assert.equal(sanitizeUploadDisplayFilename("..\\..\\escape.mp4"), "escape.mp4");
});

test("Multer stores malicious client filenames under a generated safe path", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "yourtube-upload-name-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const request = multipartRequest({ filename: "../../escape.mp4", mime: "video/mp4", content: signatures[".mp4"] });
  await new Promise((resolve, reject) => {
    createVideoUploadMiddleware({ directory }).single("file")(request, {}, (error) => {
      if (error) return reject(error);
      resolve();
    });
  });
  assert.match(request.file.filename, /^[0-9a-f-]{36}\.mp4$/i);
  assert.equal(path.dirname(request.file.path), directory);
  assert.equal((await readdir(directory)).length, 1);
});

test("Multer rejects an oversized file and removes its partial temporary file", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "yourtube-upload-size-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const request = multipartRequest({ filename: "large.mp4", mime: "video/mp4", content: Buffer.alloc(64, 1) });
  const error = await new Promise((resolve) => {
    createVideoUploadMiddleware({ directory, fileSize: 32 }).single("file")(request, {}, resolve);
  });
  assert.equal(error?.code, "LIMIT_FILE_SIZE");
  assert.deepEqual(await readdir(directory), []);
});

test("WebVTT upload requires a real WEBVTT header, including optional UTF-8 BOM", () => {
  const good=Buffer.from("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nCaption");
  assert.equal(hasWebVttSignature(good), true);
  assert.equal(hasWebVttSignature(Buffer.from("\uFEFFWEBVTT\r\n")), true);
  assert.equal(isWebVttUpload({originalname:"captions.vtt",mimetype:"text/vtt",buffer:good}),true);
  assert.equal(isWebVttUpload({originalname:"captions.txt",mimetype:"text/vtt",buffer:good}),false);
  assert.equal(isWebVttUpload({originalname:"captions.vtt",mimetype:"text/plain",buffer:good}),false);
  assert.equal(isWebVttUpload({originalname:"captions.vtt",mimetype:"text/vtt",buffer:Buffer.from("not a subtitle")}),false);
});

test("failed signature validation removes the stored temporary upload", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "yourtube-upload-cleanup-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, "invalid.mp4");
  await writeFile(filePath, Buffer.from("invalid"));
  let status;
  let response;
  let calledNext = false;
  await validateReceivedVideo(
    { file: { path: filePath, originalname: "invalid.mp4", mimetype: "video/mp4", size: 7 } },
    { status(value) { status=value; return this; }, json(value) { response=value; return this; } },
    () => { calledNext=true; },
  );
  await assert.rejects(access(filePath));
  assert.equal(status, 400);
  assert.match(response.message, /contents must match/);
  assert.equal(calledNext, false);
});
