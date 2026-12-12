import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "node:path";
import { fileURLToPath } from "node:url";
import CommentAbuseWindow from "../Modals/CommentAbuseWindow.js";
import User from "../Modals/Auth.js";
import { getMongoConnectionOptions } from "../lib/mongoConfig.js";
import { createUsername } from "../lib/usernames.js";

const serverDirectory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
dotenv.config({ path: path.join(serverDirectory, ".env") });

if (!process.env.DB_URL) throw new Error("DB_URL is required to create comment safety indexes");
try {
  await mongoose.connect(process.env.DB_URL, getMongoConnectionOptions(process.env));
  const cursor = User.find({ $or: [{ username: { $exists: false } }, { username: null }, { username: "" }] }).select("_id name channelname email").lean().cursor();
  let operations = [];
  for await (const user of cursor) {
    operations.push({ updateOne: { filter: { _id: user._id, $or: [{ username: { $exists: false } }, { username: null }, { username: "" }] }, update: { $set: { username: createUsername(user.channelname || user.name, user._id) } } } });
    if (operations.length >= 500) { await User.bulkWrite(operations, { ordered: false }); operations = []; }
  }
  if (operations.length) await User.bulkWrite(operations, { ordered: false });
  await User.collection.createIndex({ username: 1 }, { unique: true, sparse: true, name: "username_unique" });
  await CommentAbuseWindow.collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "comment_abuse_expiry" });
  console.log("Comment safety migration complete. It only backfilled missing usernames and created indexes; existing comment and user fields were preserved.");
} finally {
  await mongoose.disconnect();
}
