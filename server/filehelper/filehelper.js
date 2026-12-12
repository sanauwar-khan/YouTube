"use strict";
import multer from "multer";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createSafeVideoStorageFilename, MAX_VIDEO_UPLOAD_BYTES, VIDEO_FORMATS } from "../lib/uploadValidation.js";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDirectory = path.resolve(__dirname, "..", "uploads");
fs.mkdirSync(uploadDirectory, { recursive: true });
export const createVideoUploadMiddleware = ({ directory = uploadDirectory, fileSize = MAX_VIDEO_UPLOAD_BYTES } = {}) => {
  fs.mkdirSync(directory, { recursive: true });
  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, directory),
    filename: (req, file, cb) => cb(null, createSafeVideoStorageFilename(file.mimetype)),
  });
  const filefilter = (req, file, cb) => {
    if (Object.values(VIDEO_FORMATS).some((format) => format.mime === file.mimetype)) cb(null, true);
    else cb(new Error("Only MP4, WebM, MOV or AVI video files are allowed"));
  };
  return multer({ storage, fileFilter: filefilter, limits: { fileSize } });
};

const upload = createVideoUploadMiddleware();
export default upload;
