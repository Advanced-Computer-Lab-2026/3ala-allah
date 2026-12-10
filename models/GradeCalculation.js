const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const component = new mongoose.Schema({ weight: { type:Number, required:true, min:0, max:100 }, earned: { type:Number, default:null, min:0 }, total: { type:Number, default:null, min:0 } }, { _id:false });
const schema = new mongoose.Schema({ _id:{type:String,default:()=>randomUUID()}, student_id:{type:String,required:true}, term_id:{type:String,required:true}, course_code:{type:String,required:true}, course_name:{type:String,required:true}, components:{ final:{type:component,required:true}, midterm:{type:component,required:true}, quizzes:{type:component,required:true}, assignments:{type:component,required:true} }, target_percent:{type:Number,default:60,min:0,max:100} }, {collection:'grade_calculations',timestamps:true});
schema.index({student_id:1,term_id:1,course_code:1},{unique:true});
module.exports=mongoose.models.GradeCalculation||mongoose.model('GradeCalculation',schema);
