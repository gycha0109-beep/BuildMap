"use client";
import {useState} from "react";
type C={title:string;required:boolean;source:"manual"|"github"};
type M={title:string;weight:number;criteria:C[]};
const blank=():M=>({title:"",weight:1,criteria:[{title:"",required:true,source:"manual"}]});
export function RoadmapForm({action}:{action:(data:FormData)=>void|Promise<void>}){
 const [ms,setMs]=useState<M[]>([blank()]);
 const patch=(i:number,p:Partial<M>)=>setMs(xs=>xs.map((m,j)=>j===i?{...m,...p}:m));
 const criterion=(i:number,k:number,p:Partial<C>)=>patch(i,{criteria:ms[i].criteria.map((c,j)=>k===j?{...c,...p}:c)});
 return <form action={action} className="page-stack">
  <label>Roadmap title <input name="title" required maxLength={200}/></label>
  {ms.map((m,i)=><fieldset key={i} className="panel"><legend>Milestone {i+1}</legend>
   <label>Title <input required maxLength={200} value={m.title} onChange={e=>patch(i,{title:e.target.value})}/></label>
   <label>Weight <input type="number" min={1} max={1000} required value={m.weight} onChange={e=>patch(i,{weight:Number(e.target.value)})}/></label>
   {m.criteria.map((c,k)=><div key={k}><label>Completion criterion <input required maxLength={500} value={c.title} onChange={e=>criterion(i,k,{title:e.target.value})}/></label>
   <label><input type="checkbox" checked={c.required} onChange={e=>criterion(i,k,{required:e.target.checked})}/> Required</label>
   <label>Evidence <select value={c.source} onChange={e=>criterion(i,k,{source:e.target.value==="github"?"github":"manual"})}><option value="manual">Owner confirmation</option><option value="github">Independent GitHub check (not connected yet)</option></select></label>
   {m.criteria.length>1&&<button type="button" onClick={()=>patch(i,{criteria:m.criteria.filter((_,j)=>j!==k)})}>Remove criterion</button>}</div>)}
   {m.criteria.length<50&&<button type="button" onClick={()=>patch(i,{criteria:[...m.criteria,{title:"",required:true,source:"manual"}]})}>Add criterion</button>}
   {ms.length>1&&<button type="button" onClick={()=>setMs(xs=>xs.filter((_,j)=>j!==i))}>Remove milestone</button>}
  </fieldset>)}
  {ms.length<50&&<button type="button" onClick={()=>setMs(xs=>[...xs,blank()])}>Add milestone</button>}
  <input type="hidden" name="definition" value={JSON.stringify(ms)}/>
  <button type="submit" className="button" disabled={ms.some(m=>!m.criteria.some(c=>c.required))}>Approve and save this revision</button>
 </form>;
}
