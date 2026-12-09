const GradeCalculation=require('../models/GradeCalculation');
const {loadSchedule,loadAdvisingSchedule}=require('./scheduleService');
const {HttpError}=require('./httpError');
const KEYS=['final','midterm','quizzes','assignments'];
const DEFAULTS={final:40,midterm:30,quizzes:15,assignments:15};
function calculate(row){
 const c=row.components; const weight=KEYS.reduce((s,k)=>s+c[k].weight,0);
 const earned=KEYS.reduce((s,k)=>s+(c[k].earned==null||c[k].total==null?0:(c[k].earned/c[k].total)*c[k].weight),0);
 const final=c.final; const other=KEYS.filter(k=>k!=='final').reduce((s,k)=>s+(c[k].earned==null||c[k].total==null?0:(c[k].earned/c[k].total)*c[k].weight),0);
 const possible=KEYS.reduce((s,k)=>s+(c[k].earned==null?c[k].weight:(c[k].earned/c[k].total)*c[k].weight),0);
 const required=final.weight>0&&final.earned==null?Math.max(0,((row.target_percent-other)/final.weight)*100):null;
 return {...row.toObject(),earned_percent:round(earned),maximum_percent:round(possible),final_paper_percent_needed:required==null?null:round(required),final_paper_mark_needed:required==null||final.total==null?null:round(required/100*final.total),weights_total:weight};
}
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
async function listFor(userId){
 const profile=await require('../models/StudentProfile').findById(userId).lean(); if(!profile)throw new HttpError(409,'A student profile is required.');
 const schedule=profile.student_type==='NORMAL'?await loadSchedule(userId):await loadAdvisingSchedule(userId);
 if(!schedule)return {term:null,courses:[]};
 const termId=schedule.term?.term_id; const courses=schedule.courses||[];
 const existing=await GradeCalculation.find({student_id:userId,term_id:termId}).lean();
 const byCode=new Map(existing.map(x=>[x.course_code,x]));
 const result=[];
 for(const course of courses){
  let row=byCode.get(course.course_code);
  if(!row){row=await GradeCalculation.create({student_id:userId,term_id:termId,course_code:course.course_code,course_name:course.course_name,components:Object.fromEntries(KEYS.map(k=>[k,{weight:DEFAULTS[k],earned:null,total:null}]))});}
  else if(row.course_name!==course.course_name){await GradeCalculation.updateOne({_id:row._id},{ $set:{course_name:course.course_name}});row.course_name=course.course_name;}
  result.push(calculate(GradeCalculation.hydrate(row)));
 }
 return {term:schedule.term,courses:result};
}
async function update(userId,code,body){
 const current=await listFor(userId);const course=current.courses.find(c=>c.course_code===code);if(!course)throw new HttpError(404,'That course is not in your current schedule.');
 const components=body.components;
 if(!components||!KEYS.every(k=>components[k]))throw new HttpError(400,'Provide final, midterm, quizzes and assignments.');
 let sum=0;const clean={};
 for(const k of KEYS){const x=components[k];const w=Number(x.weight);const earned=x.earned===''||x.earned==null?null:Number(x.earned);const total=x.total===''||x.total==null?null:Number(x.total);
  if(!Number.isFinite(w)||w<0||w>100)throw new HttpError(400,`${k}: weight must be between 0 and 100.`);sum+=w;
  if((earned!=null&&(!Number.isFinite(earned)||!Number.isFinite(total)||total<=0||earned<0||earned>total))||(earned==null&&total!=null&&(!Number.isFinite(total)||total<=0)))throw new HttpError(400,`${k}: enter a valid mark from 0 up to its paper total, or leave the mark blank and enter a positive paper total.`);
  clean[k]={weight:w,earned,total};
 }
 if(Math.abs(sum-100)>0.000001)throw new HttpError(400,'Assessment weights must add up to 100%.');
 const target=Number(body.target_percent);if(!Number.isFinite(target)||target<0||target>100)throw new HttpError(400,'Target must be between 0 and 100%.');
 const row=await GradeCalculation.findOneAndUpdate({student_id:userId,term_id:course.term_id,course_code:code},{$set:{components:clean,target_percent:target,course_name:course.course_name}},{returnDocument:'after',runValidators:true});
 if(!row)throw new HttpError(404,'Grade calculation not found.');return calculate(row);
}
module.exports={listFor,update,calculate,KEYS,DEFAULTS};
