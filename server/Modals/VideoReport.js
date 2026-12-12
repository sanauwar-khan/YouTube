import mongoose from "mongoose";

export const videoReportReasons = [
  "spam",
  "misleading",
  "harmful or dangerous content",
  "hate or abusive content",
  "sexual content",
  "copyright",
  "other",
];

const videoReportSchema = new mongoose.Schema(
  {
    videoId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "videofiles",
      required: true,
    },
    reporterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: true,
    },
    reason: { type: String, enum: videoReportReasons, required: true },
    details: { type: String, maxlength: 1000, default: "" },
    status: {
      type: String,
      enum: ["pending", "reviewed", "dismissed", "actioned"],
      default: "pending",
    },
  },
  { timestamps: true }
);

videoReportSchema.index({ videoId: 1, reporterId: 1 }, { unique: true });

export default mongoose.model("videoreport", videoReportSchema);
