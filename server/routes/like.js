import express from "express";
import { handlelike, getallLikedVideo } from "../controllers/like.js";
import { requireAuth, requireUser } from "../middleware/auth.js";

const routes = express.Router();
routes.get("/:userId", requireAuth, requireUser, getallLikedVideo);
routes.post("/:videoId", requireAuth, handlelike);
export default routes;
