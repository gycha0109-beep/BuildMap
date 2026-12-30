"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {ensureBuilderContext} from "@/lib/buildmap/account";
import {createClient} from "@/lib/supabase/server";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const states=new Set(["idea","building","testing","beta","operating","paused","ended"]);
const projectPath=(id:string,suffix="",error?:string)=>`/projects/${id}${suffix}${error?"?error="+error:""}`;
async function context(projectId:string){
 const sb=await createClient(),auth=await sb.auth.getUser();
 if(!auth.data.user)redirect("/login");
 const c=await ensureBuilderContext(sb,auth.data.user);
 const project=await sb.from("projects").select("id").eq("id",projectId).eq("owner_builder_profile_id",c.builderProfileId).is("archived_at",null).maybeSingle();
 if(project.error||!project.data)redirect("/projects?error=project-access");
 return {sb,builderId:c.builderProfileId};
}
function touch(id:string){for(const p of ["/dashboard","/projects",`/projects/${id}`,`/projects/${id}/workspace`,`/projects/${id}/workspace/review`,`/projects/${id}/decisions`])revalidatePath(p);}
export async function updateProjectDetailsAction(projectId:string,formData:FormData){
 const title=String(formData.get("title")??"").trim(),description=String(formData.get("description")??"").trim(),state=String(formData.get("lifecycleStatus")??"");
 if(!title||title.length>120||description.length>280||!states.has(state))redirect(projectPath(projectId,"","project-details-invalid"));
 const {sb,builderId}=await context(projectId);
 const result=await sb.from("projects").update({title,one_line_description:description||null,lifecycle_status:state}).eq("id",projectId).eq("owner_builder_profile_id",builderId).is("archived_at",null).select("id").maybeSingle();
 if(result.error||!result.data)redirect(projectPath(projectId,"","project-details-save"));
 touch(projectId);redirect(projectPath(projectId)+"?updated=project-details");
}
export async function archiveProjectAction(projectId:string,formData:FormData){
 if(formData.get("confirm")!=="archive")redirect(projectPath(projectId,"","project-archive-confirm"));
 const {sb}=await context(projectId),result=await sb.rpc("set_my_project_archive",{p_project_id:projectId,p_archive:true});
 if(result.error||result.data!==true)redirect(projectPath(projectId,"","project-archive-connected"));
 touch(projectId);redirect("/projects?updated=project-archived");
}
export async function restoreArchivedProjectAction(formData:FormData){
 const id=String(formData.get("projectId")??"");if(!uuid.test(id))redirect("/projects?error=project-restore");
 const sb=await createClient(),auth=await sb.auth.getUser();if(!auth.data.user)redirect("/login");
 const result=await sb.rpc("set_my_project_archive",{p_project_id:id,p_archive:false});
 if(result.error||result.data!==true)redirect("/projects?error=project-restore");
 touch(id);redirect("/projects?updated=project-restored");
}
async function editableNote(projectId:string,noteId:string){
 const {sb,builderId}=await context(projectId);
 if(!uuid.test(noteId))redirect(projectPath(projectId,"/workspace","note-invalid"));
 const n=await sb.from("rough_notes").select("id,source_feedback_id").eq("id",noteId).eq("project_id",projectId).eq("author_builder_profile_id",builderId).is("converted_to_change_card_at",null).is("archived_at",null).maybeSingle();
 const src=await sb.from("capture_source_refs").select("id").eq("rough_note_id",noteId).limit(1);
 const draft=await sb.from("ai_structured_drafts").select("id").eq("rough_note_id",noteId).is("archived_at",null).limit(1);
 if(n.error||!n.data||n.data.source_feedback_id||src.error||src.data?.length||draft.error||draft.data?.length)redirect(projectPath(projectId,"/workspace","note-linked"));
 return {sb,builderId};
}
export async function updatePersonalNoteAction(projectId:string,formData:FormData){
 const noteId=String(formData.get("noteId")??""),body=String(formData.get("body")??"").trim();
 if(!body||body.length>10000)redirect(projectPath(projectId,"/workspace","note-invalid"));
 const {sb,builderId}=await editableNote(projectId,noteId);
 const result=await sb.rpc("update_my_personal_note",{p_project_id:projectId,p_note_id:noteId,p_body:body,p_archive:false});
 if(result.error||result.data!==true)redirect(projectPath(projectId,"/workspace","note-linked"));
 touch(projectId);redirect(projectPath(projectId,"/workspace")+"?updated=note-edited");
}
export async function archivePersonalNoteAction(projectId:string,formData:FormData){
 const noteId=String(formData.get("noteId")??"");if(formData.get("confirm")!=="archive")redirect(projectPath(projectId,"/workspace","note-invalid"));
 const {sb}=await editableNote(projectId,noteId);
 const result=await sb.rpc("update_my_personal_note",{p_project_id:projectId,p_note_id:noteId,p_body:null,p_archive:true});
 if(result.error||result.data!==true)redirect(projectPath(projectId,"/workspace","note-linked"));
 touch(projectId);redirect(projectPath(projectId,"/workspace")+"?updated=note-archived");
}
export async function createDecisionRevisionAction(projectId:string,formData:FormData){
 const prior=String(formData.get("changeCardId")??"");if(!uuid.test(prior))redirect(projectPath(projectId,"/decisions","revision-invalid"));
 const {sb}=await context(projectId),result=await sb.rpc("create_my_decision_revision",{p_project_id:projectId,p_prior_id:prior});
 if(result.error||typeof result.data!=="string"||!uuid.test(result.data))redirect(projectPath(projectId,"/decisions","revision-create"));
 touch(projectId);redirect(projectPath(projectId,"/workspace/review")+"?updated=revision-draft");
}
export async function archiveDecisionDraftAction(projectId:string,formData:FormData){
 const id=String(formData.get("changeCardId")??"");if(!uuid.test(id)||formData.get("confirm")!=="archive")redirect(projectPath(projectId,"/workspace/review","draft-archive-confirm"));
 const {sb}=await context(projectId);
 const result=await sb.from("change_cards").update({archived_at:new Date().toISOString()}).eq("id",id).eq("project_id",projectId).in("work_status",["draft","editing"]).is("archived_at",null).select("id").maybeSingle();
 if(result.error||!result.data)redirect(projectPath(projectId,"/workspace/review","draft-archive"));
 touch(projectId);redirect(projectPath(projectId,"/workspace/review")+"?updated=draft-archived");
}

export async function restorePersonalNoteAction(projectId:string,formData:FormData){
 const noteId=String(formData.get("noteId")??"");if(!uuid.test(noteId))redirect(projectPath(projectId,"/workspace","note-invalid"));
 const {sb}=await context(projectId),result=await sb.rpc("restore_my_personal_note",{p_project_id:projectId,p_note_id:noteId});
 if(result.error||result.data!==true)redirect(projectPath(projectId,"/workspace","note-restore"));
 touch(projectId);redirect(projectPath(projectId,"/workspace")+"?updated=note-restored");
}
