import mongoose from "mongoose";

const playlistSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    normalizedName: { type: String, required: true, lowercase: true },
    videoIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "videofiles" }],
  },
  { timestamps: true }
);

playlistSchema.index({ ownerId: 1, normalizedName: 1 }, { unique: true });

export default mongoose.model("playlist", playlistSchema);
