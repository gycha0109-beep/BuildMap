import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { approveRoadmap, recordEvidence, acknowledgeFinding } from "./actions";
import { RoadmapForm } from "./roadmap-form";

type Progress = { revision_id: string; revision_no: number; title: string; state: string; percent: number|null; required_count: number; passed_count: number; unknown_count: number };
type Criterion = { id: string; milestone_id:string; title:string; required:boolean; source:string; state:string; evidence_id:string|null; reason:string|null; recorded_at:string|null };
type Milestone = { id:string;title:string;weight:number };
type Finding = { criterion_id:string;title:string;state:string;evidence_id:string|null;acknowledged_at:string|null };
const labels:Record<string,string>={PASS:"Confirmed",FAIL:"Not met",UNKNOWN:"Evidence missing",PENDING:"Pending"};
export default async function ExecutionMapPage({params,searchParams}:{params:Promise<{projectId:string}>;searchParams:Promise<{revision?:string;status?:string}>}) {
  if(process.env.BUILDMAP_EXECUTION_MAP_QA!=="1") notFound();
  const {projectId}=await params;
  const {revision,status}=await searchParams;
  const db=await createClient();
  const user=await db.auth.getUser();
  if(!user.data.user) notFound();
  const result=await db.from("em_progress").select("*").eq("project_id",projectId).order("revision_no",{ascending:false});
  const revisions=(result.data??[]) as Progress[];
  const current=revision?revisions.find(r=>r.revision_id===revision):revisions[0];
  if(revision&&!current) notFound();
  const latest=current?.revision_id===revisions[0]?.revision_id;
  const path="/projects/"+projectId+"/execution";
  const m= current?await db.from("em_milestones").select("id,title,weight").eq("revision_id",current.revision_id).order("position"):{data:[],error:null};
  const c= current?await db.from("em_criterion_status").select("id,milestone_id,title,required,source,state,evidence_id,reason,recorded_at").eq("revision_id",current.revision_id).order("position"):{data:[],error:null};
  const f= current?await db.from("em_review_inbox").select("criterion_id,title,state,evidence_id,acknowledged_at").eq("revision_id",current.revision_id):{data:[],error:null};
  const failed=Boolean(result.error||m.error||c.error||f.error);
  return <div className="page-stack em-slice">
    <header><p className="eyebrow">Execution Map · QA</p><h2>Roadmap and verification</h2><p>Progress comes from confirmed completion criteria. Approval of a roadmap or acknowledgment of a finding does not approve a Decision.</p></header>
    {status==="error"&&<div className="alert error">Could not save. Check your input and latest revision.</div>}
    {failed?<div className="alert error">Cannot load execution records. No progress is inferred.</div>:<>
      <nav className="row" aria-label="Roadmap revisions">{revisions.map(r=><Link key={r.revision_id} href={path+"?revision="+r.revision_id} className="button secondary">Revision {r.revision_no}: {r.title}</Link>)}</nav>
      {current?<section className="hero-card"><h3>{current.title}</h3><p>{latest?"Current approved roadmap":"Historical approved roadmap (read-only)"}</p><h2>{current.state==="CALCULABLE"?current.percent+"%":"Not calculable"}</h2><p>{current.passed_count} / {current.required_count} required criteria confirmed · {current.unknown_count} unknown</p></section>:<p>No roadmap approved; progress is not calculable.</p>}
      {(m.data as Milestone[]).map(milestone=><section className="panel" key={milestone.id}><h3>{milestone.title} · Weight {milestone.weight}</h3>{(c.data as Criterion[]).filter(s=>s.milestone_id===milestone.id).map(s=><div key={s.id} className="page-stack em-slice"><h4>{s.title} ({s.required?"Required":"Optional"})</h4><p>{labels[s.state]??"Evidence missing"} · {s.source==="manual"?"Owner confirmation":"Independent GitHub evidence required"}</p>{s.reason&&<p>{s.reason}</p>}{latest&&s.source==="manual"&&<form action={recordEvidence.bind(null,projectId,s.id)}><label>Reason / evidence <input name="reason" required maxLength={2000}/></label><label>Result <select name="outcome" required><option value="PASS">Confirm met</option><option value="FAIL">Confirm not met</option></select></label><button className="button" type="submit">Record explicit result</button></form>}</div>)}</section>)}
      <section className="panel"><h3>Verification inbox</h3><p>Reviewing a finding does not change its verification state, progress or Decision approval.</p>{!(f.data as Finding[]).length&&<p>No outstanding required findings for this revision.</p>}{(f.data as Finding[]).map(s=><div key={s.criterion_id}><strong>{s.title}</strong> · {labels[s.state]} {s.acknowledged_at?<span>· Seen</span>:latest&&<form action={acknowledgeFinding.bind(null,projectId,s.criterion_id,s.evidence_id)}><button type="submit" className="button secondary">Acknowledge finding</button></form>}</div>)}</section>
      <section className="panel"><h3>Approve a new roadmap revision</h3><p>Prior revisions and their verification records remain unchanged.</p><RoadmapForm action={approveRoadmap.bind(null,projectId)}/></section>
    </>}
  </div>;
}
