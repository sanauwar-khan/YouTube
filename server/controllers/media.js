import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import Video from "../Modals/video.js";
import Download from "../Modals/Download.js";
import Subscription from "../Modals/Subscription.js";
import { verifyMediaToken } from "../lib/mediaAccess.js";
import { createMediaToken } from "../lib/mediaAccess.js";
import { downloadPlans, getPlanForSubscription } from "../lib/downloadPlans.js";
import { failDownload } from "../lib/downloadLifecycle.js";
import { authenticateDownloadDevice, getDownloadDeviceToken } from "../lib/downloadDeviceAuth.js";

const streamPipeline = promisify(pipeline);
const uploadsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "uploads");

export const renewMediaAccess = async (req,res) => {
  try {
    if(!/^[a-f\d]{24}$/i.test(req.params.videoId))return res.status(400).json({message:"Invalid video"});
    const video=await Video.findById(req.params.videoId).select("isPremium captions");
    if(!video)return res.status(404).json({message:"Video not found"});
    const userId=req.auth?.sub;
    if(video.isPremium){
      if(!userId)return res.status(403).json({message:"Premium membership required"});
      const subscription=await Subscription.findOne({userId,status:{$in:["active","cancelled"]},expiresAt:{$gt:new Date()}}).sort({createdAt:-1});
      if(!subscription||subscription.plan==="Free")return res.status(403).json({message:"Premium membership is inactive"});
    }
    const mediaToken=createMediaToken({videoId:video._id,userId,scope:"watch"});
    const captions=(video.captions||[]).map(caption=>({
      _id:caption._id,label:caption.label,language:caption.language,
      src:`/video/media/${video._id}?token=${encodeURIComponent(createMediaToken({videoId:video._id,userId,scope:"caption",captionId:caption._id}))}`,
    }));
    res.json({mediaUrl:`/video/media/${video._id}?token=${encodeURIComponent(mediaToken)}`,captions});
  }catch(error){console.error("Could not renew media access:",error);res.status(500).json({message:"Unable to renew media access"});}
};

export const streamMedia = async (req, res) => {
  let claims;
  try {
    claims = verifyMediaToken(req.query.token, req.params.videoId);
    const video = await Video.findById(req.params.videoId).select("+filepath +captions.content");
    if (!video) return res.status(404).json({ message: "Video not found" });
    if (video.isPremium) {
      if (!claims.userId) return res.status(403).json({ message: "Premium membership required" });
      const subscription = await Subscription.findOne({
        userId: claims.userId,
        status: { $in: ["active", "cancelled"] },
        expiresAt: { $gt: new Date() },
      }).sort({ createdAt: -1 });
      if (!subscription || subscription.plan === "Free") {
        if (claims.scope === "download") await failDownload(claims.downloadId, "failed");
        return res.status(403).json({ message: "Premium membership is inactive" });
      }
    }
    if (claims.scope === "caption") {
      const caption = video.captions.id(claims.captionId);
      if (!caption || !caption.content.startsWith("WEBVTT")) {
        return res.status(404).json({ message: "Subtitle track not found" });
      }
      res.set({
        "Content-Type": "text/vtt; charset=utf-8",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      });
      return res.status(200).send(caption.content);
    }
    const storedPath = path.isAbsolute(video.filepath)
      ? path.resolve(video.filepath)
      : path.resolve(uploadsDir, path.basename(video.filepath));
    const resolvedUploadsDir = await fs.promises.realpath(uploadsDir).catch(() => uploadsDir);
    const candidatePath = storedPath;
    if (!candidatePath.startsWith(`${uploadsDir}${path.sep}`)) {
      return res.status(403).json({ message: "Media storage path is invalid" });
    }
    const filePath = await fs.promises.realpath(candidatePath).catch(() => null);
    if (!filePath || !filePath.startsWith(`${resolvedUploadsDir}${path.sep}`)) {
      if (claims.scope === "download") await failDownload(claims.downloadId, "failed");
      return res.status(404).json({ message: "Media file not found" });
    }
    const stat = await fs.promises.stat(filePath).catch(() => null);
    if (!stat?.isFile()) {
      if (claims.scope === "download") await failDownload(claims.downloadId, "failed");
      return res.status(404).json({ message: "Media file not found" });
    }
    const range = req.headers.range;
    let start = 0;
    let end = stat.size - 1;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) return res.status(416).set("Content-Range", `bytes */${stat.size}`).end();
      if (match[1]) start = Number(match[1]);
      if (match[2]) end = Number(match[2]);
      if (!match[1] && match[2]) start = Math.max(0, stat.size - Number(match[2]));
      if (start > end || start >= stat.size) return res.status(416).set("Content-Range", `bytes */${stat.size}`).end();
      end = Math.min(end, stat.size - 1);
    }

    const download = claims.scope === "download"
      ? await Download.findOne({ _id: claims.downloadId, userId: claims.userId, videoId: video._id })
      : null;
    if (claims.scope === "download" && !download) return res.status(403).json({ message: "Download authorization expired" });
    if (claims.scope === "download") {
      if (typeof claims.deviceId !== "string") {
        await failDownload(download._id, "failed");
        return res.status(403).json({ message: "Download device authorization is missing" });
      }
      if (req.get("x-download-device-id") !== claims.deviceId) {
        await failDownload(download._id, "failed");
        return res.status(403).json({ message: "Download device authorization does not match this request" });
      }
      const [device, subscription] = await Promise.all([
        authenticateDownloadDevice(claims.userId, claims.deviceId, getDownloadDeviceToken(req, claims.deviceId)),
        Subscription.findOne({ userId: claims.userId, status: { $in: ["active", "cancelled"] }, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }),
      ]);
      if (!device) {
        await failDownload(download._id, "failed");
        return res.status(403).json({ message: "Download device is no longer registered" });
      }
      if (device.slot >= (downloadPlans[getPlanForSubscription(subscription)]?.devices || 1)) {
        await failDownload(download._id, "failed");
        return res.status(403).json({ message: "Download device is outside the current plan allowance" });
      }
      if (video.isPremium && (!subscription || subscription.plan === "Free")) {
        await failDownload(download._id, "failed");
        return res.status(403).json({ message: "Premium membership is inactive" });
      }
      if (download.status !== "completed" && download.deviceId !== claims.deviceId) {
        await failDownload(download._id, "failed");
        return res.status(403).json({ message: "Download is authorized for a different device" });
      }
      if (download.expiresAt && download.expiresAt <= new Date() && download.status !== "completed") {
        await failDownload(download._id, "expired");
        return res.status(403).json({ message: "Download authorization expired. Please retry the download." });
      }
    }

    const length = end - start + 1;
    res.status(range ? 206 : 200);
    res.set({
      "Accept-Ranges": "bytes",
      "Content-Length": String(length),
      "Content-Type": video.filetype || "application/octet-stream",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (range) res.set("Content-Range", `bytes ${start}-${end}/${stat.size}`);
    const fullTransfer = start === 0 && end === stat.size - 1;
    if (claims.scope === "download") {
      res.set("Content-Disposition", `attachment; filename="${path.basename(video.filename).replace(/["\\\r\n]/g, "_")}"`);
      if (download.status !== "completed") {
        const claimed = await Download.findOneAndUpdate(
          { _id: download._id, status: "authorized", inProgress: true, expiresAt: { $gt: new Date() } },
          { $set: { status: "started" } },
          { new: true },
        );
        if (!claimed) return res.status(409).json({ message: "This download is already running or needs to be retried." });
      }
    }

    const file = fs.createReadStream(filePath, { start, end });
    try {
      await streamPipeline(file, res);
    } catch (error) {
      if (claims.scope === "download" && download.status !== "completed") await failDownload(download._id, "interrupted");
      if (res.headersSent) return res.destroy(error);
      throw error;
    }
    if (claims.scope === "download" && download.status !== "completed") {
      if (fullTransfer) {
        await Download.updateOne(
          { _id: download._id, status: "started" },
          { $set: { status: "completed", inProgress: false, quotaReserved: false, downloadedAt: new Date() } },
        );
      } else {
        await failDownload(download._id, "interrupted");
      }
    }
  } catch (error) {
    if (claims?.scope === "download" && claims.downloadId) await failDownload(claims.downloadId, "failed").catch(() => {});
    if (res.headersSent) return res.destroy(error);
    return res.status(401).json({ message: "Media authorization is invalid or expired" });
  }
};
