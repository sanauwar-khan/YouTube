import mongoose from 'mongoose';
const schema = new mongoose.Schema({ userId:{type:mongoose.Schema.Types.ObjectId,ref:'user',required:true,index:true}, ip:String, userAgent:String, browser:String, os:String, deviceType:String, deviceModel:String, city:String, state:String, country:String, isAdmin:{type:Boolean,default:false}, verified:{type:Boolean,default:false}, otpHash:String, otpExpiresAt:Date, otpAttempts:{type:Number,default:0}, trustedUntil:Date, status:{type:String,default:'success'} },{timestamps:true});
export default mongoose.model('loginaudit',schema);
