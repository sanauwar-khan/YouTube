import comment from '../Modals/comment.js';
import mongoose from 'mongoose';
import User from '../Modals/Auth.js';
import Video from '../Modals/video.js';
import { validateComment } from '../lib/commentValidation.js';
import { sortComments } from '../lib/commentSorting.js';
import { claimCommentSubmission, releaseCommentSubmission } from '../lib/commentDeduplication.js';
import { resolveCommentMentions } from '../lib/commentMentions.js';
import { normalizeLanguageCode } from '../lib/commentTranslation.js';

const commentVersionFilter = (version) => version === 0
 ? { $or: [{ version: 0 }, { version: { $exists: false } }] }
 : { version };

export const postcomment=async(req,res)=>{try{
 if(String(req.body.userid)!==String(req.auth.sub))return res.status(403).json({message:'Forbidden: user identity mismatch'});
 const checked=validateComment(req.body.commentbody);if(checked.error)return res.status(400).json({message:checked.error});
 if(!mongoose.isValidObjectId(req.body.videoid))return res.status(400).json({message:'Invalid video'});
 if(!await Video.exists({_id:req.body.videoid}))return res.status(404).json({message:'Video not found'});
 if(req.body.parentId&&!mongoose.isValidObjectId(req.body.parentId))return res.status(400).json({message:'Invalid reply target'});
 if(req.body.parentId){const parent=await comment.findById(req.body.parentId);if(!parent||String(parent.videoid)!==String(req.body.videoid)||parent.deleted||parent.moderationStatus==='removed')return res.status(400).json({message:'Reply target is unavailable'});}
 const userId=String(req.auth.sub),now=Date.now();
 const resolved=await resolveCommentMentions(checked.text);if(resolved.error)return res.status(400).json({message:resolved.error});
 const duplicate=await comment.findOne({userid:userId,videoid:req.body.videoid,commentbody:checked.text,createdAt:{$gte:new Date(now-60000)}});
 if(duplicate)return res.status(409).json({message:'Duplicate comment detected'});
 const claim=await claimCommentSubmission(userId,req.body.videoid,checked.text,now);
 if(!claim)return res.status(409).json({message:'Duplicate comment detected'});
 let doc;
 try{const user=await User.findById(userId).select('name location preferredLanguage');doc=await comment.create({userid:userId,videoid:req.body.videoid,commentbody:checked.text,usercommented:user?.name||'',location:user?.location||'',parentId:req.body.parentId||null,mentions:resolved.mentions,originalLanguage:normalizeLanguageCode(user?.preferredLanguage)||undefined});}
 catch(error){await releaseCommentSubmission(claim);throw error;}
 const populated=await comment.findById(doc._id).populate('userid','name image username');
 res.status(201).json({comment:true,result:populated});
}catch(e){console.error('Comment creation failed:',e);res.status(500).json({message:'Unable to post comment'});}};
export const getallcomment=async(req,res)=>{try{
 if(!mongoose.isValidObjectId(req.params.videoid))return res.status(400).json({message:'Invalid video'});
 const rows=await comment.find({videoid:req.params.videoid}).populate('userid','name image username').lean();
 for(const row of rows){if(row.moderationStatus==='removed'){row.commentbody='This comment was removed by moderation.';row.deleted=true;row.mentions=[];}}
 res.json(sortComments(rows,String(req.query.sort||'newest')));
}catch(e){res.status(500).json({message:'Unable to load comments'});}};
export const deletecomment=async(req,res)=>{try{
 if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid comment'});
 const doc=await comment.findOne({_id:req.params.id,userid:req.auth.sub,deleted:false});
 if(!doc){const exists=await comment.exists({_id:req.params.id});return res.status(exists?403:404).json({message:exists?'Not your comment':'Comment not found'});}
 if(Date.now()-new Date(doc.createdAt).getTime()>15*60*1000)return res.status(403).json({message:'Delete window has expired'});
 const deleted=await comment.findOneAndUpdate({_id:doc._id,userid:req.auth.sub,...commentVersionFilter(doc.version||0),deleted:false},{$set:{deleted:true,commentbody:'This comment has been deleted.',mentions:[],translations:[],originalLanguage:null},$inc:{version:1}},{new:true});
 if(!deleted)return res.status(409).json({message:'This comment changed elsewhere. Reload and try again.'});
 res.json({comment:true});
}catch(e){res.status(500).json({message:'Unable to delete comment'});}};
export const editcomment=async(req,res)=>{try{
 if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid comment'});
 const checked=validateComment(req.body.commentbody);if(checked.error)return res.status(400).json({message:checked.error});
 const doc=await comment.findOne({_id:req.params.id,userid:req.auth.sub,deleted:false});
 if(!doc){const exists=await comment.exists({_id:req.params.id});return res.status(exists?403:404).json({message:exists?'Not your comment':'Comment not found'});}
 if(Date.now()-new Date(doc.createdAt).getTime()>15*60*1000)return res.status(403).json({message:'Edit window has expired'});
 const expectedVersion=Number(req.body.expectedVersion);
 const versionProvided=Number.isInteger(expectedVersion)&&expectedVersion>=0;
 if(!versionProvided)return res.status(400).json({message:'Reload the latest comment before editing.'});
 const resolved=await resolveCommentMentions(checked.text);if(resolved.error)return res.status(400).json({message:resolved.error});
 const filter={_id:doc._id,userid:req.auth.sub,...commentVersionFilter(expectedVersion),deleted:false};
 const updated=await comment.findOneAndUpdate(filter,{$set:{commentbody:checked.text,mentions:resolved.mentions,translations:[],originalLanguage:null,edited:true,editedAt:new Date()},$inc:{version:1},$push:{history:{body:doc.commentbody,editedAt:new Date()}}},{new:true});
 if(!updated)return res.status(409).json({message:'This comment changed elsewhere. Reload the latest comment and try again.'});res.json(updated);
}catch(e){console.error('Comment edit failed:',e);res.status(500).json({message:'Unable to edit comment'});}};
export const getCommentHistory=async(req,res)=>{try{if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid comment'});const doc=await comment.findById(req.params.id).select('userid history');if(!doc)return res.status(404).json({message:'Comment not found'});if(String(doc.userid)!==String(req.auth.sub)&&req.auth.admin!==true)return res.status(403).json({message:'Not authorized to view comment history'});res.json(doc.history);}catch(e){res.status(500).json({message:'Unable to load comment history'});}};
