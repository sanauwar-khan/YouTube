import mongoose from "mongoose";

const reactionCountPipeline = (videoIds) => [
  { $match: { videoid: { $in: videoIds } } },
  { $sort: { updatedAt: -1, createdAt: -1, _id: 1 } },
  {
    $group: {
      _id: { videoid: "$videoid", viewer: "$viewer" },
      reaction: { $first: { $ifNull: ["$reaction", "like"] } },
    },
  },
  {
    $group: {
      _id: { videoid: "$_id.videoid", reaction: "$reaction" },
      count: { $sum: 1 },
    },
  },
];

export const getReactionCounts = async (Reaction, videoIds, session) => {
  const requestedIds = Array.isArray(videoIds) ? videoIds : [videoIds];
  if (requestedIds.length === 0) return new Map();

  // Mongoose does not cast values inside aggregation pipelines. Mutation routes
  // receive video IDs as strings, while `videoid` is stored as an ObjectId.
  const ids = requestedIds.map((id) =>
    id instanceof mongoose.Types.ObjectId
      ? id
      : new mongoose.Types.ObjectId(String(id))
  );

  let query = Reaction.aggregate(reactionCountPipeline(ids));
  if (session) query = query.session(session);
  const rows = await query.exec();
  const counts = new Map();

  for (const row of rows) {
    const videoId = String(row._id.videoid);
    const count = counts.get(videoId) || { Like: 0, Dislike: 0 };
    if (row._id.reaction === "dislike") count.Dislike = row.count;
    else count.Like = row.count;
    counts.set(videoId, count);
  }

  return counts;
};
