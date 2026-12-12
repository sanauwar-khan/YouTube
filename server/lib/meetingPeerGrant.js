import jwt from "jsonwebtoken";

const secret = () => {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must be configured with at least 32 characters");
  }
  return process.env.JWT_SECRET;
};

export function createMeetingPeerGrant({ roomId, userId, peerId }) {
  if (!roomId || !userId || !peerId) throw new Error("Meeting and peer identity are required");
  return jwt.sign(
    { type: "meeting-peer", roomId: String(roomId), userId: String(userId), peerId: String(peerId) },
    secret(),
    { expiresIn: "2m", audience: "yourtube-meeting-peer" }
  );
}

export function verifyMeetingPeerGrant(token) {
  const claims = jwt.verify(token, secret(), { audience: "yourtube-meeting-peer" });
  if (claims.type !== "meeting-peer" || !claims.roomId || !claims.userId || !claims.peerId) {
    throw new Error("Invalid meeting peer grant");
  }
  return claims;
}

export function canUseMeetingPeerId({ roomId, hostUserId, userId, peerId, participants }) {
  if (peerId === roomId && String(userId) !== String(hostUserId)) return false;
  const owner = participants.find((participant) => participant.peerId === peerId);
  return !owner || String(owner.userId) === String(userId);
}
