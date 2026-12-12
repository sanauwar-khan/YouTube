import mongoose from "mongoose";
const captionSchema = new mongoose.Schema({
  label: { type: String, required: true, maxlength: 100 },
  language: { type: String, required: true, maxlength: 20 },
  content: { type: String, required: true, select: false, maxlength: 2 * 1024 * 1024 },
}, { timestamps: true });
const videochema = mongoose.Schema(
  {
    videotitle: { type: String, required: true },
    filetype: { type: String, required: true },
    filename: { type: String, required: true },
    filepath: { type: String, required: true, select: false },
    filesize: { type: String, required: true },
    videochanel: { type: String, required: true },
    Like: { type: Number, default: 0 },
    Dislike: { type: Number, default: 0 },
    views: { type: Number, default: 0 },
    uploader: { type: String },
    description: { type: String, default: "", maxlength: 5000 },
    captions: { type: [captionSchema], default: [] },
    isPremium: { type: Boolean, default: false },
  },
  {
    timestamps: true,
  }
);

export default mongoose.model("videofiles", videochema);
