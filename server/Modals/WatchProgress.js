import mongoose from 'mongoose';
const schema = new mongoose.Schema({ userId:{type:mongoose.Schema.Types.ObjectId,ref:'user',required:true}, videoId:{type:mongoose.Schema.Types.ObjectId,ref:'videofiles',required:true}, seconds:{type:Number,default:0}, duration:{type:Number,default:0}, completed:{type:Boolean,default:false} },{timestamps:true});
schema.index({userId:1,videoId:1},{unique:true});
export default mongoose.model('watchprogress',schema);
