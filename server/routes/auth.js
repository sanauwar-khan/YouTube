import express from "express";
import { login, logout, updateprofile, verifyLoginOtp } from "../controllers/auth.js";
import { optionalLogoutAuth, requireAuth, requireUser } from "../middleware/auth.js";
import { loginRateLimit, otpRateLimit } from "../lib/rateLimit.js";
const routes = express.Router();

routes.post("/login", loginRateLimit, login);
routes.post("/verify-otp", otpRateLimit, verifyLoginOtp);
routes.post("/logout", optionalLogoutAuth, logout);
routes.patch("/update/:id", requireAuth, requireUser, updateprofile);
export default routes;
