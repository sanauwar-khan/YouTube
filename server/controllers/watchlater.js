import watchlater from "../Modals/watchlater.js";
import { createMediaToken } from "../lib/mediaAccess.js";
import Subscription from "../Modals/Subscription.js";

export const handlewatchlater = async (req, res) => {
  const { userId } = req.body;
  const { videoId } = req.params;
  try {
    const exisitingwatchlater = await watchlater.findOne({
      viewer: userId,
      videoid: videoId,
    });
    if (exisitingwatchlater) {
      await watchlater.findByIdAndDelete(exisitingwatchlater._id);
      return res.status(200).json({ watchlater: false });
    } else {
      await watchlater.create({ viewer: userId, videoid: videoId });
      return res.status(200).json({ watchlater: true });
    }
  } catch (error) {
    console.error(" error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

export const getallwatchlater = async (req, res) => {
  const { userId } = req.params;
  try {
    const [watchlatervideo,subscription] = await Promise.all([watchlater
      .find({ viewer: userId })
      .populate({
        path: "videoid",
        model: "videofiles",
      })
      .exec(),Subscription.findOne({userId,status:"active",expiresAt:{$gt:new Date()}})]);
    const response=watchlatervideo.map((entry)=>{const item=entry.toObject();if(item.videoid&&(!item.videoid.isPremium||(subscription&&subscription.plan!=="Free"))){item.videoid.mediaUrl=`/video/media/${item.videoid._id}?token=${encodeURIComponent(createMediaToken({videoId:item.videoid._id,userId,scope:"watch"}))}`;}return item;});
    return res.status(200).json(response);
  } catch (error) {
    console.error(" error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};
