import express from "express";
import { requireAuth } from "../middleware/auth.js";
import { meetingRateLimit } from "../lib/rateLimit.js";
import {
  createMeeting,
  authorizeMeetingPeer,
  joinMeeting,
  leaveMeeting,
  meetingIceServers,
  meetingState,
  moderateMeetingParticipant,
  setMeetingLocked,
} from "../controllers/meetings.js";

const routes = express.Router();
routes.use(meetingRateLimit, requireAuth);
routes.post("/", createMeeting);
routes.get("/ice", meetingIceServers);
routes.post("/:roomId/join", joinMeeting);
routes.post("/:roomId/authorize-peer", authorizeMeetingPeer);
routes.get("/:roomId", meetingState);
routes.post("/:roomId/leave", leaveMeeting);
routes.patch("/:roomId/lock", setMeetingLocked);
routes.delete("/:roomId/participants/:userId", moderateMeetingParticipant);
export default routes;
