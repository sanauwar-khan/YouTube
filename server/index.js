import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "node:path";
import { fileURLToPath } from "node:url";
import userroutes from "./routes/auth.js";
import videoroutes from "./routes/video.js";
import likeroutes from "./routes/like.js";
import watchlaterroutes from "./routes/watchlater.js";
import historyrroutes from "./routes/history.js";
import commentroutes from "./routes/comment.js";
import featureRoutes from "./routes/features.js";
import meetingRoutes from "./routes/meetings.js";
import Subscription from "./Modals/Subscription.js";
import { createCsrfProtection, createOriginPolicy } from "./lib/requestSecurity.js";
import { getMongoConnectionOptions } from "./lib/mongoConfig.js";
import { createSecurityHeaders, getTrustProxySetting } from "./lib/securityHeaders.js";
import { generalApiRateLimit } from "./lib/rateLimit.js";
dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), ".env") });
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", getTrustProxySetting(process.env.TRUST_PROXY));
const originPolicy = createOriginPolicy();
app.use(createSecurityHeaders());
app.use(cors(originPolicy.corsOptions));
app.use(createCsrfProtection(originPolicy));
app.use(generalApiRateLimit);
app.use(express.json({ limit: "30mb" }));
app.use(express.urlencoded({ limit: "30mb", extended: true }));
app.get("/", (req, res) => res.json({ status: "ok", service: "YourTube backend" }));
app.use("/user", userroutes);
app.use("/video", videoroutes);
app.use("/like", likeroutes);
app.use("/watch", watchlaterroutes);
app.use("/history", historyrroutes);
app.use("/comment", commentroutes);
app.use("/api/features", featureRoutes);
app.use("/api/meetings", meetingRoutes);
app.use((req, res) => res.status(404).json({ message: "API route not found" }));
app.use((error, req, res, next) => {
  console.error("Unhandled API error:", error);
  res.status(error.status || 500).json({ message: error.message || "Something went wrong" });
});

const PORT = Number(process.env.PORT) || 5000;
const DBURL = process.env.DB_URL;
if (!DBURL) {
  console.error("DB_URL is required. Copy server/.env.example to server/.env.");
  process.exit(1);
}
let mongoOptions;
try {
  mongoOptions = getMongoConnectionOptions(process.env);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

mongoose.connect(DBURL, mongoOptions)
  .then(() => {
    console.log("Mongodb connected");
    const expireSubscriptions = () => Subscription.updateMany(
      { status: { $in: ["active", "cancelled"] }, expiresAt: { $lte: new Date() } },
      { $set: { status: "expired", autoRenew: false, renewalStatus: "not_configured" } }
    ).catch((error) => console.error("Subscription expiry check failed", error));
    expireSubscriptions();
    Subscription.updateMany(
      { status: "pending", createdAt: { $lte: new Date(Date.now() - 48 * 60 * 60 * 1000) } },
      { $set: { status: "failed" } }
    ).catch((error) => console.error("Pending payment expiry check failed", error));
    setInterval(expireSubscriptions, 60 * 60 * 1000);
  })
  .catch((error) => {
    console.error("MongoDB connection failed:", error.message);
    process.exit(1);
  });

app.listen(PORT, () => console.log(`server running on port ${PORT}`));
