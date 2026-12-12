import crypto from 'crypto';
import mongoose from 'mongoose';
import Subscription from '../Modals/Subscription.js';
import Video from '../Modals/video.js';
import Comment from '../Modals/comment.js';
import CommentReport from '../Modals/CommentReport.js';
import LoginAudit from '../Modals/LoginAudit.js';
import WatchProgress from '../Modals/WatchProgress.js';
import User from '../Modals/Auth.js';
import ModerationAction from '../Modals/ModerationAction.js';
import Session from '../Modals/Session.js';
import Playlist from '../Modals/Playlist.js';
import VideoReport, { videoReportReasons } from '../Modals/VideoReport.js';
import VideoPreference from '../Modals/VideoPreference.js';
import { validateComment } from '../lib/commentValidation.js';
import { isCapturedRazorpayPayment, verifyRazorpaySignature } from '../lib/razorpayVerification.js';
import { calculateSubscriptionExpiry, getBillingCycleMonths } from '../lib/billing.js';
import { claimCommentSubmission, releaseCommentSubmission } from '../lib/commentDeduplication.js';
import { findMentionSuggestions, resolveCommentMentions } from '../lib/commentMentions.js';
import { normalizeLanguageCode, translateText } from '../lib/commentTranslation.js';

import { downloadPlans as plans } from '../lib/downloadPlans.js';
const completionThreshold=()=>{const value=Number(process.env.VIDEO_COMPLETION_THRESHOLD||0.9);return Number.isFinite(value)?Math.min(1,Math.max(0.1,value)):0.9;};
export const getPlans=(_req,res)=>res.json({plans});
const placeholder=(value)=>!value||/(^replace-|^xxxxxxxx|^rzp_(test|live)_x|^re_x|^<)/i.test(String(value));
export const getSubscription=async(req,res)=>{try{const now=new Date();await Subscription.updateMany({userId:req.auth.sub,status:{$in:['active','cancelled']},expiresAt:{$lte:now}},{$set:{status:'expired',autoRenew:false,renewalStatus:'not_configured'}});const sub=await Subscription.findOne({userId:req.auth.sub,status:{$in:['active','cancelled']},expiresAt:{$gt:now}}).sort({createdAt:-1});const history=await Subscription.find({userId:req.auth.sub}).sort({createdAt:-1}).limit(20);res.json({subscription:sub,history,plans});}catch(e){console.error('Could not load subscription:',e);res.status(500).json({message:'Unable to load subscription'});}};
export const createOrder=async(req,res)=>{try{
 const {userId,plan,billingCycle='monthly'}=req.body;
 if(!plans[plan]||plan==='Free')return res.status(400).json({message:'Choose a paid plan'});
 if(placeholder(process.env.RAZORPAY_KEY_ID)||placeholder(process.env.RAZORPAY_KEY_SECRET))return res.status(503).json({message:'Razorpay test keys are not configured'});
 const months=getBillingCycleMonths(billingCycle);
 if(!months)return res.status(400).json({message:'Invalid billing cycle'});
 const amount=plans[plan].monthly*months;
 const idempotencyKey=String(req.get('Idempotency-Key')||'').trim();
 if(idempotencyKey.length<16||idempotencyKey.length>128)return res.status(400).json({message:'A valid Idempotency-Key header is required'});
 const existing=await Subscription.findOne({userId,idempotencyKey,status:'pending'});
 if(existing&&(existing.plan!==plan||existing.billingCycle!==billingCycle))return res.status(409).json({message:'Idempotency key was already used for a different plan'});
 if(existing)return res.json({order:{id:existing.orderId,amount:existing.amount*100,currency:existing.currency},keyId:process.env.RAZORPAY_KEY_ID,amount:existing.amount,plan:existing.plan,billingCycle:existing.billingCycle});
 const auth=Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
 const response=await fetch('https://api.razorpay.com/v1/orders',{method:'POST',headers:{Authorization:`Basic ${auth}`,'Content-Type':'application/json'},body:JSON.stringify({amount:amount*100,currency:'INR',receipt:`yt-${crypto.randomUUID().slice(0,24)}`,notes:{userId,plan,billingCycle}})});
 const order=await response.json();
 if(!response.ok)return res.status(400).json({message:order.error?.description||'Order creation failed'});
 try{await Subscription.create({userId,plan,billingCycle,status:'pending',amount,currency:'INR',orderId:order.id,idempotencyKey,renewalStatus:'not_configured'});}
 catch(error){if(error.code!==11000)throw error;const raced=await Subscription.findOne({userId,idempotencyKey,status:'pending'});if(raced){if(raced.plan!==plan||raced.billingCycle!==billingCycle)return res.status(409).json({message:'Idempotency key was already used for a different plan'});return res.json({order:{id:raced.orderId,amount:raced.amount*100,currency:raced.currency},keyId:process.env.RAZORPAY_KEY_ID,amount:raced.amount,plan:raced.plan,billingCycle:raced.billingCycle});}return res.status(409).json({message:'Idempotency key is already associated with another order'});}
 res.json({order,keyId:process.env.RAZORPAY_KEY_ID,amount,plan,billingCycle});
}catch(e){console.error('Could not create payment order:',e);res.status(500).json({message:'Could not create payment order'});}};
export const verifyPayment=async(req,res)=>{try{
 const userId=String(req.auth.sub),{razorpay_order_id,razorpay_payment_id,razorpay_signature}=req.body;
 if(placeholder(process.env.RAZORPAY_KEY_ID)||placeholder(process.env.RAZORPAY_KEY_SECRET))return res.status(503).json({message:'Razorpay test keys are not configured'});
 if(typeof razorpay_order_id!=='string'||typeof razorpay_payment_id!=='string'||!verifyRazorpaySignature(razorpay_order_id,razorpay_payment_id,razorpay_signature,process.env.RAZORPAY_KEY_SECRET))return res.status(400).json({message:'Payment signature verification failed'});
 let sub=await Subscription.findOne({userId,orderId:razorpay_order_id,paymentId:razorpay_payment_id,status:'active'});
 const pending=sub?null:await Subscription.findOne({userId,orderId:razorpay_order_id,status:'pending'});
 const paymentRecord=sub||pending;
 if(!paymentRecord)return res.status(404).json({message:'Pending order not found'});
 let providerResponse;
 try{
  const credentials=Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
  providerResponse=await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`,{headers:{Authorization:`Basic ${credentials}`},signal:AbortSignal.timeout(10000)});
 }catch(error){console.error('Razorpay payment lookup failed:',error.message);return res.status(502).json({message:'Unable to confirm payment status with Razorpay'});}
 if(!providerResponse.ok)return res.status(502).json({message:'Unable to confirm payment status with Razorpay'});
 const payment=await providerResponse.json();
 if(!isCapturedRazorpayPayment(payment,{paymentId:razorpay_payment_id,orderId:razorpay_order_id,amountPaise:Math.round(paymentRecord.amount*100),currency:paymentRecord.currency}))return res.status(409).json({message:'Payment is not captured for this order and amount'});
 if(!sub){
  const start=new Date(),expiry=calculateSubscriptionExpiry(start,pending.billingCycle);
  sub=await Subscription.findOneAndUpdate({_id:pending._id,status:'pending'},{$set:{status:'active',paymentId:razorpay_payment_id,invoiceNumber:`YT-${crypto.randomUUID()}`,invoiceIssuedAt:start,startedAt:start,expiresAt:expiry,renewalStatus:'not_configured'}},{new:true,runValidators:true});
  if(!sub){const duplicate=await Subscription.findOne({userId,orderId:razorpay_order_id,paymentId:razorpay_payment_id,status:'active'});if(duplicate)return res.json({success:true,subscription:duplicate});return res.status(409).json({message:'Payment order is already being processed'});}
  if(!placeholder(process.env.RESEND_API_KEY)&&!placeholder(process.env.MAIL_FROM)){
   try{
    const user=await User.findById(userId);
    if(user?.email){
     const mail=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.MAIL_FROM,to:[user.email],subject:'Your YourTube subscription is active',html:`<h2>Payment receipt</h2><p>Plan: ${sub.plan}</p><p>Amount: ₹${sub.amount}</p><p>Invoice: ${sub.invoiceNumber}</p><p>Payment ID: ${sub.paymentId}</p><p>Valid until: ${sub.expiresAt.toDateString()}</p>`})});
     if(!mail.ok)console.error('Receipt email provider returned an error');
    }
   }catch(error){console.error('Could not send subscription receipt email:',error.message);}
  }
 }
 res.json({success:true,subscription:sub});
}catch(e){console.error('Payment verification failed:',e);res.status(500).json({message:'Payment verification failed'});}};
export const cancelSubscription=async(req,res)=>{try{const sub=await Subscription.findOne({userId:req.params.userId,status:'active',expiresAt:{$gt:new Date()},cancelAtPeriodEnd:false}).sort({createdAt:-1});if(!sub)return res.status(404).json({message:'No active subscription to cancel'});sub.autoRenew=false;sub.cancelAtPeriodEnd=true;sub.cancelledAt=new Date();sub.renewalStatus='not_configured';await sub.save();res.json({success:true,subscription:sub,accessUntil:sub.expiresAt});}catch(e){res.status(500).json({message:'Unable to cancel'});}};
export const createCommentCaptcha=async(req,res)=>{
 if(String(req.params.userId)!==String(req.auth.sub))return res.status(403).json({message:'Forbidden: user identity mismatch'});
 if(!process.env.TURNSTILE_SECRET_KEY||!process.env.TURNSTILE_SITE_KEY)return res.status(503).json({message:'Extra verification is required, but CAPTCHA is not configured.'});
 res.json({provider:'turnstile',siteKey:process.env.TURNSTILE_SITE_KEY});
};
export const getCommentMentionSuggestions=async(req,res)=>{try{
 const query=String(req.query.q||'').replace(/^@/,'').trim();if(query.length>40)return res.status(400).json({message:'Search text is too long'});
 const suggestions=await findMentionSuggestions(query);res.json(suggestions);
}catch(error){console.error('Mention lookup failed:',error.message);res.status(500).json({message:'Unable to search usernames'});}};
export const postEnhancedComment=async(req,res)=>{let claim=null;try{
 const userid=req.auth.sub,{videoid,parentId}=req.body;
 const validation=validateComment(req.body.commentbody);
 if(validation.error)return res.status(400).json({message:validation.error});
 if(!mongoose.isValidObjectId(videoid))return res.status(400).json({message:'Invalid video'});
 if(!await Video.exists({_id:videoid}))return res.status(404).json({message:'Video not found'});
 if(parentId&&!mongoose.isValidObjectId(parentId))return res.status(400).json({message:'Invalid reply target'});
 if(parentId){const parent=await Comment.findById(parentId);if(!parent||String(parent.videoid)!==String(videoid)||parent.deleted||parent.moderationStatus==='removed')return res.status(400).json({message:'Reply target is unavailable'});}
 const text=validation.text,now=Date.now();
 const resolved=await resolveCommentMentions(text);if(resolved.error)return res.status(400).json({message:resolved.error});
 const duplicate=await Comment.findOne({userid,videoid,commentbody:text,createdAt:{$gte:new Date(now-60000)}});
 if(duplicate)return res.status(409).json({message:'Duplicate comment detected'});
 claim=await claimCommentSubmission(userid,videoid,text,now);
 if(!claim)return res.status(409).json({message:'Duplicate comment detected'});
              const user=await User.findById(userid).select('name location preferredLanguage');
 let created;
 try{created=await Comment.create({userid,videoid,commentbody:text,usercommented:user?.name||'',location:user?.location||'',parentId:parentId||null,mentions:resolved.mentions,originalLanguage:normalizeLanguageCode(user?.preferredLanguage)||undefined});}
 catch(error){await releaseCommentSubmission(claim);claim=null;throw error;}
 claim=null;
 const populated=await Comment.findById(created._id).populate('userid','name image username');
 res.status(201).json({comment:populated});
}catch(e){if(claim)await releaseCommentSubmission(claim);console.error('Comment creation failed:',e);res.status(500).json({message:'Unable to post comment'});}};
const translateCommentDocument=async(target,targetLanguage)=>{
 if(target.originalLanguage===targetLanguage)return {text:target.commentbody,translated:false,language:targetLanguage,sourceLanguage:target.originalLanguage,cached:false};
 const cached=(target.translations||[]).find((entry)=>entry.language===targetLanguage);
 if(cached)return {text:cached.text,translated:true,language:targetLanguage,sourceLanguage:cached.sourceLanguage||target.originalLanguage,cached:true};
 const translated=await translateText(target.commentbody,targetLanguage);
 if(translated.sourceLanguage===targetLanguage){
  target.originalLanguage=targetLanguage;await target.save();
  return {text:target.commentbody,translated:false,language:targetLanguage,sourceLanguage:targetLanguage,cached:false};
 }
 const entry={language:targetLanguage,text:translated.text,sourceLanguage:translated.sourceLanguage,translatedAt:new Date()};
 await Comment.updateOne({_id:target._id},[{$set:{translations:{$concatArrays:[{$filter:{input:{$ifNull:['$translations',[]]},as:'entry',cond:{$ne:['$$entry.language',targetLanguage]}}},[entry]]},originalLanguage:translated.sourceLanguage||'$originalLanguage'}}]);
 return {text:translated.text,translated:true,language:targetLanguage,sourceLanguage:translated.sourceLanguage,cached:false};
};
export const translateComment=async(req,res)=>{try{
 if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid comment'});
 const user=await User.findById(req.auth.sub).select('preferredLanguage').lean();
 const targetLanguage=normalizeLanguageCode(user?.preferredLanguage);
 if(!targetLanguage)return res.status(400).json({message:'Choose a valid preferred language in your profile.'});
 const target=await Comment.findById(req.params.id).select('commentbody deleted moderationStatus originalLanguage translations');
 if(!target||target.deleted||target.moderationStatus==='removed')return res.status(404).json({message:'Comment is unavailable'});
 return res.json(await translateCommentDocument(target,targetLanguage));
}catch(error){res.status(error.status||500).json({message:error.message||'Translation is unavailable right now. Please try again later.'});}};
export const translateComments=async(req,res)=>{try{
 const rawIds=req.body?.commentIds;
 if(!Array.isArray(rawIds)||rawIds.length>20||rawIds.some((id)=>!mongoose.isValidObjectId(id)))return res.status(400).json({message:'Provide up to 20 valid comment IDs'});
 const ids=[...new Set(rawIds.map(String))];
 const user=await User.findById(req.auth.sub).select('preferredLanguage').lean();
 const targetLanguage=normalizeLanguageCode(user?.preferredLanguage);
 if(!targetLanguage)return res.status(400).json({message:'Choose a valid preferred language in your profile.'});
 if(!process.env.GOOGLE_TRANSLATE_API_KEY)return res.status(503).json({message:'Comment translation is not configured'});
 const comments=await Comment.find({_id:{$in:ids},deleted:false,moderationStatus:{$ne:'removed'}}).select('commentbody deleted moderationStatus originalLanguage translations').lean();
 const byId=new Map(comments.map((item)=>[String(item._id),item]));
 const results=[];
 for(let offset=0;offset<ids.length;offset+=3){
  const group=await Promise.all(ids.slice(offset,offset+3).map(async(id)=>{
   const target=byId.get(id);if(!target)return {commentId:id,error:'Comment is unavailable'};
   try{return {commentId:id,...await translateCommentDocument(target,targetLanguage)};}
   catch(error){return {commentId:id,error:error.message||'Translation is unavailable'};}
  }));
  results.push(...group);
 }
 res.json({translations:results,language:targetLanguage});
}catch(error){res.status(error.status||500).json({message:error.message||'Translation is unavailable right now. Please try again later.'});}};
export const reportComment=async(req,res)=>{try{
 const {commentId,reason,details}=req.body;
 const allowedReasons=['spam','harassment','offensive content','misinformation','other'];
 if(!mongoose.isValidObjectId(commentId)||!allowedReasons.includes(String(reason||'').trim().toLowerCase()))return res.status(400).json({message:'Invalid comment report'});
 if(details!==undefined&&(typeof details!=='string'||details.length>1000))return res.status(400).json({message:'Report details must be 1000 characters or fewer'});
 const target=await Comment.findById(commentId);
 if(!target||target.deleted||target.moderationStatus==='removed')return res.status(404).json({message:'Comment is unavailable'});
 const reporterId=req.auth.sub;
 const report=await CommentReport.create({commentId,reporterId,reason:String(reason).trim().toLowerCase(),details:String(details||'').trim()});
 await Comment.findByIdAndUpdate(commentId,{$set:{moderationStatus:'reported'},$inc:{reportCount:1}});
 res.status(201).json({report});
}catch(e){if(e.code===11000)return res.status(409).json({message:'You have already reported this comment'});console.error('Comment report failed:',e);res.status(500).json({message:'Unable to submit report'});}};
export const reactComment=async(req,res)=>{try{
 const {type}=req.body,userId=String(req.auth?.sub||'');
 if(req.body.userId&&String(req.body.userId)!==userId)return res.status(403).json({message:'Forbidden: user identity mismatch'});
 if(!['like','dislike'].includes(type)||!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid reaction'});
 const c=await Comment.findById(req.params.id);
 if(!c||c.deleted||c.moderationStatus==='removed')return res.status(404).json({message:'Comment not found'});
 const alreadyReacted=(type==='like'?(c.likes||[]):(c.dislikes||[])).some(x=>String(x)===String(userId));
 const likes=(c.likes||[]).filter(x=>String(x)!==String(userId));
 const dislikes=(c.dislikes||[]).filter(x=>String(x)!==String(userId));
 if(!alreadyReacted)(type==='like'?likes:dislikes).push(userId);
 c.likes=likes;c.dislikes=dislikes;await c.save();
 res.json({likes:c.likes.length,dislikes:c.dislikes.length});
}catch(e){res.status(500).json({message:'Unable to react'});}};
export const saveProgress=async(req,res)=>{try{const {userId,videoId,seconds,duration}=req.body;if(String(userId)!==String(req.auth?.sub))return res.status(403).json({message:'Forbidden: user identity mismatch'});const elapsed=Number(seconds),total=Number(duration);if(!mongoose.isValidObjectId(videoId)||!Number.isFinite(elapsed)||!Number.isFinite(total)||elapsed<0||total<0||elapsed>total+2)return res.status(400).json({message:'Invalid progress payload'});const item=await WatchProgress.findOneAndUpdate({userId,videoId},{$set:{seconds:elapsed,duration:total,completed:total>0&&(elapsed/total)>=completionThreshold()}},{upsert:true,new:true});res.json(item);}catch(e){res.status(500).json({message:'Unable to save progress'});}};
export const getProgress=async(req,res)=>{try{if(String(req.query.userId)!==String(req.auth?.sub))return res.status(403).json({message:'Forbidden: user identity mismatch'});if(!mongoose.isValidObjectId(req.params.videoId))return res.status(400).json({message:'Invalid video'});const item=await WatchProgress.findOne({userId:req.query.userId,videoId:req.params.videoId});res.json(item||{seconds:0});}catch(e){res.status(500).json({message:'Unable to load progress'});}};
export const loginHistory=async(req,res)=>{try{const items=await LoginAudit.find({userId:req.params.userId}).select('-otpHash').sort({createdAt:-1}).limit(50);res.json(items);}catch(e){res.status(500).json({message:'Unable to load login history'});}};
export const activeSessions=async(req,res)=>{try{const sessions=await Session.find({userId:req.auth.sub,revokedAt:null,expiresAt:{$gt:new Date()}}).select('createdAt expiresAt').sort({createdAt:-1}).lean();res.json(sessions.map(session=>({...session,current:String(session._id)===String(req.session?._id)||session.jti===req.auth.jti})));}catch(e){res.status(500).json({message:'Unable to load sessions'});}};
export const revokeOtherSessions=async(req,res)=>{try{const result=await Session.updateMany({userId:req.auth.sub,jti:{$ne:req.auth.jti},revokedAt:null},{$set:{revokedAt:new Date()}});res.json({success:true,revoked:result.modifiedCount});}catch(e){res.status(500).json({message:'Unable to revoke other sessions'});}};

export const listPlaylists=async(req,res)=>{try{
 const playlists=await Playlist.find({ownerId:req.auth.sub}).select('_id name videoIds').sort({updatedAt:-1}).lean();
 res.json(playlists);
}catch(error){console.error('Unable to load playlists:',error);res.status(500).json({message:'Unable to load playlists'});}};

export const createPlaylist=async(req,res)=>{try{
 const body=req.body&&typeof req.body==='object'?req.body:{};
 const name=typeof body.name==='string'?body.name.trim():'';
 const videoId=body.videoId;
 if(!name||name.length>100)return res.status(400).json({message:'Playlist name must be between 1 and 100 characters'});
 if(!mongoose.isValidObjectId(videoId))return res.status(400).json({message:'Invalid video'});
 if(!await Video.exists({_id:videoId}))return res.status(404).json({message:'Video not found'});
 const playlist=await Playlist.create({ownerId:req.auth.sub,name,normalizedName:name.toLowerCase(),videoIds:[videoId]});
 res.status(201).json({playlist});
}catch(error){
 if(error.code===11000)return res.status(409).json({message:'A playlist with that name already exists'});
 console.error('Unable to create playlist:',error);res.status(500).json({message:'Unable to create playlist'});
}};

export const addVideoToPlaylist=async(req,res)=>{try{
 const {playlistId}=req.params;
 const body=req.body&&typeof req.body==='object'?req.body:{};
 const {videoId}=body;
 if(!mongoose.isValidObjectId(playlistId)||!mongoose.isValidObjectId(videoId))return res.status(400).json({message:'Invalid playlist or video'});
 if(!await Video.exists({_id:videoId}))return res.status(404).json({message:'Video not found'});
 const result=await Playlist.updateOne({_id:playlistId,ownerId:req.auth.sub},{$addToSet:{videoIds:videoId}});
 if(!result.matchedCount)return res.status(404).json({message:'Playlist not found'});
 res.json({success:true,added:result.modifiedCount>0});
}catch(error){console.error('Unable to add video to playlist:',error);res.status(500).json({message:'Unable to add video to playlist'});}};

export const reportVideo=async(req,res)=>{try{
 const {videoId}=req.params;
 const body=req.body&&typeof req.body==='object'?req.body:{};
 const {reason,details=''}=body;
 const normalizedReason=typeof reason==='string'?reason.trim().toLowerCase():'';
 if(!mongoose.isValidObjectId(videoId)||!videoReportReasons.includes(normalizedReason))return res.status(400).json({message:'Choose a valid report reason'});
 if(typeof details!=='string'||details.length>1000)return res.status(400).json({message:'Report details must be 1000 characters or fewer'});
 if(!await Video.exists({_id:videoId}))return res.status(404).json({message:'Video not found'});
 const report=await VideoReport.create({videoId,reporterId:req.auth.sub,reason:normalizedReason,details:details.trim()});
 res.status(201).json({success:true,reportId:report._id});
}catch(error){
 if(error.code===11000)return res.status(409).json({message:'You have already reported this video'});
 console.error('Unable to submit video report:',error);res.status(500).json({message:'Unable to submit video report'});
}};

export const markVideoNotInterested=async(req,res)=>{try{
 const {videoId}=req.params;
 if(!mongoose.isValidObjectId(videoId))return res.status(400).json({message:'Invalid video'});
 if(!await Video.exists({_id:videoId}))return res.status(404).json({message:'Video not found'});
 await VideoPreference.updateOne(
  {userId:req.auth.sub,videoId},
  {$setOnInsert:{userId:req.auth.sub,videoId,notInterested:true}},
  {upsert:true}
 );
 res.json({success:true});
}catch(error){
 if(error.code===11000)return res.json({success:true});
 console.error('Unable to save video preference:',error);res.status(500).json({message:'Unable to save video preference'});
}};

export const moderationQueue=async(req,res)=>{try{const status=['pending','reviewed','dismissed','actioned'].includes(req.query.status)?req.query.status:'pending';const reports=await CommentReport.find({status}).populate('commentId').populate('reporterId','name email').sort({createdAt:-1});res.json(reports);}catch(e){res.status(500).json({message:'Unable to load moderation queue'});}};

export const moderateComment=async(req,res)=>{try{
 const {action,reportId,note}=req.body;
 if(!['approve','reject','remove','dismiss'].includes(action)||!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid moderation action'});
 if(note!==undefined&&(typeof note!=='string'||note.length>1000))return res.status(400).json({message:'Moderation note must be 1000 characters or fewer'});
 const target=await Comment.findById(req.params.id);
 if(!target)return res.status(404).json({message:'Comment not found'});
 let report=null;
 if(reportId){
  if(!mongoose.isValidObjectId(reportId))return res.status(400).json({message:'Invalid report'});
  report=await CommentReport.findOne({_id:reportId,commentId:target._id});
  if(!report)return res.status(404).json({message:'Report not found'});
 }
 if(action==='approve'){target.deleted=false;target.moderationStatus='visible';}
 if(action==='reject'||action==='remove'){target.deleted=true;target.moderationStatus='removed';target.commentbody='[Comment removed by moderator]';target.mentions=[];target.translations=[];target.originalLanguage=null;}
 if(action!=='dismiss')await target.save();
 if(report){report.status=action==='dismiss'||action==='approve'?'dismissed':'actioned';await report.save();}
 else await CommentReport.updateMany({commentId:target._id,status:'pending'},{$set:{status:action==='dismiss'||action==='approve'?'dismissed':'actioned'}});
 await ModerationAction.create({commentId:target._id,reportId:report?._id,moderatorId:String(req.auth.sub),action,note:String(note||'').trim()});
 res.json({success:true,comment:target});
}catch(e){console.error('Comment moderation failed:',e);res.status(500).json({message:'Unable to moderate comment'});}};
