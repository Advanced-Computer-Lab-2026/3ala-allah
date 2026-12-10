import { useState } from 'react';
import api from '../api/api';
import { Badge, Button, Card, ErrorText, Loading, Page, inputClass, useApi } from '../ui';
const parts=[['final','Final'],['midterm','Midterm'],['quizzes','Quizzes'],['assignments','Assignments / project']];
const numberOrNull=value=>value===''||value==null?null:Number(value);
const round=value=>Math.round((value+Number.EPSILON)*100)/100;
function preview(components,target){
 const weightOf=key=>Number(components[key].weight)||0;
 const targetValue=numberOrNull(target);
 const earnedOf=key=>{const earned=numberOrNull(components[key].earned);const total=numberOrNull(components[key].total);return earned==null||total==null||total<=0?null:(earned/total)*weightOf(key)};
 const earned=parts.reduce((sum,[key])=>sum+(earnedOf(key)??0),0);
 const maximum=parts.reduce((sum,[key])=>sum+(earnedOf(key)??weightOf(key)),0);
 const final=components.final;const other=parts.filter(([key])=>key!=='final').reduce((sum,[key])=>sum+(earnedOf(key)??0),0);
 const required=weightOf('final')>0&&numberOrNull(final.earned)==null&&targetValue!=null?Math.max(0,((targetValue-other)/weightOf('final'))*100):null;
 const total=numberOrNull(final.total);
 return {earned:round(earned),maximum:round(maximum),finalPercent:required==null?null:round(required),finalMark:required==null||total==null?null:round(required/100*total),weight:parts.reduce((sum,[key])=>sum+weightOf(key),0)};
}
export default function GradeCalculatorPage(){
 const {data,error,loading,reload}=useApi('/grade-calculator');const [drafts,setDrafts]=useState({});const [targets,setTargets]=useState({});const [errors,setErrors]=useState({});
 const edit=(course,key,field,value)=>setDrafts(d=>({...d,[course.course_code]:{...(d[course.course_code]||course.components),[key]:{...((d[course.course_code]||course.components)[key]),[field]:value}}}));
 const save=async course=>{setErrors(e=>({...e,[course.course_code]:''}));try{await api.put(`/grade-calculator/${encodeURIComponent(course.course_code)}`,{components:drafts[course.course_code]||course.components,target_percent:Number(targets[course.course_code]??course.target_percent)});await reload();setDrafts(d=>{const n={...d};delete n[course.course_code];return n;});setTargets(t=>{const n={...t};delete n[course.course_code];return n;});}catch(e){setErrors(x=>({...x,[course.course_code]:e.response?.data?.message||'Could not save. Check your values.'}));}};
 return <Page title="Grade calculator" subtitle={data?.term?`Your current courses for ${data.term.name}. Marks are saved to your account.`:'See your current course standing and what you need on the final.'}>
 {loading&&<Loading/>}<ErrorText>{error}</ErrorText>{data?.courses?.length===0&&<Card><p className="text-sm text-gray-600">No courses were found in your current schedule.</p></Card>}
 <div className="grid gap-4">{data?.courses?.map(c=>{const vals=drafts[c.course_code]||c.components;const target=targets[c.course_code]??c.target_percent;const result=preview(vals,target);return <Card key={c.course_code} title={`${c.course_code} · ${c.course_name}`} actions={<Badge tone="primary">{result.earned}% earned</Badge>}>
 <div className="mb-4 grid gap-3 sm:grid-cols-2"><p className="text-sm text-gray-600">Earned so far: <strong>{result.earned}%</strong></p><p className="text-sm text-gray-600">Maximum possible: <strong>{result.maximum}%</strong></p></div>
 <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-gray-600"><th className="py-2">Assessment</th><th>Weight %</th><th>Your mark</th><th>Paper total</th></tr></thead><tbody>{parts.map(([k,label])=><tr key={k} className="border-b border-gray-100"><td className="py-2 pr-3">{label}</td><td><input aria-label={`${label} weight for ${c.course_code}`} className={`${inputClass} my-1 w-24`} type="number" min="0" max="100" step="0.1" value={vals[k].weight} onChange={e=>edit(c,k,'weight',e.target.value)}/></td><td><input aria-label={`${label} mark for ${c.course_code}`} className={`${inputClass} my-1 w-24`} type="number" min="0" step="0.01" value={vals[k].earned??''} onChange={e=>edit(c,k,'earned',e.target.value)} placeholder="Not graded"/></td><td><input aria-label={`${label} paper total for ${c.course_code}`} className={`${inputClass} my-1 w-24`} type="number" min="0" step="0.01" value={vals[k].total??''} onChange={e=>edit(c,k,'total',e.target.value)} placeholder="Total"/></td></tr>)}</tbody></table></div>
 <div className="mt-4 flex flex-wrap items-end gap-3"><label className="text-sm text-gray-600">Target course percentage<input aria-label={`Target for ${c.course_code}`} type="number" min="0" max="100" step="0.1" value={target} onChange={e=>setTargets(t=>({...t,[c.course_code]:e.target.value}))} className={`${inputClass} mt-1 w-32`}/></label><div className="text-sm text-gray-700">Final needed: <strong>{result.finalPercent==null?(Number(vals.final.weight)===0?'Not applicable':numberOrNull(vals.final.earned)!=null?'Already graded':'Enter target percentage'):result.finalMark==null?'Enter final paper total':`${result.finalMark} / ${vals.final.total}`}</strong>{result.finalPercent!=null&&<span className="ml-2 text-gray-500">({result.finalPercent}% of paper)</span>}</div><Button onClick={()=>save(c)}>Save grades</Button><span className="text-xs text-gray-500">Weights: {result.weight}% (must total 100%)</span></div>
 {errors[c.course_code]&&<p role="alert" className="mt-3 text-sm text-error-text">{errors[c.course_code]}</p>}</Card>})}</div></Page>;
}
