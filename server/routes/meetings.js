import express from "express";
import { requireAuth } from "../middleware/auth.js";
import { meetingRateLimit, meetingReadRateLimit } from "../lib/rateLimit.js";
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
routes.use(requireAuth);
routes.post("/", meetingRateLimit, createMeeting);
routes.get("/ice", meetingReadRateLimit, meetingIceServers);
routes.post("/:roomId/join", meetingRateLimit, joinMeeting);
routes.post("/:roomId/authorize-peer", meetingRateLimit, authorizeMeetingPeer);
routes.get("/:roomId", meetingReadRateLimit, meetingState);
routes.post("/:roomId/leave", meetingRateLimit, leaveMeeting);
routes.patch("/:roomId/lock", meetingRateLimit, setMeetingLocked);
routes.delete("/:roomId/participants/:userId", meetingRateLimit, moderateMeetingParticipant);
export default routes;
