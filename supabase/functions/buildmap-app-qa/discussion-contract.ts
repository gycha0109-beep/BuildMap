/** Transport-independent validation for project-member discussions. SQL RPC owns authorization. */
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const readRoute=/^\/api\/__migration-read\/discussion\/([^/]+)$/;
const writeRoute=/^\/api\/__migration-action\/(discussionCreateAction|discussionCommentAction|discussionStatusAction|discussionInviteAction|discussionRespondAction|discussionRevokeAction)$/;
export function isDiscussionRoute(p:string){return readRoute.test(p)||writeRoute.test(p);}
type Args=Record<string,unknown>;
export type DiscussionCall={rpc:string,args:Args,write:boolean,projectId:string};
export class DiscussionError extends Error{constructor(public status:number,public code:string){super(code)}}
const fail=(status=400,code="INVALID_INPUT"):never=>{throw new DiscussionError(status,code)};
const object=(v:unknown):v is Args=>typeof v==="object"&&v!==null&&!Array.isArray(v);
const ident=(v:unknown,optional=false):string|null=>optional&&(v==null||v==="")?null:typeof v==="string"&&uuid.test(v)?v:fail();
const word=(v:unknown,options:string[])=>typeof v==="string"&&options.includes(v)?v:fail();
const bodyText=(v:unknown,n:number)=>typeof v==="string"&&v.trim().length>0&&v.trim().length<=n?v.trim():fail();
const bool=(v:unknown)=>v===true||v==="true"?true:v===false||v==="false"?false:fail();
function keys(v:Args,allowed:string[]){if(Object.keys(v).some(k=>!allowed.includes(k)))fail()}
async function readBody(request:Request):Promise<Args>{if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")||Number(request.headers.get("Content-Length")||0)>16384||!request.body)fail();const reader=request.body!.getReader();let n=0;const chunks:Uint8Array[]=[];try{while(true){const {done,value}=await reader.read();if(done)break;n+=value!.length;if(n>16384){await reader.cancel();fail()}chunks.push(value!)}}finally{reader.releaseLock()}const bytes=new Uint8Array(n);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}let raw:unknown;try{raw=JSON.parse(new TextDecoder().decode(bytes))}catch{fail()}if(!object(raw))return fail();return raw;}
export async function parseDiscussionRequest(request:Request,origin:string):Promise<DiscussionCall>{
 const u=new URL(request.url);if(u.origin!==origin||request.headers.get("Sec-Fetch-Site")==="cross-site"||request.headers.has("Origin")&&request.headers.get("Origin")!==origin||request.method==="POST"&&request.headers.get("Origin")!==origin)fail(403,"FORBIDDEN");
 if(u.search)fail();const r=u.pathname.match(readRoute);if(r){if(request.method!=="GET")fail(403,"FORBIDDEN");const id=ident(r[1])!;return {rpc:"project_discussion_read",args:{p_project_id:id},write:false,projectId:id}}
 const match=u.pathname.match(writeRoute);if(!match)fail(404,"NOT_FOUND");if(request.method!=="POST")fail(403,"FORBIDDEN");
 const raw=await readBody(request);keys(raw,["projectId","fields"]);if(!object(raw.fields))fail();const f=raw.fields as Args,p=ident(raw.projectId)!,args={p_project_id:p},make=(rpc:string,a:Args)=>({rpc,args:{...args,...a},write:true,projectId:p});
 switch(match![1]){
  case "discussionCreateAction":keys(f,["title","body","kind","assigneeId","decisionId","noteId","requestId"]);return make("project_discussion_create",{p_title:bodyText(f.title,160),p_body:bodyText(f.body,4000),p_kind:word(f.kind,["question","task","feedback"]),p_assignee_id:ident(f.assigneeId,true),p_decision_id:ident(f.decisionId,true),p_note_id:ident(f.noteId,true),p_request_id:ident(f.requestId)});
  case "discussionCommentAction":keys(f,["threadId","body","parentId","requestId"]);return make("project_discussion_comment",{p_thread_id:ident(f.threadId),p_body:bodyText(f.body,2000),p_parent_id:ident(f.parentId,true),p_request_id:ident(f.requestId)});
  case "discussionStatusAction":keys(f,["threadId","status","assigneeId"]);return make("project_discussion_status",{p_thread_id:ident(f.threadId),p_status:word(f.status,["open","resolved"]),p_assignee_id:ident(f.assigneeId,true)});
  case "discussionInviteAction":keys(f,["builderId","role"]);return make("project_discussion_invite",{p_builder_id:ident(f.builderId),p_role:word(f.role,["reader","contributor"])});
  case "discussionRespondAction":keys(f,["accept"]);return make("project_discussion_respond",{p_accept:bool(f.accept)});
  case "discussionRevokeAction":keys(f,["builderId"]);return make("project_discussion_revoke",{p_builder_id:ident(f.builderId)});
  default:return fail(404,"NOT_FOUND");
 }
}
export function discussionResultStatus(error:{code?:string,message?:string}|null){if(!error)return 200;const c=error.code;return c==="42501"?403:c==="P0002"?404:c==="23505"?409:c==="22023"||c==="23514"||c==="23503"?400:c==="P0001"&&/rate_limit/.test(error.message||"")?429:502;}
