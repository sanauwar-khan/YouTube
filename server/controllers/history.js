import video from "../Modals/video.js";
import history from "../Modals/history.js";
import { createMediaToken } from "../lib/mediaAccess.js";
import Subscription from "../Modals/Subscription.js";
import mongoose from "mongoose";

export const handlehistory = async (req, res) => {
  const { userId } = req.body;
  const { videoId } = req.params;
  if (!mongoose.isObjectIdOrHexString(videoId)) return res.status(400).json({ message: "Invalid video ID" });
  let entry;
  try {
    if (!await video.exists({ _id: videoId })) return res.status(404).json({ message: "Video not found" });
    entry = await history.create({ viewer: userId, videoid: videoId });
    let viewCounted = false;
    if (!req.viewAlreadyCounted) {
      const updated = await video.findByIdAndUpdate(videoId, { $inc: { views: 1 } });
      if (!updated) {
        await entry.deleteOne();
        req.releaseViewClaim?.();
        return res.status(404).json({ message: "Video not found" });
      }
      viewCounted = true;
    }
    return res.status(200).json({ history: true, viewCounted });
  } catch (error) {
    if (entry) await entry.deleteOne().catch(() => {});
    req.releaseViewClaim?.();
    console.error(" error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};
export const handleview = async (req, res) => {
  const { videoId } = req.params;
  if (!mongoose.isObjectIdOrHexString(videoId)) return res.status(400).json({ message: "Invalid video ID" });
  if (req.viewAlreadyCounted) return res.status(200).json({ viewed: false, duplicate: true });
  try {
    const updated = await video.findByIdAndUpdate(videoId, { $inc: { views: 1 } });
    if (!updated) {
      req.releaseViewClaim?.();
      return res.status(404).json({ message: "Video not found" });
    }
    return res.status(200).json({ viewed: true });
  } catch (error) {
    req.releaseViewClaim?.();
    console.error(" error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};
export const getallhistoryVideo = async (req, res) => {
  const { userId } = req.params;
  try {
    const [historyvideo,subscription] = await Promise.all([history
      .find({ viewer: userId })
      .populate({
        path: "videoid",
        model: "videofiles",
      })
      .exec(),Subscription.findOne({userId,status:"active",expiresAt:{$gt:new Date()}})]);
    const response=historyvideo.map((entry)=>{const item=entry.toObject();if(item.videoid&&(!item.videoid.isPremium||(subscription&&subscription.plan!=="Free"))){item.videoid.mediaUrl=`/video/media/${item.videoid._id}?token=${encodeURIComponent(createMediaToken({videoId:item.videoid._id,userId,scope:"watch"}))}`;}return item;});
    return res.status(200).json(response);
  } catch (error) {
    console.error(" error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};
