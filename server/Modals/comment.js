import mongoose from 'mongoose';
const commentschema = new mongoose.Schema({
 userid:{type:mongoose.Schema.Types.ObjectId,ref:'user',required:true}, videoid:{type:mongoose.Schema.Types.ObjectId,ref:'videofiles',required:true},
 commentbody:{type:String,required:true,maxlength:1000}, usercommented:String, location:String, parentId:{type:mongoose.Schema.Types.ObjectId,ref:'comment',default:null},
 mentions:[{userId:{type:mongoose.Schema.Types.ObjectId,ref:'user',required:true},username:{type:String,required:true,maxlength:40}}],
 translations:[{language:{type:String,required:true,maxlength:20},text:{type:String,required:true,maxlength:5000},sourceLanguage:{type:String,maxlength:20},translatedAt:{type:Date,default:Date.now}}],
 originalLanguage:{type:String,maxlength:20}, version:{type:Number,default:0},
 likes:[{type:mongoose.Schema.Types.ObjectId,ref:'user'}], dislikes:[{type:mongoose.Schema.Types.ObjectId,ref:'user'}], edited:{type:Boolean,default:false}, editedAt:Date, history:[{body:String,editedAt:Date}], moderationStatus:{type:String,enum:['visible','reported','removed'],default:'visible'}, reportCount:{type:Number,default:0}, deleted:{type:Boolean,default:false}
},{timestamps:true});
commentschema.index({videoid:1,createdAt:-1});
export default mongoose.model('comment',commentschema);
