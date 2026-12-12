import mongoose from "mongoose";

const videoPreferenceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: true,
    },
    videoId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "videofiles",
      required: true,
    },
    notInterested: { type: Boolean, default: true },
  },
  { timestamps: true }
);

videoPreferenceSchema.index({ userId: 1, videoId: 1 }, { unique: true });

export default mongoose.model("videopreference", videoPreferenceSchema);
