import { unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import video from "../Modals/video.js";
import Subscription from "../Modals/Subscription.js";
import { createMediaToken } from "../lib/mediaAccess.js";
import User from "../Modals/Auth.js";
import VideoPreference from "../Modals/VideoPreference.js";
import Like from "../Modals/like.js";
import { getReactionCounts } from "../lib/reactionCounts.js";
import { sanitizeUploadDisplayFilename, hasWebVttSignature } from "../lib/uploadValidation.js";

const uploadsDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "uploads");

export const uploadvideo = async (req, res) => {
  if (req.file === undefined) {
    return res.status(400).json({ message: "Please upload a supported video file" });
  } else {
    const cleanupUpload=async()=>{try{await unlink(req.file.path);}catch(error){if(error.code!=="ENOENT")console.error("Could not remove rejected upload:",error.message);}};
    try {
      if (!req.body.videotitle?.trim() || !req.body.videochanel?.trim()) {
        await cleanupUpload();
        return res.status(400).json({ message: "Video title and channel are required" });
      }
      const owner = await User.findById(req.auth.sub);
      if (!owner) {await cleanupUpload();return res.status(401).json({ message: "Account is unavailable" });}
      if (owner.channelname && req.body.videochanel?.trim() !== owner.channelname) {
        await cleanupUpload();
        return res.status(403).json({ message: "Upload channel does not match your account" });
      }
      const file = new video({
        videotitle: req.body.videotitle.trim().slice(0, 150),
        filename: sanitizeUploadDisplayFilename(req.file.originalname),
        filepath: req.file.filename,
        filetype: req.file.mimetype,
        filesize: req.file.size,
        videochanel: owner.channelname || req.body.videochanel.trim(),
        uploader: String(owner._id),
        description: String(req.body.description || "").trim().slice(0, 5000),
        isPremium: req.body.isPremium === "true",
      });
      await file.save();
      return res.status(201).json({success:true,videoId:file._id,message:"Video uploaded successfully"});
    } catch (error) {
      await cleanupUpload();
      console.error(" error:", error);
      return res.status(500).json({ message: "Something went wrong" });
    }
  }
};
export const getallvideo = async (req, res) => {
  try {
    const userId=req.auth?.sub;
    const subscription=userId?await Subscription.findOne({userId,status:"active",expiresAt:{$gt:new Date()}}).sort({createdAt:-1}):null;
    const canViewPremium=!!subscription&&subscription.plan!=="Free";
    const filter=canViewPremium?{}:{isPremium:{$ne:true}};
    if(userId&&req.query.excludeNotInterested==="true"){
      const excludedVideoIds=await VideoPreference.distinct("videoId",{userId,notInterested:true});
      if(excludedVideoIds.length)filter._id={$nin:excludedVideoIds};
    }
    const [files, userReactions] = await Promise.all([
      video.find(filter).select("+filepath +captions.content"),
      userId
        ? Like.find({ viewer: userId }).select("videoid reaction").lean()
        : Promise.resolve([]),
    ]);
    const reactionsByVideo = new Map(
      userReactions.map((reaction) => [
        String(reaction.videoid),
        reaction.reaction === "dislike" ? "dislike" : "like",
      ])
    );
    const reactionCounts = await getReactionCounts(
      Like,
      files.map((item) => item._id)
    );
    const response=files.map((item)=>{
      const record=item.toObject();
      const mediaToken=createMediaToken({videoId:item._id,userId,scope:"watch"});
      delete record.filepath;
      record.userReaction=reactionsByVideo.get(String(item._id))||null;
      const counts = reactionCounts.get(String(item._id)) || { Like: 0, Dislike: 0 };
      record.Like = counts.Like;
      record.Dislike = counts.Dislike;
      record.captions=(item.captions||[]).map((caption)=>({
        _id:caption._id,
        label:caption.label,
        language:caption.language,
        src:`/video/media/${item._id}?token=${encodeURIComponent(createMediaToken({videoId:item._id,userId,scope:"caption",captionId:caption._id}))}`,
      }));
      return {...record,mediaUrl:`/video/media/${item._id}?token=${encodeURIComponent(mediaToken)}`};
    });
    return res.status(200).json(response);
  } catch (error) {
    console.error(" error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

export const deleteVideo = async (req, res) => {
  try {
    const { videoId } = req.params;
    if (!mongoose.isValidObjectId(videoId)) {
      return res.status(400).json({ message: "Invalid video" });
    }

    const item = await video.findById(videoId).select("+filepath uploader");
    if (!item) return res.status(404).json({ message: "Video not found" });
    if (String(item.uploader) !== String(req.auth.sub) && req.auth.admin !== true) {
      return res.status(403).json({ message: "Only the video owner or an administrator can delete this video" });
    }

    const filePath = path.resolve(uploadsDirectory, path.basename(String(item.filepath || "")));
    if (!filePath.startsWith(`${uploadsDirectory}${path.sep}`)) {
      return res.status(500).json({ message: "Video storage path is invalid" });
    }

    await item.deleteOne();
    let cleanupWarning = false;
    try {
      await unlink(filePath);
    } catch (error) {
      if (error.code !== "ENOENT") {
        cleanupWarning = true;
        console.error("Video was deleted, but its media file could not be removed:", error.message);
      }
    }

    return res.status(200).json({ success: true, videoId: String(item._id), cleanupWarning });
  } catch (error) {
    console.error("Video deletion failed:", error);
    return res.status(500).json({ message: "Unable to delete video" });
  }
};

export const uploadCaption = async (req, res) => {
  try {
    const videoId=req.params.videoId;
    const caption=req.file?.buffer?.toString("utf8");
    const language=String(req.body.language||"").trim();
    const label=String(req.body.label||language).trim();
    if(!req.file||!caption)return res.status(400).json({message:"A WebVTT subtitle file is required"});
    if(!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(language)||!label||label.length>100)
      return res.status(400).json({message:"Provide a valid subtitle label and language code"});
    if(!hasWebVttSignature(req.file.buffer)||caption.length>2*1024*1024)
      return res.status(400).json({message:"Invalid WebVTT file or subtitle file is too large"});
    const item=await video.findById(videoId).select("+captions.content");
    if(!item)return res.status(404).json({message:"Video not found"});
    if(String(item.uploader)!==String(req.auth.sub))return res.status(403).json({message:"Only the video owner can add subtitles"});
    if(item.captions.length>=16)return res.status(409).json({message:"This video already has the maximum number of subtitle tracks"});
    item.captions.push({label,language,content:caption});
    await item.save();
    res.status(201).json({success:true,caption:{label,language}});
  }catch(error){console.error("Subtitle upload failed:",error);res.status(500).json({message:"Unable to upload subtitle"});}
};
