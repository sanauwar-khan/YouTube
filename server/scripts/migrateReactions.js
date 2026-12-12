import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Like from "../Modals/like.js";
import Video from "../Modals/video.js";
import { getMongoConnectionOptions } from "../lib/mongoConfig.js";

const serverDirectory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
dotenv.config({ path: path.join(serverDirectory, ".env") });

const migrate = async () => {
  if (!process.env.DB_URL) {
    throw new Error("DB_URL is required to migrate reactions");
  }
  await mongoose.connect(process.env.DB_URL, getMongoConnectionOptions(process.env));

  const duplicateGroups = await Like.aggregate([
    { $sort: { updatedAt: -1, createdAt: -1, _id: 1 } },
    {
      $group: {
        _id: { viewer: "$viewer", videoid: "$videoid" },
        ids: { $push: "$_id" },
      },
    },
    { $match: { $expr: { $gt: [{ $size: "$ids" }, 1] } } },
  ]);
  const duplicateIds = duplicateGroups.flatMap((group) => group.ids.slice(1));
  if (duplicateIds.length) {
    await Like.deleteMany({ _id: { $in: duplicateIds } });
  }

  await Like.updateMany(
    { reaction: { $exists: false } },
    { $set: { reaction: "like" } }
  );
  const reactionCounts = await Like.aggregate([
    {
      $group: {
        _id: {
          videoid: "$videoid",
          reaction: { $ifNull: ["$reaction", "like"] },
        },
        count: { $sum: 1 },
      },
    },
  ]);
  const countsByVideo = new Map();
  for (const { _id, count } of reactionCounts) {
    const counts = countsByVideo.get(String(_id.videoid)) || {
      Like: 0,
      Dislike: 0,
    };
    counts[_id.reaction === "dislike" ? "Dislike" : "Like"] = count;
    countsByVideo.set(String(_id.videoid), counts);
  }

  const videoIds = await Video.distinct("_id");
  const countUpdates = videoIds.map((videoid) => ({
    updateOne: {
      filter: { _id: new mongoose.Types.ObjectId(videoid) },
      update: {
        $set: countsByVideo.get(String(videoid)) || { Like: 0, Dislike: 0 },
      },
    },
  }));
  if (countUpdates.length) await Video.bulkWrite(countUpdates);

  await Like.collection.createIndex(
    { viewer: 1, videoid: 1 },
    { unique: true, name: "viewer_video_unique" }
  );
  await Like.collection.createIndex({ videoid: 1, reaction: 1 });
  await Like.collection.createIndex({ viewer: 1, reaction: 1 });

  console.log(
    `Reaction migration complete. Removed ${duplicateIds.length} duplicate records.`
  );
};

try {
  await migrate();
} catch (error) {
  console.error("Reaction migration failed:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
