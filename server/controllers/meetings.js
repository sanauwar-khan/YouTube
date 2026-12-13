import crypto from "node:crypto";
import MeetingRoom from "../Modals/MeetingRoom.js";
import { canUseMeetingPeerId, createMeetingPeerGrant, verifyMeetingPeerGrant } from "../lib/meetingPeerGrant.js";

const tokenHash = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");
const equalHash = (left, right) => {
  const a = Buffer.from(left || "");
  const b = Buffer.from(right || "");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
export const getMeetingCapacity = () => Math.min(8, Math.max(2, Number.parseInt(process.env.MEETING_MAX_PARTICIPANTS || "8", 10) || 8));

export const canJoinMeetingWithInvite = ({ inviteToken, inviteHash, locked, isHost, isExistingParticipant }) => {
  if (inviteToken === undefined || inviteToken === null || inviteToken === "") {
    return !locked || isHost === true || isExistingParticipant === true;
  }
  if (typeof inviteToken !== "string") return false;
  return equalHash(inviteHash, tokenHash(inviteToken));
};

export const createMeeting = async (req, res) => {
  try {
    const userId = req.auth.sub;
    const roomId = crypto.randomBytes(16).toString("hex");
    const peerId = crypto.randomBytes(16).toString("hex");
    const inviteToken = crypto.randomBytes(32).toString("base64url");
    await MeetingRoom.create({
      roomId,
      hostUserId: userId,
      inviteHash: tokenHash(inviteToken),
      participants: [{ userId, peerId, lastSeenAt: new Date() }],
      capacity: getMeetingCapacity(),
      expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
    });
    res.status(201).json({
      roomId,
      inviteToken,
      peerId,
      capacity: getMeetingCapacity(),
      peerGrant: createMeetingPeerGrant({ roomId, userId, peerId }),
    });
  } catch (error) {
    console.error("Meeting creation failed:", error);
    res.status(500).json({ message: "Unable to create meeting" });
  }
};

export const joinMeeting = async (req, res) => {
  try {
    const { inviteToken, peerId } = req.body;
    const roomId = req.params.roomId;
    const userId = req.auth.sub;
    if (!/^[a-f0-9]{32}$/.test(roomId) || !/^[a-zA-Z0-9_-]{8,100}$/.test(String(peerId || ""))) {
      return res.status(400).json({ message: "Invalid room or peer identifier" });
    }
    const room = await MeetingRoom.findOne({ roomId, status: "active", expiresAt: { $gt: new Date() } });
    if (!room) {
      return res.status(404).json({ message: "Meeting invitation is invalid or expired" });
    }
    const isHost = String(room.hostUserId) === String(userId);
    const existing = room.participants.find((participant) => String(participant.userId) === String(userId));
    if (!canJoinMeetingWithInvite({
      inviteToken,
      inviteHash: room.inviteHash,
      locked: room.locked,
      isHost,
      isExistingParticipant: Boolean(existing),
    })) {
      if ((inviteToken === undefined || inviteToken === null || inviteToken === "") && room.locked && !isHost && !existing) {
        return res.status(423).json({ message: "Meeting is locked" });
      }
      return res.status(404).json({ message: "Meeting invitation is invalid or expired" });
    }
    if (room.kickedUsers.some((id) => String(id) === String(userId))) {
      return res.status(403).json({ message: "You were removed from this meeting" });
    }
    if (!room.locked) {
      const cutoff = new Date(Date.now() - 60_000);
      const activeParticipants = room.participants.filter((participant) =>
        String(participant.userId) === String(room.hostUserId) ||
        String(participant.userId) === String(userId) ||
        (participant.lastSeenAt || participant.joinedAt) > cutoff
      );
      if (activeParticipants.length !== room.participants.length) {
        room.participants = activeParticipants;
        await room.save();
      }
    }
    if (!canUseMeetingPeerId({ roomId, hostUserId: room.hostUserId, userId, peerId, participants: room.participants })) {
      return res.status(409).json({ message: "This participant connection ID is already in use. Reconnect with a new connection." });
    }
    if (existing) {
      const updated = await MeetingRoom.findOneAndUpdate({
        _id: room._id,
        status: "active",
        expiresAt: { $gt: new Date() },
        participants: { $elemMatch: { userId, peerId: existing.peerId } },
        "participants.peerId": { $ne: peerId },
        kickedUsers: { $ne: userId },
      }, { $set: {
        "participants.$.peerId": peerId,
        "participants.$.joinedAt": new Date(),
        "participants.$.lastSeenAt": new Date(),
      } }, { new: true });
      if (!updated) return res.status(409).json({ message: "This participant is already connected or the room changed. Reconnect and try again." });
      const hostParticipant = updated.participants.find((participant) => String(participant.userId) === String(updated.hostUserId));
      return res.json({ roomId, hostPeerId: hostParticipant?.peerId, participants: updated.participants, capacity: updated.capacity, host: String(updated.hostUserId) === String(userId), peerGrant: createMeetingPeerGrant({ roomId, userId, peerId }) });
    }
    if (room.locked && !isHost) {
      return res.status(423).json({ message: "Meeting is locked" });
    }
    const updated = await MeetingRoom.findOneAndUpdate({
      _id: room._id,
      status: "active",
      locked: false,
      kickedUsers: { $ne: userId },
      "participants.userId": { $ne: userId },
      "participants.peerId": { $ne: peerId },
      $expr: { $lt: [{ $size: "$participants" }, "$capacity"] },
    }, { $push: { participants: { userId, peerId, joinedAt: new Date(), lastSeenAt: new Date() } } }, { new: true });
    if (!updated) return res.status(409).json({ message: "Meeting is full or no longer accepting participants" });
    const hostParticipant = updated.participants.find((participant) => String(participant.userId) === String(updated.hostUserId));
    res.json({ roomId, hostPeerId: hostParticipant?.peerId, participants: updated.participants, capacity: updated.capacity, host: false, peerGrant: createMeetingPeerGrant({ roomId, userId, peerId }) });
  } catch (error) {
    console.error("Meeting admission failed:", error);
    res.status(500).json({ message: "Unable to join meeting" });
  }
};

export const meetingState = async (req, res) => {
  const room = await MeetingRoom.findOne({ roomId: req.params.roomId, status: "active", expiresAt: { $gt: new Date() } });
  if (!room) return res.status(404).json({ message: "Meeting not found" });
  const isHost = String(room.hostUserId) === String(req.auth.sub);
  let changed = false;
  if (!room.locked) {
    const cutoff = new Date(Date.now() - 60_000);
    const previousLength=room.participants.length;
    room.participants = room.participants.filter((participant) =>
      String(participant.userId) === String(room.hostUserId) ||
      String(participant.userId) === String(req.auth.sub) ||
      (participant.lastSeenAt || participant.joinedAt) > cutoff
    );
    changed=room.participants.length!==previousLength;
  }
  const admitted = room.participants.some((participant) => String(participant.userId) === String(req.auth.sub));
  if (!isHost && !admitted) return res.status(403).json({ message: "Not admitted to this meeting" });
  const participant = room.participants.find((entry) => String(entry.userId) === String(req.auth.sub));
  if (participant && Date.now() - new Date(participant.lastSeenAt || participant.joinedAt).getTime() >= 10_000) {
    participant.lastSeenAt = new Date();
    changed=true;
  }
  if(changed)await room.save();
  res.json({
    roomId: room.roomId,
    host: isHost,
    locked: room.locked,
    capacity: room.capacity,
    participants: room.participants.map((participant) => ({ userId: participant.userId, peerId: participant.peerId })),
    peerGrant: createMeetingPeerGrant({ roomId: room.roomId, userId: req.auth.sub, peerId: participant?.peerId || room.roomId }),
  });
};

export const authorizeMeetingPeer = async (req, res) => {
  try {
    const { peerId, grant } = req.body;
    const room = await MeetingRoom.findOne({
      roomId: req.params.roomId,
      status: "active",
      expiresAt: { $gt: new Date() },
    });
    if (!room) return res.status(404).json({ message: "Meeting not found" });
    const callerIsMember = room.participants.some((participant) => String(participant.userId) === String(req.auth.sub));
    if (!callerIsMember) return res.status(403).json({ message: "You are not admitted to this meeting" });
    let claims;
    try { claims = verifyMeetingPeerGrant(grant); }
    catch { return res.status(403).json({ message: "Peer grant is invalid or expired" }); }
    if (claims.roomId !== room.roomId || claims.peerId !== peerId) {
      return res.status(403).json({ message: "Peer grant does not match this connection" });
    }
    const cutoff = new Date(Date.now() - 60_000);
    const admittedPeer = room.participants.some((participant) =>
      String(participant.userId) === claims.userId &&
      participant.peerId === claims.peerId &&
      ((participant.lastSeenAt || participant.joinedAt) > cutoff || String(participant.userId) === String(room.hostUserId))
    );
    if (!admittedPeer || room.kickedUsers.some((id) => String(id) === claims.userId)) {
      return res.status(403).json({ message: "Peer is no longer admitted to this meeting" });
    }
    res.json({ authorized: true });
  } catch (error) {
    console.error("Meeting peer authorization failed:", error);
    res.status(500).json({ message: "Unable to authorize this meeting peer" });
  }
};

export const leaveMeeting = async (req, res) => {
  const room = await MeetingRoom.findOne({ roomId: req.params.roomId, status: "active" });
  if (!room) return res.json({ success: true });
  if (String(room.hostUserId) === String(req.auth.sub)) {
    room.status = "ended";
    await room.save();
  } else {
    room.participants = room.participants.filter((participant) => String(participant.userId) !== String(req.auth.sub));
    await room.save();
  }
  res.json({ success: true });
};

export const setMeetingLocked = async (req, res) => {
  const room = await MeetingRoom.findOne({ roomId: req.params.roomId, hostUserId: req.auth.sub, status: "active" });
  if (!room) return res.status(404).json({ message: "Hosted meeting not found" });
  room.locked = req.body.locked === true;
  await room.save();
  res.json({ locked: room.locked });
};

export const moderateMeetingParticipant = async (req, res) => {
  const room = await MeetingRoom.findOne({ roomId: req.params.roomId, hostUserId: req.auth.sub, status: "active" });
  if (!room) return res.status(404).json({ message: "Hosted meeting not found" });
  const participant = room.participants.find((entry) => String(entry.userId) === String(req.params.userId));
  if (!participant || String(participant.userId) === String(room.hostUserId)) {
    return res.status(404).json({ message: "Participant not found" });
  }
  room.kickedUsers.addToSet(participant.userId);
  room.participants = room.participants.filter((entry) => String(entry.userId) !== String(participant.userId));
  await room.save();
  res.json({ success: true, peerId: participant.peerId });
};

export const meetingIceServers = async (req, res) => {
  const iceServers = [];
  if (process.env.STUN_URLS) {
    iceServers.push({ urls: process.env.STUN_URLS.split(",").map((url) => url.trim()).filter(Boolean) });
  }
  if (process.env.TURN_URLS && process.env.TURN_SHARED_SECRET) {
    const expires = Math.floor(Date.now() / 1000) + 60 * 15;
    const username = `${expires}:${req.auth.sub}`;
    const credential = crypto.createHmac("sha1", process.env.TURN_SHARED_SECRET).update(username).digest("base64");
    iceServers.push({ urls: process.env.TURN_URLS.split(",").map((url) => url.trim()).filter(Boolean), username, credential });
  }
  res.json({ iceServers });
};
