import mongoose from "mongoose";
import crypto from "node:crypto";
import users from "../Modals/Auth.js";
import LoginAudit from "../Modals/LoginAudit.js";
import { extractBearerToken, issueSession, setSessionCookie } from "../middleware/auth.js";
import { verifyFirebaseIdToken } from "../lib/firebaseAdmin.js";
import Session from "../Modals/Session.js";
import { getAutomaticTheme } from "../lib/theme.js";
import { getClientIp } from "../lib/requestMetadata.js";
import { createUsername } from "../lib/usernames.js";

function deviceInfo(ua="") {
 const browser=ua.includes("Edg/")?"Edge":ua.includes("Firefox/")?"Firefox":ua.includes("Chrome/")?"Chrome":ua.includes("Safari/")?"Safari":"Unknown";
 const os=ua.includes("Windows")?"Windows":ua.includes("Mac OS")?"macOS":ua.includes("Android")?"Android":ua.includes("iPhone")||ua.includes("iPad")?"iOS":ua.includes("Linux")?"Linux":"Unknown";
 const browserVersion=ua.match(/(?:Chrome|Firefox|Edg|Version)\/([0-9.]+)/)?.[1]||"";const deviceType=/mobile|android|iphone/i.test(ua)?"Mobile":/ipad|tablet/i.test(ua)?"Tablet":"Desktop";const deviceModel=ua.match(/Android[^;]*;\s*([^;)]+)/i)?.[1]||"";return {browser:browserVersion?`${browser} ${browserVersion}`:browser,os,deviceType,deviceModel};
}
const publicUser = (user) => {
 if(!user)return null;
 const result=user.toObject();
 delete result.firebaseUid;
 return result;
};
const otpHash = (value) => crypto.createHmac("sha256",process.env.JWT_SECRET).update(String(value)).digest("hex");
const placeholder=(value)=>!value||/(^replace-|^xxxxxxxx|^re_|^<)/i.test(String(value));

export const classifyFirebaseLoginError = (error) => {
 const code=String(error?.code||"");
 if(code==="FIREBASE_ADMIN_CONFIGURATION"||code==="app/invalid-credential")
  return {status:503,message:"Firebase Admin credentials are invalid or unavailable; check the backend configuration."};
 if(code==="auth/id-token-expired")
  return {status:401,message:"Firebase ID token has expired."};
 if(code==="auth/id-token-revoked")
  return {status:401,message:"Firebase ID token has been revoked."};
 if(code==="auth/argument-error"||code==="auth/invalid-id-token")
  return {status:401,message:"Firebase ID token is invalid or malformed."};
 if(code==="auth/user-disabled")
  return {status:403,message:"This Firebase account is disabled."};
 return {status:503,message:"Firebase token verification is temporarily unavailable."};
};

export const verifyFirebaseLoginIdentity = async (req,res,next) => {
 const firebaseToken=extractBearerToken(req.get("authorization"));
 if(!firebaseToken)return res.status(401).json({message:"Firebase ID token required"});
 try{
  req.firebaseUser=await verifyFirebaseIdToken(firebaseToken);
  return next();
 }catch(error){
  console.error("Firebase token verification failed:",error.code||"unknown",error.message);
  const failure=classifyFirebaseLoginError(error);
  return res.status(failure.status).json({message:failure.message});
 }
};

export const login = async (req,res) => {
 try {
  const firebaseUser=req.firebaseUser;
  if(!firebaseUser)return res.status(401).json({message:"Firebase identity was not verified"});
  if(!firebaseUser.uid||!firebaseUser.email||firebaseUser.email_verified!==true)
   return res.status(403).json({message:"A verified Firebase email account is required"});
  const email=firebaseUser.email.toLowerCase();
  let existingUser=await users.findOne({firebaseUid:firebaseUser.uid});
  if(!existingUser) existingUser=await users.findOne({email});
  if(!existingUser) existingUser= new users({email,firebaseUid:firebaseUser.uid,name:firebaseUser.name||"",image:firebaseUser.picture||""});
  else {
   if(existingUser.firebaseUid&&existingUser.firebaseUid!==firebaseUser.uid)return res.status(409).json({message:"Account is linked to a different Firebase identity"});
   existingUser.firebaseUid=firebaseUser.uid;
   existingUser.email=email;
   existingUser.name=firebaseUser.name||existingUser.name;
   existingUser.image=firebaseUser.picture||existingUser.image;
  }
  if(!existingUser.username)existingUser.username=createUsername(existingUser.channelname||existingUser.name||email.split("@")[0],existingUser._id);
  if(existingUser.themeMode!=="manual"){
   existingUser.themeMode="automatic";
   existingUser.theme=getAutomaticTheme();
  }
  await existingUser.save();
  const ua=req.get("user-agent")||"";const info=deviceInfo(ua);
  const ip=getClientIp(req);
  const city=process.env.TRUST_PROXY==="true"?(req.headers["x-vercel-ip-city"]||req.headers["cf-ipcity"]||""):"";const state=process.env.TRUST_PROXY==="true"?(req.headers["x-vercel-ip-country-region"]||""):"";const country=process.env.TRUST_PROXY==="true"?(req.headers["x-vercel-ip-country"]||req.headers["cf-ipcountry"]||""):"";
  const latest=await LoginAudit.findOne({userId:existingUser._id,verified:true}).sort({createdAt:-1});
  const newDevice=!!latest&&(latest.ip!==ip||latest.browser!==info.browser||latest.os!==info.os||latest.deviceType!==info.deviceType||latest.city!==city||latest.state!==state||latest.country!==country||!latest.trustedUntil||latest.trustedUntil<new Date());
  let otpRequired=false;let otpAudit=null;
  if(newDevice&&placeholder(process.env.RESEND_API_KEY)||newDevice&&placeholder(process.env.MAIL_FROM)){
   return res.status(503).json({message:"Email verification is required for this new device, but email delivery is not configured"});
  }
  if(newDevice){
   const otp=String(crypto.randomInt(100000,1000000));const storedOtpHash=otpHash(otp);
   otpAudit=await LoginAudit.create({userId:existingUser._id,ip,userAgent:ua,...info,city,state,country,isAdmin:firebaseUser.admin===true,status:"otp_pending",verified:false,otpHash:storedOtpHash,otpExpiresAt:new Date(Date.now()+10*60*1000)});
   let mail;
   try{mail=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,"Content-Type":"application/json"},body:JSON.stringify({from:process.env.MAIL_FROM,to:[email],subject:"Your YourTube verification code",html:`<p>Your YourTube verification code is <strong>${otp}</strong>. It expires in 10 minutes.</p>`})});}
   catch(error){await LoginAudit.findByIdAndDelete(otpAudit._id);console.error("OTP email delivery failed:",error.message);return res.status(503).json({message:"Unable to deliver login verification code"});}
   if(mail.ok)otpRequired=true;else{await LoginAudit.findByIdAndDelete(otpAudit._id);return res.status(503).json({message:"Unable to deliver login verification code"});}
  } else if(!newDevice) { await LoginAudit.create({userId:existingUser._id,ip,userAgent:ua,...info,city,state,country,status:"success",verified:true,trustedUntil:new Date(Date.now()+30*86400000)}); }
  if(!otpRequired)setSessionCookie(res,await issueSession(existingUser,firebaseUser.uid,firebaseUser));
  return res.status(200).json({result:publicUser(existingUser),loginAudit:otpAudit?{_id:otpAudit._id}:null,newDevice,otpRequired,theme:existingUser.theme,isAdmin:firebaseUser.admin===true});
 } catch(error){console.error("Login error:",error);return res.status(500).json({message:"Unable to complete login"});}
};
export const updateprofile = async (req,res) => {
 const _id=req.params.id;const {channelname,description,theme,themeMode,preferredLanguage}=req.body;
 if(!mongoose.Types.ObjectId.isValid(_id))return res.status(400).json({message:"User unavailable"});
 if(channelname!==undefined&&(typeof channelname!=="string"||channelname.trim().length>100))return res.status(400).json({message:"Channel name must be 100 characters or fewer"});
 if(description!==undefined&&(typeof description!=="string"||description.length>2000))return res.status(400).json({message:"Description must be 2000 characters or fewer"});
 if(theme!==undefined&&!["light","dark"].includes(theme))return res.status(400).json({message:"Theme must be light or dark"});
 if(themeMode!==undefined&&!["automatic","manual"].includes(themeMode))return res.status(400).json({message:"Theme mode must be automatic or manual"});
 if(preferredLanguage!==undefined&&(typeof preferredLanguage!=="string"||!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(preferredLanguage)))return res.status(400).json({message:"Invalid preferred language"});
 try{
  const set={};
  if(channelname!==undefined)set.channelname=channelname.trim();
  if(description!==undefined)set.description=description.trim();
  if(themeMode==="automatic"){set.themeMode="automatic";set.theme=getAutomaticTheme();}
  else if(theme!==undefined){set.theme=theme;set.themeMode="manual";}
  else if(themeMode==="manual")set.themeMode="manual";
  if(preferredLanguage!==undefined)set.preferredLanguage=preferredLanguage;
  const updated=await users.findByIdAndUpdate(_id,{$set:set},{new:true});
  if(!updated)return res.status(404).json({message:"User unavailable"});
  return res.status(200).json(publicUser(updated));
 }catch(e){console.error("Profile update failed:",e);return res.status(500).json({message:"Unable to update profile"});}
};

export const verifyLoginOtp=async(req,res)=>{try{
 const {auditId,otp}=req.body;
 if(!mongoose.Types.ObjectId.isValid(auditId)||!/^\d{6}$/.test(String(otp||"")))return res.status(400).json({message:"Invalid verification request"});
 const now=new Date();
 const audit=await LoginAudit.findOneAndUpdate({_id:auditId,verified:false,otpHash:otpHash(otp),otpAttempts:{$lt:5},otpExpiresAt:{$gt:now}},{$set:{verified:true,status:"verified",trustedUntil:new Date(Date.now()+30*86400000)},$unset:{otpHash:""}},{new:true});
 if(!audit){
  const current=await LoginAudit.findById(auditId);
  if(!current||current.verified||!current.otpExpiresAt||current.otpExpiresAt<=now)return res.status(400).json({message:"Verification code expired. Please sign in again."});
  if((current.otpAttempts||0)>=5)return res.status(429).json({message:"Too many incorrect codes. Sign in again."});
  await LoginAudit.updateOne({_id:auditId,verified:false,otpExpiresAt:{$gt:now},otpAttempts:{$lt:5},otpHash:{$ne:otpHash(otp)}},{$inc:{otpAttempts:1}});
  return res.status(400).json({message:"Incorrect verification code"});
 }
 const user=await users.findById(audit.userId);
 if(!user)return res.status(404).json({message:"Account no longer exists"});
 setSessionCookie(res,await issueSession(user,user.firebaseUid,{admin:audit.isAdmin===true}));
 res.json({success:true,result:publicUser(user),isAdmin:audit.isAdmin===true});
}catch(e){console.error("OTP verification failed:",e);res.status(500).json({message:"OTP verification failed"});}};

export const logout = async (req, res) => {
 let revokeFailed = false;
 if (req.auth?.jti && req.auth?.sub) {
  try {
   await Session.updateOne(
    { jti: req.auth.jti, userId: req.auth.sub, revokedAt: null },
    { $set: { revokedAt: new Date() } }
   );
  } catch (error) {
   revokeFailed = true;
   console.error("Session revocation failed:", error.message);
  }
 }

 const production = process.env.NODE_ENV === "production";
 res.clearCookie("yourtube_session", {
  httpOnly: true,
  secure: production,
  sameSite: production ? "none" : "lax",
  path: "/",
 });
 if (revokeFailed) return res.status(503).json({ message: "Unable to revoke session" });
 return res.json({ success: true });
};
