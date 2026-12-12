import express from "express";
import { deleteVideo, getallvideo, uploadvideo, uploadCaption } from "../controllers/video.js";
import { renewMediaAccess, streamMedia } from "../controllers/media.js";
import upload from "../filehelper/filehelper.js";
import {optionalAuth,requireAuth} from "../middleware/auth.js";
import multer from "multer";
import { unlink } from "node:fs/promises";
import { validateReceivedVideo } from "../lib/uploadValidation.js";
import { uploadRateLimit, captionUploadRateLimit } from "../lib/rateLimit.js";

const routes = express.Router();
const captionUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:2*1024*1024},fileFilter(req,file,callback){
  if(file.originalname.toLowerCase().endsWith(".vtt")&&file.mimetype==="text/vtt")callback(null,true);
  else callback(new Error("Only WebVTT subtitle files are supported"));
}});
const parseCaption=(req,res,next)=>captionUpload.single("file")(req,res,(error)=>{
  if(error)return res.status(400).json({message:error.message||"Unable to receive subtitle file"});
  next();
});
const receiveVideo = (req,res,next)=>upload.single("file")(req,res,async(error)=>{
  if(error){
    if(req.file?.path)await unlink(req.file.path).catch(()=>{});
    const status=error.code==="LIMIT_FILE_SIZE"?413:400;
    return res.status(status).json({message:error.code==="LIMIT_FILE_SIZE"?"Video files cannot exceed 100 MB":"Unable to receive a supported video file"});
  }
  next();
});
routes.get("/media/:videoId", streamMedia);
routes.get("/:videoId/access",optionalAuth,renewMediaAccess);
routes.delete("/:videoId",requireAuth,deleteVideo);
routes.post("/:videoId/captions",requireAuth,captionUploadRateLimit,parseCaption,uploadCaption);
routes.post("/upload", requireAuth, uploadRateLimit, receiveVideo, validateReceivedVideo, uploadvideo);
routes.get("/getall", optionalAuth, getallvideo);
export default routes;
