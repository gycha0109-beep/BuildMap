import type { createServerClient } from "@supabase/ssr";

type Client = ReturnType<typeof createServerClient>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const projectFields = "id,title,one_line_description,lifecycle_status,visibility_status,updated_at";
const decisionFields = "id,card_type,title,structured_summary,evidence,decision,change_content,next_check,work_status,visibility_status,sensitivity_status,importance,approved_at,revision_of_change_card_id";
const reviewDraftStates = ["generating", "generated", "editing"];
const reviewCardStates = ["draft", "editing"];
type Result = { status: number; data: unknown };
const fail = (status: number): Result => ({status,data:{error:status===401?"AUTH_REQUIRED":status===403?"FORBIDDEN":status===404?"NOT_FOUND":"READ_FAILED"}});
const ok = (data: unknown): Result => ({status:200,data});

async function existingBuilder(sb: Client) {
  const auth = await sb.auth.getUser();
  if(auth.error||!auth.data.user) return {status:401 as const};
  const profile = await sb.from("user_profiles").select("id,display_name").eq("auth_user_id",auth.data.user.id).maybeSingle();
  if(profile.error)return {status:502 as const};
  if(!profile.data)return {status:403 as const};
  const builder = await sb.from("builder_profiles").select("id,public_display_name").eq("user_profile_id",profile.data.id).maybeSingle();
  if(builder.error)return {status:502 as const};
  if(!builder.data)return {status:403 as const};
  return {status:200 as const,builderId:String(builder.data.id),builderName:String(builder.data.public_display_name||profile.data.display_name||"Builder")};
}

/** Same authenticated user and RLS as the original app; never a service-role client. */
export async function readMigrationData(sb: Client, path: string): Promise<Result> {
  const match=path.match(/^\/(dashboard|projects|project\/([0-9a-f-]{36})|decisions\/([0-9a-f-]{36}))$/i);
  if(!match)return fail(404);
  const projectId=match[2]||match[3];
  if(projectId&&!uuid.test(projectId))return fail(404);
  const ctx=await existingBuilder(sb);
  if(ctx.status!==200)return ctx.status===403&&path==="/dashboard"?ok({needsBuilderSetup:true}):fail(ctx.status);
  const {builderId,builderName}=ctx;
  if(!projectId){
    const p=await sb.from("projects").select(projectFields).eq("owner_builder_profile_id",builderId).is("archived_at",null).order("updated_at",{ascending:false});
    if(p.error)return fail(502);
    const projects=p.data??[];
    if(path==="/projects")return ok({builderName,projects});
    const ids=projects.map((p: { id: unknown })=>String(p.id));
    if(!ids.length)return ok({builderName,projects,reviewCount:0,approvedCount:0,recentDecisions:[]});
    const [drafts,reviewCards,approved,recent]=await Promise.all([
      sb.from("ai_structured_drafts").select("id",{count:"exact",head:true}).in("project_id",ids).in("status",reviewDraftStates).is("archived_at",null),
      sb.from("change_cards").select("id",{count:"exact",head:true}).in("project_id",ids).in("work_status",reviewCardStates).is("archived_at",null),
      sb.from("change_cards").select("id",{count:"exact",head:true}).in("project_id",ids).eq("work_status","approved").is("archived_at",null),
      sb.from("change_cards").select("id,project_id,title,approved_at").in("project_id",ids).eq("work_status","approved").is("archived_at",null).order("approved_at",{ascending:false}).limit(5),
    ]);
    if([drafts,reviewCards,approved,recent].some(r=>r.error))return fail(502);
    return ok({builderName,projects,reviewCount:(drafts.count??0)+(reviewCards.count??0),approvedCount:approved.count??0,recentDecisions:recent.data??[]});
  }
  // Check the actual owner and current visibility of the project before reading
  // anything below it. RLS remains the independent authorization boundary.
  const owned=await sb.from("projects").select(`${projectFields},public_slug`).eq("id",projectId).eq("owner_builder_profile_id",builderId).is("archived_at",null).maybeSingle();
  if(owned.error)return fail(502);
  if(!owned.data)return fail(404);
  const project=owned.data;
  if(match[3]){
    const [d,captures,reviewDrafts,reviewCards]=await Promise.all([sb.from("change_cards").select(decisionFields).eq("project_id",projectId).eq("work_status","approved").is("archived_at",null).order("approved_at",{ascending:true}),
      sb.from("rough_notes").select("id",{count:"exact",head:true}).eq("project_id",projectId).is("archived_at",null),
      sb.from("ai_structured_drafts").select("id",{count:"exact",head:true}).eq("project_id",projectId).in("status",reviewDraftStates).is("archived_at",null),
      sb.from("change_cards").select("id",{count:"exact",head:true}).eq("project_id",projectId).in("work_status",reviewCardStates).is("archived_at",null)]);
    if([d,captures,reviewDrafts,reviewCards].some(r=>r.error))return fail(502);
    return ok({builderName,project,decisions:d.data??[],activation:{hasCapture:(captures.count??0)>0,reviewCount:(reviewDrafts.count??0)+(reviewCards.count??0),approvedCount:(d.data??[]).length}});
  }
  const [problem,drafts,reviewCards,approved,major,timeline,majorCards,captures]=await Promise.all([
    sb.from("problem_definitions").select("id,current_text,updated_at").eq("project_id",projectId).is("archived_at",null).order("updated_at",{ascending:false}).limit(1).maybeSingle(),
    sb.from("ai_structured_drafts").select("id",{count:"exact",head:true}).eq("project_id",projectId).in("status",reviewDraftStates).is("archived_at",null),
    sb.from("change_cards").select("id",{count:"exact",head:true}).eq("project_id",projectId).in("work_status",reviewCardStates).is("archived_at",null),
    sb.from("change_cards").select("id",{count:"exact",head:true}).eq("project_id",projectId).eq("work_status","approved").is("archived_at",null),
    sb.from("change_cards").select("id",{count:"exact",head:true}).eq("project_id",projectId).eq("work_status","approved").eq("importance","major_turning_point").is("archived_at",null),
    sb.from("change_cards").select(decisionFields).eq("project_id",projectId).eq("work_status","approved").is("archived_at",null).order("approved_at",{ascending:false}).limit(8),
    sb.from("change_cards").select(decisionFields).eq("project_id",projectId).eq("work_status","approved").eq("importance","major_turning_point").is("archived_at",null).order("approved_at",{ascending:false}).limit(4),
    sb.from("rough_notes").select("id",{count:"exact",head:true}).eq("project_id",projectId).is("archived_at",null),
  ]);
  if([problem,drafts,reviewCards,approved,major,timeline,majorCards,captures].some(r=>r.error))return fail(502);
  const cards=timeline.data??[];
  return ok({builderName,project,problem:problem.data??null,reviewCount:(drafts.count??0)+(reviewCards.count??0),approvedCount:approved.count??0,majorTurningPoints:major.count??0,majorTurningPointCards:majorCards.data??[],activation:{hasCapture:(captures.count??0)>0,reviewCount:(drafts.count??0)+(reviewCards.count??0),approvedCount:approved.count??0},latestDecision:cards[0]??null,timelineCards:[...cards].reverse()});
}

// PostgREST resource embedding uses the existing FK relationships and RLS.
// No RPC, service key or database migration is required. Explicit owner filters
// are retained; the browser receives only the same previously approved fields.
const draftFK="ai_structured_drafts_project_id_fkey";
const cardFK="change_cards_project_id_fkey";
const problemFK="problem_definitions_project_id_fkey";
const builderFK="builder_profiles_user_profile_id_fkey";
const activationEmbed="capture_count:rough_notes!rough_notes_project_id_fkey(count)";
const summaryEmbeds=`review_drafts:ai_structured_drafts!${draftFK}(count),review_cards:change_cards!${cardFK}(count),approved_cards:change_cards!${cardFK}(count)`;
type Row = Record<string,unknown>;
function row(value:unknown): Row|null {return typeof value==="object"&&value!==null&&!Array.isArray(value)?value as Row:null;}
function rows(value:unknown): Row[]|null {return Array.isArray(value)&&value.every(x=>row(x)!==null)?value as Row[]:null;}
function one(value:unknown): Row|null {if(Array.isArray(value))return value.length===1?row(value[0]):null;return row(value);}
function countEmbed(value:unknown): number|null {const r=one(value);return r&&typeof r.count==="number"&&Number.isSafeInteger(r.count)&&r.count>=0?r.count:null;}
function pickProject(r:Row, includeSlug=false){return {id:r.id,title:r.title,one_line_description:r.one_line_description,lifecycle_status:r.lifecycle_status,visibility_status:r.visibility_status,updated_at:r.updated_at,...(includeSlug?{public_slug:r.public_slug}:{})};}
function activationCounts(r:Row){const summary=summaryCounts(r),captures=countEmbed(r.capture_count);return summary&&captures!==null?{hasCapture:captures>0,...summary}:null;}
function summaryCounts(r:Row){const drafts=countEmbed(r.review_drafts),reviews=countEmbed(r.review_cards),approved=countEmbed(r.approved_cards);return drafts===null||reviews===null||approved===null?null:{reviewCount:drafts+reviews,approvedCount:approved};}

export async function readMigrationDataEmbedded(sb:Client,path:string):Promise<Result|null>{
  const match=path.match(/^\/(dashboard|projects|project\/([0-9a-f-]{36})|decisions\/([0-9a-f-]{36}))$/i);
  if(!match)return fail(404);
  const projectId=match[2]||match[3];if(projectId&&!uuid.test(projectId))return fail(404);
  const auth=await sb.auth.getUser();if(auth.error||!auth.data.user)return fail(401);
  const profile=await sb.from("user_profiles").select(`display_name,builder:builder_profiles!${builderFK}(id,public_display_name)`).eq("auth_user_id",auth.data.user.id).maybeSingle();
  if(profile.error)return null;
  const profileRow=row(profile.data);if(!profileRow)return path==="/dashboard"?ok({needsBuilderSetup:true}):fail(403);
  const builder=one(profileRow.builder);if(!builder||typeof builder.id!=="string")return path==="/dashboard"?ok({needsBuilderSetup:true}):fail(403);
  const builderName=String(builder.public_display_name||profileRow.display_name||"Builder");
  if(!projectId){
    const dashboard=path==="/dashboard";
    const selection=dashboard?`${projectFields},${summaryEmbeds},recent:change_cards!${cardFK}(id,project_id,title,approved_at)`:projectFields;
    let query=sb.from("projects").select(selection).eq("owner_builder_profile_id",builder.id).is("archived_at",null).order("updated_at",{ascending:false});
    if(dashboard)query=query.in("review_drafts.status",reviewDraftStates).is("review_drafts.archived_at",null).in("review_cards.work_status",reviewCardStates).is("review_cards.archived_at",null).eq("approved_cards.work_status","approved").is("approved_cards.archived_at",null).eq("recent.work_status","approved").is("recent.archived_at",null).order("approved_at",{referencedTable:"recent",ascending:false}).limit(5,{referencedTable:"recent"});
    const p=await query;if(p.error)return null;
    const list=rows(p.data);if(!list)return null;
    const projects=list.map(r=>pickProject(r));if(!dashboard)return ok({builderName,projects});
    let reviewCount=0,approvedCount=0;const recentDecisions:Row[]=[];
    for(const r of list){const s=summaryCounts(r),recent=rows(r.recent);if(!s||!recent)return null;reviewCount+=s.reviewCount;approvedCount+=s.approvedCount;recentDecisions.push(...recent);}
    recentDecisions.sort((a,b)=>{const x=String(a.approved_at??""),y=String(b.approved_at??"");return x>y?-1:x<y?1:0;});
    return ok({builderName,projects,reviewCount,approvedCount,recentDecisions:recentDecisions.slice(0,5)});
  }
  if(match[3]){
    const result=await sb.from("projects").select(`${projectFields},public_slug,${summaryEmbeds},${activationEmbed},decisions:change_cards!${cardFK}(${decisionFields})`).eq("id",projectId).eq("owner_builder_profile_id",builder.id).is("archived_at",null).in("review_drafts.status",reviewDraftStates).is("review_drafts.archived_at",null).in("review_cards.work_status",reviewCardStates).is("review_cards.archived_at",null).eq("approved_cards.work_status","approved").is("approved_cards.archived_at",null).is("capture_count.archived_at",null).eq("decisions.work_status","approved").is("decisions.archived_at",null).order("approved_at",{referencedTable:"decisions",ascending:true}).maybeSingle();
    if(result.error)return null;const p=row(result.data);if(!p)return fail(404);const decisions=rows(p.decisions),activation=activationCounts(p);if(!decisions||!activation)return null;
    return ok({builderName,project:pickProject(p,true),decisions,activation});
  }
  const result=await sb.from("projects").select(`${projectFields},public_slug,${summaryEmbeds},${activationEmbed},major:change_cards!${cardFK}(count),major_cards:change_cards!${cardFK}(${decisionFields}),problem:problem_definitions!${problemFK}(id,current_text,updated_at),timeline:change_cards!${cardFK}(${decisionFields})`).eq("id",projectId).eq("owner_builder_profile_id",builder.id).is("archived_at",null)
    .in("review_drafts.status",reviewDraftStates).is("review_drafts.archived_at",null).in("review_cards.work_status",reviewCardStates).is("review_cards.archived_at",null).eq("approved_cards.work_status","approved").is("approved_cards.archived_at",null)
    .is("capture_count.archived_at",null).eq("major.work_status","approved").eq("major.importance","major_turning_point").is("major.archived_at",null).eq("major_cards.work_status","approved").eq("major_cards.importance","major_turning_point").is("major_cards.archived_at",null).order("approved_at",{referencedTable:"major_cards",ascending:false}).limit(4,{referencedTable:"major_cards"}).is("problem.archived_at",null).order("updated_at",{referencedTable:"problem",ascending:false}).limit(1,{referencedTable:"problem"})
    .eq("timeline.work_status","approved").is("timeline.archived_at",null).order("approved_at",{referencedTable:"timeline",ascending:false}).limit(8,{referencedTable:"timeline"}).maybeSingle();
  if(result.error)return null;const p=row(result.data);if(!p)return fail(404);const summary=summaryCounts(p),activation=activationCounts(p),major=countEmbed(p.major),majorCards=rows(p.major_cards),problem=rows(p.problem),timeline=rows(p.timeline);if(!summary||!activation||major===null||!majorCards||!problem||!timeline)return null;
  return ok({builderName,project:pickProject(p,true),problem:problem[0]??null,...summary,majorTurningPoints:major,majorTurningPointCards:majorCards,activation,latestDecision:timeline[0]??null,timelineCards:[...timeline].reverse()});
}



/** Single relationship query anchored on the live auth user. RLS and both FK
 * joins enforce ownership; no service role or database changes. */
export async function readMigrationDataJoined(sb:Client,path:string):Promise<Result|null>{
  const match=path.match(/^\/(dashboard|projects|project\/([0-9a-f-]{36})|decisions\/([0-9a-f-]{36}))$/i);
  if(!match)return fail(404);
  const projectId=match[2]||match[3]; if(projectId&&!uuid.test(projectId))return fail(404);
  const auth=await sb.auth.getUser();if(auth.error||!auth.data.user)return fail(401);
  const dashboard=path==="/dashboard",overview=Boolean(match[2]),decisions=Boolean(match[3]);
  const details=dashboard?`${summaryEmbeds},recent:change_cards!${cardFK}(id,project_id,title,approved_at)`:overview?`${summaryEmbeds},${activationEmbed},major:change_cards!${cardFK}(count),major_cards:change_cards!${cardFK}(${decisionFields}),problem:problem_definitions!${problemFK}(id,current_text,updated_at),timeline:change_cards!${cardFK}(${decisionFields})`:decisions?`${summaryEmbeds},${activationEmbed},decisions:change_cards!${cardFK}(${decisionFields})`:"";
  const selection=`${projectFields}${projectId?",public_slug":""}${details?","+details:""}`;
  const nested="builder.projects";
  let q=sb.from("user_profiles").select(`display_name,builder:builder_profiles!${builderFK}(id,public_display_name,projects:projects!projects_owner_builder_profile_id_fkey(${selection}))`).eq("auth_user_id",auth.data.user.id).is(`${nested}.archived_at`,null).order("updated_at",{referencedTable:nested,ascending:false});
  if(projectId)q=q.eq(`${nested}.id`,projectId);
  if(dashboard||overview||decisions)q=q.in(`${nested}.review_drafts.status`,reviewDraftStates).is(`${nested}.review_drafts.archived_at`,null).in(`${nested}.review_cards.work_status`,reviewCardStates).is(`${nested}.review_cards.archived_at`,null).eq(`${nested}.approved_cards.work_status`,"approved").is(`${nested}.approved_cards.archived_at`,null);
  if(dashboard)q=q.eq(`${nested}.recent.work_status`,"approved").is(`${nested}.recent.archived_at`,null).order("approved_at",{referencedTable:`${nested}.recent`,ascending:false}).limit(5,{referencedTable:`${nested}.recent`});
  if(overview||decisions)q=q.is(`${nested}.capture_count.archived_at`,null);
  if(overview)q=q.eq(`${nested}.major.work_status`,"approved").eq(`${nested}.major.importance`,"major_turning_point").is(`${nested}.major.archived_at`,null).eq(`${nested}.major_cards.work_status`,"approved").eq(`${nested}.major_cards.importance`,"major_turning_point").is(`${nested}.major_cards.archived_at`,null).order("approved_at",{referencedTable:`${nested}.major_cards`,ascending:false}).limit(4,{referencedTable:`${nested}.major_cards`}).is(`${nested}.problem.archived_at`,null).order("updated_at",{referencedTable:`${nested}.problem`,ascending:false}).limit(1,{referencedTable:`${nested}.problem`}).eq(`${nested}.timeline.work_status`,"approved").is(`${nested}.timeline.archived_at`,null).order("approved_at",{referencedTable:`${nested}.timeline`,ascending:false}).limit(8,{referencedTable:`${nested}.timeline`});
  if(decisions)q=q.eq(`${nested}.decisions.work_status`,"approved").is(`${nested}.decisions.archived_at`,null).order("approved_at",{referencedTable:`${nested}.decisions`,ascending:true});
  const response=await q.maybeSingle();if(response.error)return null;
  const profile=row(response.data);if(!profile)return path==="/dashboard"?ok({needsBuilderSetup:true}):fail(403);
  const builder=one(profile.builder);if(!builder||typeof builder.id!=="string")return path==="/dashboard"?ok({needsBuilderSetup:true}):fail(403);
  const list=rows(builder.projects);if(!list)return null;
  const builderName=String(builder.public_display_name||profile.display_name||"Builder");
  if(!projectId){const projects=list.map(r=>pickProject(r));if(!dashboard)return ok({builderName,projects});let reviewCount=0,approvedCount=0;const recentDecisions:Row[]=[];for(const p of list){const counts=summaryCounts(p),recent=rows(p.recent);if(!counts||!recent)return null;reviewCount+=counts.reviewCount;approvedCount+=counts.approvedCount;recentDecisions.push(...recent);}
    recentDecisions.sort((a,b)=>{const x=String(a.approved_at??""),y=String(b.approved_at??"");return x>y?-1:x<y?1:0;});return ok({builderName,projects,reviewCount,approvedCount,recentDecisions:recentDecisions.slice(0,5)});}
  if(!list.length)return fail(404);if(list.length!==1||list[0].id!==projectId)return null;const p=list[0],project=pickProject(p,true);
  if(decisions){const cards=rows(p.decisions),activation=activationCounts(p);return cards&&activation?ok({builderName,project,decisions:cards,activation}):null;}
  const summary=summaryCounts(p),activation=activationCounts(p),major=countEmbed(p.major),majorCards=rows(p.major_cards),problem=rows(p.problem),timeline=rows(p.timeline);if(!summary||!activation||major===null||!majorCards||!problem||!timeline)return null;
  return ok({builderName,project,problem:problem[0]??null,...summary,majorTurningPoints:major,majorTurningPointCards:majorCards,activation,latestDecision:timeline[0]??null,timelineCards:[...timeline].reverse()});
}
