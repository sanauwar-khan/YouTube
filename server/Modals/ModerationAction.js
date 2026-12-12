import mongoose from "mongoose";

const schema = new mongoose.Schema({
  commentId: { type: mongoose.Schema.Types.ObjectId, ref: "comment", required: true, index: true },
  reportId: { type: mongoose.Schema.Types.ObjectId, ref: "commentreport" },
  moderatorId: { type: String, required: true },
  action: { type: String, enum: ["approve", "reject", "remove", "dismiss"], required: true },
  note: { type: String, maxlength: 1000 },
}, { timestamps: true });

export default mongoose.model("moderationaction", schema);
