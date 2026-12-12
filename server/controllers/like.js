import mongoose from "mongoose";
import video from "../Modals/video.js";
import like from "../Modals/like.js";
import { createMediaToken } from "../lib/mediaAccess.js";
import Subscription from "../Modals/Subscription.js";
import { getReactionTransition } from "../lib/reactionTransition.js";
import { getReactionCounts } from "../lib/reactionCounts.js";

const isTransactionUnavailable = (error) =>
  error.code === 20 ||
  error.codeName === "IllegalOperation" ||
  error.codeName === "OperationNotSupportedInTransaction" ||
  /Transaction numbers are only allowed/.test(error.message || "");

const reactionResponse = (reaction, counts) => ({
  reaction,
  likeCount: Number(counts.Like) || 0,
  dislikeCount: Number(counts.Dislike) || 0,
});

const applyStandaloneReaction = async (userId, videoId, requestedReaction) => {
  const videoExists = await video
    .findById(videoId)
    .select("_id")
    .lean();
  if (!videoExists) {
    const error = new Error("Video not found");
    error.status = 404;
    throw error;
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await like.findOne({ viewer: userId, videoid: videoId }).lean();
    const currentReaction = current ? current.reaction || "like" : null;
    const transition = getReactionTransition(currentReaction, requestedReaction);
    let changed = false;

    if (current) {
      const currentFilter = { _id: current._id };
      currentFilter.reaction =
        current.reaction === undefined
          ? { $exists: false }
          : current.reaction;
      if (transition.nextReaction === null) {
        const result = await like.deleteOne(currentFilter);
        changed = result.deletedCount === 1;
      } else {
        const result = await like.updateOne(currentFilter, {
          $set: {
            reaction: transition.nextReaction,
            likedon: new Date(),
          },
        });
        changed = result.modifiedCount === 1;
      }
    } else {
      try {
        await like.create({
          viewer: userId,
          videoid: videoId,
          reaction: transition.nextReaction,
        });
        changed = true;
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
    }

    if (!changed) continue;

    const countDelta = {};
    if (transition.likeDelta) countDelta.Like = transition.likeDelta;
    if (transition.dislikeDelta) countDelta.Dislike = transition.dislikeDelta;
    await video.updateOne({ _id: videoId }, { $inc: countDelta });
    const counts = (await getReactionCounts(like, [videoId])).get(String(videoId)) || {
      Like: 0,
      Dislike: 0,
    };
    return reactionResponse(transition.nextReaction, counts);
  }

  const error = new Error("Reaction changed too many times; retry the request");
  error.status = 409;
  throw error;
};

export const handlelike = async (req, res) => {
  const { videoId } = req.params;
  const requestedReaction = req.body?.reaction;
  const userId = req.auth?.sub;

  if (!mongoose.isValidObjectId(videoId)) {
    return res.status(400).json({ message: "Invalid video ID" });
  }
  if (!mongoose.isValidObjectId(userId)) {
    return res.status(401).json({ message: "Authentication required" });
  }
  if (!["like", "dislike"].includes(requestedReaction)) {
    return res.status(400).json({ message: "Reaction must be like or dislike" });
  }

  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const session = await mongoose.startSession();
      try {
        let response;
        await session.withTransaction(async () => {
          const videoExists = await video
            .findById(videoId)
            .select("_id")
            .session(session)
            .lean();
          if (!videoExists) {
            const error = new Error("Video not found");
            error.status = 404;
            throw error;
          }

          const current = await like
            .findOne({ viewer: userId, videoid: videoId })
            .session(session)
            .lean();
          const currentReaction = current ? current.reaction || "like" : null;
          const transition = getReactionTransition(
            currentReaction,
            requestedReaction
          );

          if (current && transition.nextReaction === null) {
            await like.deleteOne({ _id: current._id }, { session });
          } else if (current) {
            await like.updateOne(
              { _id: current._id },
              {
                $set: {
                  reaction: transition.nextReaction,
                  likedon: new Date(),
                },
              },
              { session }
            );
          } else {
            await like.create(
              [
                {
                  viewer: userId,
                  videoid: videoId,
                  reaction: transition.nextReaction,
                },
              ],
              { session }
            );
          }

          const countDelta = {};
          if (transition.likeDelta) countDelta.Like = transition.likeDelta;
          if (transition.dislikeDelta) {
            countDelta.Dislike = transition.dislikeDelta;
          }
          if (Object.keys(countDelta).length) {
            await video.updateOne(
              { _id: videoId },
              { $inc: countDelta },
              { session }
            );
          }

          const counts = (await getReactionCounts(like, [videoId], session)).get(
            String(videoId)
          ) || { Like: 0, Dislike: 0 };
          response = reactionResponse(transition.nextReaction, counts);
        });
        return res.status(200).json(response);
      } catch (error) {
        if (error.code === 11000 && attempt < 2) continue;
        throw error;
      } finally {
        await session.endSession();
      }
    }
  } catch (error) {
    if (error.status === 404) {
      return res.status(404).json({ message: error.message });
    }
    if (isTransactionUnavailable(error)) {
      try {
        const response = await applyStandaloneReaction(
          userId,
          videoId,
          requestedReaction
        );
        return res.status(200).json(response);
      } catch (fallbackError) {
        if ([404, 409].includes(fallbackError.status)) {
          return res
            .status(fallbackError.status)
            .json({ message: fallbackError.message });
        }
        console.error("Like or Dislike update failed:", fallbackError);
        return res
          .status(500)
          .json({ message: "Unable to update your reaction" });
      }
    }
    console.error("Like or Dislike update failed:", error);
    return res.status(500).json({ message: "Unable to update your reaction" });
  }
};

export const getallLikedVideo = async (req, res) => {
  const userId = req.auth.sub;
  try {
    const [likevideo,subscription] = await Promise.all([like
      .find({ viewer: userId, reaction: "like" })
      .populate({
        path: "videoid",
        model: "videofiles",
      })
      .exec(),Subscription.findOne({userId,status:"active",expiresAt:{$gt:new Date()}})]);
    const response=likevideo.map((entry)=>{const item=entry.toObject();if(item.videoid&&(!item.videoid.isPremium||(subscription&&subscription.plan!=="Free"))){item.videoid.mediaUrl=`/video/media/${item.videoid._id}?token=${encodeURIComponent(createMediaToken({videoId:item.videoid._id,userId,scope:"watch"}))}`;}return item;});
    return res.status(200).json(response);
  } catch (error) {
    console.error(" error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};
