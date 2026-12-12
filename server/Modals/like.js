import mongoose from "mongoose";
const likeschema = mongoose.Schema(
  {
    viewer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: true,
    },
    videoid: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "videofiles",
      required: true,
    },
    reaction: {
      type: String,
      enum: ["like", "dislike"],
      default: "like",
      required: true,
    },
    likedon: { type: Date, default: Date.now },
  },
  {
    timestamps: true,
    autoIndex: false,
  }
);

likeschema.index(
  { viewer: 1, videoid: 1 },
  { unique: true, name: "viewer_video_unique" }
);
likeschema.index({ videoid: 1, reaction: 1 });
likeschema.index({ viewer: 1, reaction: 1 });

export default mongoose.model("like", likeschema);
