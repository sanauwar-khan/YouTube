import express from "express";
import {
  getallhistoryVideo,
  handlehistory,
  handleview,
} from "../controllers/history.js";
import { optionalAuth, requireAuth, requireUser } from "../middleware/auth.js";
import { viewRateLimit } from "../lib/rateLimit.js";
import { trackVideoView, validateVideoId } from "../lib/viewProtection.js";

const routes = express.Router();
routes.get("/:userId", requireAuth, requireUser, getallhistoryVideo);
routes.post("/views/:videoId", viewRateLimit, optionalAuth, validateVideoId, trackVideoView, handleview);
routes.post("/:videoId", viewRateLimit, requireAuth, requireUser, validateVideoId, trackVideoView, handlehistory);
export default routes;
