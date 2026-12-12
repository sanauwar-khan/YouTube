import mongoose from "mongoose";

const participantSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
  peerId: { type: String, required: true },
  joinedAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now },
}, { _id: false });

const schema = new mongoose.Schema({
  roomId: { type: String, required: true, unique: true },
  hostUserId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
  inviteHash: { type: String, required: true },
  participants: { type: [participantSchema], default: [] },
  kickedUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: "user" }],
  capacity: { type: Number, min: 2, max: 20, default: 8 },
  locked: { type: Boolean, default: false },
  status: { type: String, enum: ["active", "ended"], default: "active", index: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, { timestamps: true });

export default mongoose.model("meetingroom", schema);
