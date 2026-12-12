import mongoose from "mongoose";

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
  jti: { type: String, required: true, unique: true },
  firebaseUid: { type: String, required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  revokedAt: Date,
}, { timestamps: true });

export default mongoose.model("session", schema);
