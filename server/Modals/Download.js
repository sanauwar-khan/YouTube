import mongoose from 'mongoose';
const schema = new mongoose.Schema({ userId:{type:mongoose.Schema.Types.ObjectId,ref:'user',required:true,index:true}, videoId:{type:mongoose.Schema.Types.ObjectId,ref:'videofiles',required:true}, downloadedAt:{type:Date,default:Date.now}, status:{type:String,enum:['pending','authorized','started','in_progress','completed','failed','interrupted','expired'],default:'authorized'}, inProgress:{type:Boolean,default:true}, size:Number, plan:String, ip:String, userAgent:String, deviceId:String, quotaReserved:{type:Boolean,default:false}, quotaDayStart:Date, expiresAt:Date },{timestamps:true});
schema.index({userId:1,videoId:1,downloadedAt:-1});
schema.index({userId:1,videoId:1},{unique:true,partialFilterExpression:{inProgress:true}});
schema.index({userId:1,expiresAt:1,status:1});
export default mongoose.model('download',schema);
