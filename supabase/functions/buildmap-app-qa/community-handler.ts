
import {runWithContext,configOk,type RuntimeEnv} from "./runtime/context.ts";
const prefix="/api/community";
const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow","Vary":"Cookie"};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Fields=Record<string,unknown>;
type Call={rpc:string,args:Fields,mutation?:boolean};
class InputError extends Error{}
const input=()=>{throw new InputError("INVALID_INPUT")};
const validId=(v:unknown,optional=false)=>v==null&&optional?null:typeof v==="string"&&uuid.test(v)?v:input();
const str=(v:unknown,n:number,optional=false)=>v==null&&optional?null:typeof v==="string"&&v.trim().length<=n?v.trim():input();
const bool=(v:unknown)=>typeof v==="boolean"?v:input();
const choice=(v:unknown,a:string[])=>typeof v==="string"&&a.includes(v)?v:input();
const date=(v:unknown)=>v==null||v===""?null:typeof v==="string"&&/^\d{4}-\d{2}-\d{2}(?:T[0-9:.]+(?:Z|[+-]\d{2}:\d{2}))?$/.test(v)&&Number.isFinite(Date.parse(v))&&v.length<=64?(v.includes("T")?v:new Date(v).toISOString()):input();
function requireKeys(p:Fields,allowed:string[]){if(Object.keys(p).some(k=>!allowed.includes(k)))input();}
function pageArgs(q:URLSearchParams){
 const lim=q.get("limit"),value=lim===null?20:Number(lim);
 if(!Number.isInteger(value)||value<1||value>30)input();
 const before=q.get("before"),beforeId=q.get("beforeId");if(Boolean(before)!==Boolean(beforeId))input();
 return {p_before:date(before),p_before_id:validId(beforeId,true),p_limit:value};
}
function queryKeys(q:URLSearchParams,allowed:string[]){if([...q.keys()].some(k=>!allowed.includes(k))||new Set(q.keys()).size!==[...q.keys()].length)input();}
function readCall(route:string,q:URLSearchParams):Call{
 const [name,id,extra]=route.split("/");if(extra)input();
 if(name==="update"&&id){queryKeys(q,["projectId"]);return {rpc:"community_update_detail",args:{p_update_id:validId(id),p_project_id:validId(q.get("projectId"))}}}
 if(name==="notifications"&&!id){queryKeys(q,["before","beforeId","limit"]);return {rpc:"community_notifications",args:pageArgs(q)}}
 if(name==="discover"&&!id){queryKeys(q,["q","technology","stage","before","beforeId","limit"]);return {rpc:"community_discover_projects",args:{p_query:str(q.get("q")??"",100),p_technology:str(q.get("technology")??"",40),p_stage:choice(q.get("stage")??"",["","idea","building","testing","beta","operating","paused","ended"]),...pageArgs(q)}}}
 if(name==="saved"&&!id){queryKeys(q,["kind","before","beforeId","limit"]);return {rpc:"community_saved",args:{p_kind:choice(q.get("kind")??"",["","project","update"]),...pageArgs(q)}}}
 if(name==="saved-ids"&&!id){queryKeys(q,[]);return {rpc:"community_saved_ids",args:{}}}
 if(name==="technologies"&&id){queryKeys(q,[]);return {rpc:"community_project_technologies",args:{p_project_id:validId(id)}}}
 if(name==="moderation"&&!id){queryKeys(q,["status","before","beforeId","limit"]);return {rpc:"community_service_reports",args:{p_status:choice(q.get("status")??"open",["open","resolved","all"]),...pageArgs(q)}}}
 if(name==="collaborations"&&!id){queryKeys(q,["before","beforeId","limit"]);return{rpc:"community_collaborations",args:pageArgs(q)}}
 if(name==="context"&&!id){queryKeys(q,[]);return{rpc:"community_get_me",args:{}}}
 if(name==="feed"&&!id){queryKeys(q,["mode","before","beforeId","limit"]);return{rpc:"community_feed",args:{p_mode:choice(q.get("mode")??"latest",["latest","following"]),...pageArgs(q)}}}
 if((name==="profiles"||name==="projects")&&!id){queryKeys(q,["q","limit"]);const value=q.get("limit")===null?20:Number(q.get("limit"));if(!Number.isInteger(value)||value<1||value>30)input();return{rpc:"community_"+name,args:{p_query:str(q.get("q")??"",100),p_limit:value}}}
 if(name==="profile"||name==="project"){queryKeys(q,[]);return{rpc:"community_"+name,args:{[name==="profile"?"p_builder_id":"p_project_id"]:validId(id)}}}
 if(name==="profile-projects"){queryKeys(q,["before","beforeId","limit"]);return{rpc:"community_profile_projects",args:{p_builder_id:validId(id),...pageArgs(q)}}}
 if(name==="profile-updates"){queryKeys(q,["before","beforeId","limit"]);return{rpc:"community_profile_updates",args:{p_builder_id:validId(id),...pageArgs(q)}}}
 if(name==="updates"){queryKeys(q,["before","beforeId","limit"]);return{rpc:"community_project_updates",args:{p_project_id:validId(id),...pageArgs(q)}}}
 if(name==="reports"){queryKeys(q,["limit"]);const limit=q.get("limit")===null?20:Number(q.get("limit"));if(!Number.isInteger(limit)||limit<1||limit>30)input();return{rpc:"community_project_reports",args:{p_project_id:validId(id),p_limit:limit}}}
 if(name==="comments"){queryKeys(q,["updateId","before","beforeId","limit"]);return{rpc:"community_comments",args:{p_project_id:validId(id),p_update_id:validId(q.get("updateId"),true),...pageArgs(q)}}}
 throw new InputError("NOT_FOUND");
}
function mutation(route:string,f:Fields):Call{
 const call=(rpc:string,args:Fields)=>({rpc,args,mutation:true});
 if(route==="mark-notifications"){requireKeys(f,["id"]);return call("community_mark_notifications",{p_id:validId(f.id,true)})}
 if(route==="project-technologies"){requireKeys(f,["projectId","technologies"]);if(!Array.isArray(f.technologies)||f.technologies.length>10)input();return call("community_set_project_technologies",{p_project_id:validId(f.projectId),p_technologies:(f.technologies as unknown[]).map(x=>str(x,40))})}
 if(route==="save"){requireKeys(f,["kind","targetId","saved"]);return call("community_save",{p_kind:choice(f.kind,["project","update"]),p_target_id:validId(f.targetId),p_saved:bool(f.saved)})}
 if(route==="profile-settings"){requireKeys(f,["enabled","displayName","bio"]);return call("community_set_profile",{p_enabled:bool(f.enabled),p_display_name:str(f.displayName,80),p_bio:str(f.bio,500)})}
 if(route==="project-settings"){requireKeys(f,["projectId","enabled","title","summary"]);return call("community_set_project",{p_project_id:validId(f.projectId),p_enabled:bool(f.enabled),p_title:str(f.title,120),p_summary:str(f.summary,500)})}
 if(route==="publish-update"||route==="edit-update"){requireKeys(f,["projectId","updateId","updateType","stage","body","eventAt","requestId"]);return call("community_write_update",{p_project_id:validId(f.projectId),p_update_id:route==="edit-update"?validId(f.updateId):null,p_update_type:choice(f.updateType,["milestone","decision","change","progress"]),p_stage:f.stage==null||f.stage===""?null:choice(f.stage,["idea","building","testing","beta","operating","paused","ended"]),p_body:str(f.body,2000),p_event_at:date(f.eventAt),p_request_id:validId(f.requestId)})}
 if(route==="reply-comment"){requireKeys(f,["parentCommentId","body","requestId"]);return call("community_reply_comment",{p_parent_comment_id:validId(f.parentCommentId),p_body:str(f.body,1000),p_request_id:validId(f.requestId)})}
 if(route==="comment"||route==="edit-comment"){requireKeys(f,["projectId","updateId","commentId","body","requestId"]);return call("community_write_comment",{p_project_id:validId(f.projectId),p_update_id:validId(f.updateId,true),p_comment_id:route==="edit-comment"?validId(f.commentId):null,p_body:str(f.body,1000),p_request_id:validId(f.requestId)})}
 if(route==="delete-update"||route==="delete-comment"){requireKeys(f,["id"]);return call("community_remove",{p_kind:route==="delete-update"?"update":"comment",p_id:validId(f.id)})}
 if(route==="like"){requireKeys(f,["updateId","like"]);return call("community_like",{p_update_id:validId(f.updateId),p_like:bool(f.like)})}
 if(route==="collaborate"){requireKeys(f,["projectId","body","requestId"]);return call("community_collaborate",{p_project_id:validId(f.projectId),p_body:str(f.body,1000),p_request_id:validId(f.requestId)})}
 if(route==="respond-collaboration"){requireKeys(f,["collaborationId","accept"]);return call("community_respond_collaboration",{p_collaboration_id:validId(f.collaborationId),p_accept:bool(f.accept)})}
 if(route==="cancel-collaboration"){requireKeys(f,["collaborationId"]);return call("community_cancel_collaboration",{p_collaboration_id:validId(f.collaborationId)})}
 if(route==="follow"){requireKeys(f,["kind","targetId","follow"]);return call("community_follow",{p_kind:choice(f.kind,["person","project"]),p_target_id:validId(f.targetId),p_follow:bool(f.follow)})}
 if(route==="block"){requireKeys(f,["builderId","block"]);return call("community_block",{p_builder_id:validId(f.builderId),p_block:bool(f.block)})}
 if(route==="report"){requireKeys(f,["kind","id","reason"]);return call("community_report",{p_kind:choice(f.kind,["person","profile","project","update","comment"])==="person"?"profile":f.kind,p_id:validId(f.id),p_reason:str(f.reason,500)})}
 if(route==="moderate-report"){requireKeys(f,["reportId","action"]);return call("community_service_moderate",{p_report_id:validId(f.reportId),p_action:choice(f.action,["hide","restore","dismiss"])})}
 if(route==="resolve-report"){requireKeys(f,["reportId"]);return call("community_resolve_report",{p_report_id:validId(f.reportId)})}
 if(route==="moderate-comment"){requireKeys(f,["commentId","hidden"]);return call("community_moderate_comment",{p_comment_id:validId(f.commentId),p_hidden:bool(f.hidden)})}
 throw new InputError("NOT_FOUND");
}
async function readBody(request:Request):Promise<Fields>{
 if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")||Number(request.headers.get("Content-Length")??0)>16384||!request.body)input();
 const reader=request.body!.getReader(),chunks:Uint8Array[]=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value!.length;if(size>16384){await reader.cancel();input()}chunks.push(value!)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let at=0;for(const p of chunks){bytes.set(p,at);at+=p.length}let data:unknown;try{data=JSON.parse(new TextDecoder().decode(bytes))}catch{input()}
 if(!data||typeof data!=="object"||Array.isArray(data))input();return data as Fields;
}
export function makeCommunityHandler(env:RuntimeEnv){
 if(!configOk(env))throw Error("invalid community configuration");
 return async(request:Request)=>{
  const finish=(status:number,data:unknown,cookies:string[]=[])=>
    new Response(JSON.stringify(data),{status,headers:(()=>{const h=new Headers(headers);for(const c of cookies)h.append("Set-Cookie",c);return h})()});
  if(!env.communityEnabled)return finish(404,{error:"NOT_FOUND"});
  const u=new URL(request.url);
  if(u.origin!==env.origin||!["GET","POST"].includes(request.method)||request.headers.get("Sec-Fetch-Site")==="cross-site"||request.headers.has("Origin")&&request.headers.get("Origin")!==env.origin||request.method==="POST"&&request.headers.get("Origin")!==env.origin)return finish(403,{error:"FORBIDDEN"});
  if(!u.pathname.startsWith(prefix+"/")||u.search.length>2048)return finish(404,{error:"NOT_FOUND"});
  let call:Call;try{
   const route=u.pathname.slice(prefix.length+1);
   if(request.method==="POST"){if(u.search)input();call=mutation(route,await readBody(request))}else{call=readCall(route,u.searchParams)}
  }catch(e){return finish(e instanceof InputError&&e.message==="NOT_FOUND"?404:400,{error:e instanceof InputError?e.message:"INVALID_INPUT"})}
  return runWithContext(request,env,async ctx=>{
   const done=(s:number,d:unknown)=>finish(s,d,ctx.headers.getSetCookie());
   try{
    if(["community_notifications","community_saved","community_saved_ids"].includes(call.rpc)){const auth=await ctx.client.auth.getUser();if(auth.error||!auth.data.user)return done(401,{error:"AUTH_REQUIRED"});}if(call.mutation){if(!env.writeEnabled&&!env.fixtureLoopback)return done(503,{error:"COMMUNITY_WRITE_PENDING"});const auth=await ctx.client.auth.getUser();if(auth.error||!auth.data.user)return done(401,{error:"AUTH_REQUIRED"});}
    const result=await ctx.client.rpc(call.rpc,call.args);
    if(result.error){const c=result.error.code;if(c==="P0001"&&["community_follow_limit","community_update_rate_limit","community_comment_rate_limit","community_write_rate_limit","community_report_rate_limit","community_social_rate_limit","community_save_rate_limit","community_saved_limit"].includes(result.error.message))return done(429,{error:"RATE_LIMIT"});return done(c==="42501"?403:c==="P0002"?404:c==="23505"?409:c==="22023"||c==="23514"?400:c==="P0001"?400:502,{error:c==="42501"?"FORBIDDEN":c==="P0002"?"NOT_FOUND":c==="23505"?"CONFLICT":c==="22023"||c==="23514"||c==="P0001"?"INVALID_INPUT":"COMMUNITY_FAILED"})}
    if(result.data==null)return done(404,{error:"NOT_FOUND"});
    return done(200,result.data);
   }catch{return done(502,{error:"COMMUNITY_FAILED"})}
  });
 };
}

