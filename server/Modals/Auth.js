import mongoose from "mongoose";
const userschema = mongoose.Schema({
  email: { type: String, required: true },
  firebaseUid: { type: String, unique: true, sparse: true, index: true },
  name: { type: String },
  username: { type: String, minlength: 3, maxlength: 32, match: /^[\p{L}\p{M}\p{N}_-]+$/u },
  channelname: { type: String },
  description: { type: String },
  location: { type: String },
  image: { type: String },
  joinedon: { type: Date, default: Date.now },
  theme: { type: String, enum: ["light", "dark"], default: "dark" },
  themeMode: { type: String, enum: ["automatic", "manual"], default: "automatic" },
  preferredLanguage: { type: String, default: "en" },
  dailyDownloadCount: { type: Number, default: 0 },
  dailyDownloadDate: { type: Date, default: null },
});

userschema.index({ username: 1 }, { unique: true, sparse: true, name: "username_unique" });

export default mongoose.model("user", userschema);
