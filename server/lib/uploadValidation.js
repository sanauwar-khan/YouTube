import { randomUUID } from "node:crypto";
import { open, unlink } from "node:fs/promises";
import path from "node:path";

export const MAX_VIDEO_UPLOAD_BYTES = 100 * 1024 * 1024;

export const VIDEO_FORMATS = Object.freeze({
  ".mp4": { mime: "video/mp4", storageExtension: ".mp4" },
  ".webm": { mime: "video/webm", storageExtension: ".webm" },
  ".mov": { mime: "video/quicktime", storageExtension: ".mov" },
  ".avi": { mime: "video/x-msvideo", storageExtension: ".avi" },
});

const MP4_BRANDS = new Set([
  "isom", "iso2", "iso3", "iso4", "iso5", "iso6", "isoM", "mp41", "mp42",
  "avc1", "M4V ", "M4VH", "M4VP", "MSNV", "dash", "cmfc", "cmfs",
]);

export const isVideoUploadSizeAllowed = (size) =>
  Number.isSafeInteger(size) && size >= 0 && size <= MAX_VIDEO_UPLOAD_BYTES;

export const createSafeVideoStorageFilename = (mimeType) => {
  const format = Object.values(VIDEO_FORMATS).find((entry) => entry.mime === mimeType);
  return `${randomUUID()}${format?.storageExtension || ".bin"}`;
};

export const sanitizeUploadDisplayFilename = (filename) => {
  const basename = path.posix.basename(String(filename || "").replace(/\\/g, "/"));
  const safe = basename.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255);
  return safe || "video";
};

const isWebm = (header) => {
  if (header.length < 8 || !header.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return false;
  for (let i = 4; i + 7 <= header.length; i += 1) {
    if (header[i] !== 0x42 || header[i + 1] !== 0x82) continue;
    const sizeMarker = header[i + 2];
    let sizeLength = 1;
    let marker = 0x80;
    while (sizeLength <= 8 && !(sizeMarker & marker)) {
      marker >>= 1;
      sizeLength += 1;
    }
    if (sizeLength > 8 || sizeLength !== 1 || sizeMarker !== 0x84) continue;
    if (header.subarray(i + 3, i + 7).toString("ascii") === "webm") return true;
  }
  return false;
};

export const hasVideoMagicBytes = (extension, header) => {
  if (!Buffer.isBuffer(header)) return false;
  if (extension === ".mp4" || extension === ".mov") {
    if (header.length < 16 || header.toString("ascii", 4, 8) !== "ftyp") return false;
    const brand = header.toString("ascii", 8, 12);
    return extension === ".mov" ? brand === "qt  " : MP4_BRANDS.has(brand);
  }
  if (extension === ".webm") return isWebm(header);
  if (extension === ".avi") {
    return header.length >= 12 && header.toString("ascii", 0, 4) === "RIFF" && header.toString("ascii", 8, 12) === "AVI ";
  }
  return false;
};

export const hasWebVttSignature = (content) => {
  if (!Buffer.isBuffer(content)) return false;
  const text = content.toString("utf8").replace(/^\uFEFF/, "");
  return /^WEBVTT(?:[ \t].*)?(?:\r?\n|$)/.test(text);
};

export const isWebVttUpload = (file) =>
  Boolean(file && String(file.originalname || "").toLowerCase().endsWith(".vtt") && file.mimetype === "text/vtt" && hasWebVttSignature(file.buffer));

export const validateVideoUpload = async (file) => {
  if (!file || !isVideoUploadSizeAllowed(file.size)) return false;
  const normalizedOriginalName = String(file.originalname || "").replace(/\\/g, "/");
  const extension = path.posix.extname(normalizedOriginalName).toLowerCase();
  const format = VIDEO_FORMATS[extension];
  if (!format || file.mimetype !== format.mime || !file.path) return false;

  let handle;
  try {
    handle = await open(file.path, "r");
    const header = Buffer.alloc(64 * 1024);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    return hasVideoMagicBytes(extension, header.subarray(0, bytesRead));
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => {});
  }
};

export const validateReceivedVideo = async (req, res, next) => {
  if (!req.file) return next();
  if (await validateVideoUpload(req.file)) return next();
  await unlink(req.file.path).catch(() => {});
  return res.status(400).json({ message: "Video extension, MIME type, and file contents must match a supported format" });
};
