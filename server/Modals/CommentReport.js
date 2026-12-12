import mongoose from 'mongoose';
const schema = new mongoose.Schema({ commentId:{type:mongoose.Schema.Types.ObjectId,ref:'comment',required:true}, reporterId:{type:mongoose.Schema.Types.ObjectId,ref:'user',required:true}, reason:{type:String,enum:['spam','harassment','offensive content','misinformation','other'],required:true}, details:String, status:{type:String,enum:['pending','reviewed','dismissed','actioned'],default:'pending'} },{timestamps:true});
schema.index({commentId:1,reporterId:1},{unique:true});
export default mongoose.model('commentreport',schema);
