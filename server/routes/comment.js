import express from 'express';
import {deletecomment,getallcomment,postcomment,editcomment,getCommentHistory} from '../controllers/comment.js';
import {requireAuth,requireUser} from '../middleware/auth.js';
import {commentDeleteLimit,commentEditLimit,commentSubmissionLimit} from '../lib/commentAbuseProtection.js';
const routes=express.Router();
routes.get('/history/:id',requireAuth,getCommentHistory);routes.get('/:videoid',getallcomment);routes.post('/postcomment',requireAuth,commentSubmissionLimit,requireUser,postcomment);routes.delete('/deletecomment/:id',requireAuth,commentDeleteLimit,requireUser,deletecomment);routes.post('/editcomment/:id',requireAuth,commentEditLimit,requireUser,editcomment);
export default routes;
