import express from "express";
import { login, logout, updateprofile, verifyFirebaseLoginIdentity, verifyLoginOtp } from "../controllers/auth.js";
import { optionalLogoutAuth, requireAuth, requireUser } from "../middleware/auth.js";
import { loginIpRateLimit, loginRateLimit, otpIpRateLimit, otpRateLimit } from "../lib/rateLimit.js";
const routes = express.Router();

routes.post("/login", loginIpRateLimit, verifyFirebaseLoginIdentity, loginRateLimit, login);
routes.post("/verify-otp", otpIpRateLimit, otpRateLimit, verifyLoginOtp);
routes.post("/logout", optionalLogoutAuth, logout);
routes.patch("/update/:id", requireAuth, requireUser, updateprofile);
export default routes;
