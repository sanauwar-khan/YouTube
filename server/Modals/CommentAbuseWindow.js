import mongoose from "mongoose";

const schema = new mongoose.Schema({
  _id: { type: String },
  count: { type: Number, required: true, default: 0 },
  expiresAt: { type: Date, required: true, index: { expires: 0, name: "comment_abuse_expiry" } },
}, { versionKey: false });

export default mongoose.model("commentabusewindow", schema);
