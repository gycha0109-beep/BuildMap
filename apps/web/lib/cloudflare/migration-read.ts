import type { createServerClient } from "@supabase/ssr";

type Client = ReturnType<typeof createServerClient>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const projectFields = "id,title,one_line_description,lifecycle_status,visibility_status,updated_at";
const decisionFields = "id,card_type,title,structured_summary,evidence,decision,change_content,next_check,work_status,visibility_status,sensitivity_status,importance,approved_at";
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
  if(ctx.status!==200)return fail(ctx.status);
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
    const d=await sb.from("change_cards").select(decisionFields).eq("project_id",projectId).eq("work_status","approved").is("archived_at",null).order("approved_at",{ascending:true});
    if(d.error)return fail(502);
    return ok({builderName,project,decisions:d.data??[]});
  }
  const [problem,drafts,reviewCards,approved,major,timeline]=await Promise.all([
    sb.from("problem_definitions").select("id,current_text,updated_at").eq("project_id",projectId).is("archived_at",null).order("updated_at",{ascending:false}).limit(1).maybeSingle(),
    sb.from("ai_structured_drafts").select("id",{count:"exact",head:true}).eq("project_id",projectId).in("status",reviewDraftStates).is("archived_at",null),
    sb.from("change_cards").select("id",{count:"exact",head:true}).eq("project_id",projectId).in("work_status",reviewCardStates).is("archived_at",null),
    sb.from("change_cards").select("id",{count:"exact",head:true}).eq("project_id",projectId).eq("work_status","approved").is("archived_at",null),
    sb.from("change_cards").select("id",{count:"exact",head:true}).eq("project_id",projectId).eq("work_status","approved").eq("importance","major_turning_point").is("archived_at",null),
    sb.from("change_cards").select(decisionFields).eq("project_id",projectId).eq("work_status","approved").is("archived_at",null).order("approved_at",{ascending:false}).limit(8),
  ]);
  if([problem,drafts,reviewCards,approved,major,timeline].some(r=>r.error))return fail(502);
  const cards=timeline.data??[];
  return ok({builderName,project,problem:problem.data??null,reviewCount:(drafts.count??0)+(reviewCards.count??0),approvedCount:approved.count??0,majorTurningPoints:major.count??0,latestDecision:cards[0]??null,timelineCards:[...cards].reverse()});
}

