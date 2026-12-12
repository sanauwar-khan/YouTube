import express from "express";
import {
  getallwatchlater,
  handlewatchlater,
} from "../controllers/watchlater.js";
import { requireAuth, requireUser } from "../middleware/auth.js";

const routes = express.Router();
routes.get("/:userId", requireAuth, requireUser, getallwatchlater);
routes.post("/:videoId", requireAuth, requireUser, handlewatchlater);
export default routes;
