"use server";
import { notFound,redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
async function client(){
 if(process.env.BUILDMAP_EXECUTION_MAP_QA!=="1") notFound();
 const db=await createClient();
 if(!(await db.auth.getUser()).data.user) notFound();
 return db;
}
function finish(p:string,error:boolean){ redirect("/projects/"+encodeURIComponent(p)+"/execution"+(error?"?status=error":"")); }
export async function approveRoadmap(p:string,data:FormData){
 const db=await client(); let milestones;
 try{milestones=JSON.parse(String(data.get("definition")??""));}catch{finish(p,true);return;}
 const r=await db.rpc("em_approve_roadmap",{p_project_id:p,p_title:String(data.get("title")??""),p_milestones:milestones});finish(p,!!r.error);
}
export async function recordEvidence(p:string,c:string,data:FormData){
 const db=await client(); const own=await db.from("em_criteria").select("id").eq("project_id",p).eq("id",c).maybeSingle();
 if(!own.data){finish(p,true);return;}
 const r=await db.rpc("em_record_manual_evidence",{p_criterion_id:c,p_outcome:String(data.get("outcome")??""),p_reason:String(data.get("reason")??"")});finish(p,!!r.error);
}
export async function acknowledgeFinding(p:string,c:string,e:string|null){
 const db=await client(); const own=await db.from("em_criteria").select("id").eq("project_id",p).eq("id",c).maybeSingle();
 if(!own.data){finish(p,true);return;}
 const r=await db.rpc("em_acknowledge_finding",{p_criterion_id:c,p_expected_evidence_id:e});finish(p,!!r.error);
}
