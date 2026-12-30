import {runWithContext,ActionRedirect,configOk,type RuntimeEnv} from "./runtime/context.ts";
import {actions,actionNames} from "./generated/actions-registry.ts";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const slug=/^[a-z0-9가-힣][a-z0-9가-힣_-]{0,200}$/i;
const common={"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow","Vary":"Cookie"};
const routePrefix="/api/__migration-action/";
const providerActions=new Set(["beginFigmaReadConnectionAction","disconnectFigmaReadConnectionAction","captureFigmaObservationAction","beginGitHubReadConnectionAction","disconnectGitHubReadConnectionAction","captureGitHubObservationAction","beginNotionReadConnectionAction","disconnectNotionReadConnectionAction","captureNotionObservationAction"]);
const providerStageActions=new Set(["beginFigmaReadConnectionAction","beginNotionReadConnectionAction","beginGitHubReadConnectionAction"]);
const qaActions=new Set(["createProjectAction","createManualDecisionAction","saveProblemDefinitionAction","createHypothesisAction","updateHypothesisStatusAction","createRoughNoteAction","captureAndAssessAction","updateChangeCardDraftAction","approveChangeCardAction","finalizePendingDecisionAction","createFeedbackRequestAction","setFeedbackRequestStatusAction","setFeedbackReviewStatusAction","setFeedbackOutcomeStatusAction","setFeedbackVisibilityAction","addGitHubRepositoryAction","addNotionResourceAction","addFigmaResourceAction","beginGitHubReadConnectionAction","beginNotionReadConnectionAction","beginFigmaReadConnectionAction","disconnectGitHubReadConnectionAction","disconnectNotionReadConnectionAction","disconnectFigmaReadConnectionAction"]);
const newAiActions=new Set(["generateAiDraftAction","assessExistingCaptureAction","captureAndAssessAction"]);
const publicActions=new Set(["signInAction","signUpAction","signOutAction","requestPasswordRecoveryAction","verifyAuthEmailOtpAction","resendSignupOtpAction"]);
const externalRedirects:Record<string,string[]>={beginFigmaReadConnectionAction:["https://www.figma.com"],beginNotionReadConnectionAction:["https://api.notion.com"],beginGitHubReadConnectionAction:["https://github.com"]};
const json=(status:number,data:unknown,headers=new Headers(common))=>new Response(JSON.stringify(data),{status,headers});
function safeRedirect(value:string,action:string,origin:string):string|null{try{if(value.startsWith('/')&&!value.startsWith('//')&&!value.includes('\\')&&!/[\u0000-\u001f]/.test(value)){const u=new URL(value,origin);return u.origin===origin?`${u.pathname}${u.search}${u.hash}`:null;}const u=new URL(value);if(u.protocol==='https:'&&!u.username&&!u.password&&externalRedirects[action]?.includes(u.origin))return u.href;}catch{/* invalid */}return null;}
async function boundedJson(request:Request){if(!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')||Number(request.headers.get('Content-Length')??0)>262144||!request.body)return null;const reader=request.body.getReader();const chunks:Uint8Array[]=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>262144){await reader.cancel();return null;}chunks.push(value);}}finally{reader.releaseLock();}const bytes=new Uint8Array(size);let off=0;for(const p of chunks){bytes.set(p,off);off+=p.length;}try{return JSON.parse(new TextDecoder().decode(bytes));}catch{return null;}}
function object(v:unknown):v is Record<string,unknown>{return typeof v==='object'&&v!==null&&!Array.isArray(v);}
export {actionNames};
/** Isolated app adapter. Do not deploy this write-capable handler until release gates pass. */
export function makeActionHandler(env:RuntimeEnv){if(!configOk(env))throw new Error('Invalid app adapter config');return async(request:Request)=>{
 const u=new URL(request.url);if(request.method!=='POST'||u.origin!==env.origin||request.headers.get('Origin')!==env.origin||request.headers.get('Sec-Fetch-Site')==='cross-site')return json(403,{error:'FORBIDDEN'});
 if(!u.pathname.startsWith(routePrefix)||u.search)return json(404,{error:'NOT_FOUND'});const name=u.pathname.slice(routePrefix.length);if(!Object.hasOwn(actions,name))return json(404,{error:'NOT_FOUND'});const action=actions[name as keyof typeof actions];
 if(!env.fixtureLoopback&&env.qaWriteTitle&&!qaActions.has(name))return json(503,{error:"WRITE_CUTOVER_PENDING"});
 if(!env.fixtureLoopback&&!env.qaWriteTitle&&env.providerStageOnly&&!providerStageActions.has(name))return json(503,{error:"WRITE_CUTOVER_PENDING"});
 if(!env.fixtureLoopback&&!env.writeEnabled&&!env.qaWriteTitle&&!(env.providerStageOnly&&providerStageActions.has(name)))return json(503,{error:"WRITE_CUTOVER_PENDING"});
 if(!env.fixtureLoopback&&providerActions.has(name)&&!env.providerActionsEnabled)return json(503,{error:"PROVIDER_CUTOVER_PENDING"});
 if(!env.fixtureLoopback&&!env.aiEnabled&&newAiActions.has(name))return json(503,{error:"AI_NOT_AVAILABLE"});
 const body=await boundedJson(request);if(!object(body)||!object(body.fields)||Object.keys(body.fields).length>80||Object.keys(body).some(k=>!['projectId','publicSlug','fields'].includes(k)))return json(400,{error:'INVALID_INPUT'});
 const fields=new FormData();for(const [key,value] of Object.entries(body.fields)){if(!/^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(key)||typeof value!=='string'||value.length>25000)return json(400,{error:'INVALID_INPUT'});fields.set(key,value);}
 if(action.scope==='project'&&(typeof body.projectId!=='string'||!uuid.test(body.projectId)))return json(400,{error:'INVALID_PROJECT'});if(action.scope==='public'&&(typeof body.publicSlug!=='string'||!slug.test(body.publicSlug)))return json(400,{error:'INVALID_SLUG'});
 return runWithContext(request,env,async ctx=>{const headers=new Headers(common);const finish=(status:number,data:unknown)=>{for(const [k,v] of ctx.headers)if(k.toLowerCase()!=='set-cookie'&&!['cache-control','content-type','vary'].includes(k.toLowerCase()))headers.set(k,v);for(const cookie of ctx.headers.getSetCookie())headers.append('Set-Cookie',cookie);return json(status,data,headers);};
  try{if(!publicActions.has(name)){const auth=await ctx.client.auth.getUser();if(auth.error||!auth.data.user)return finish(401,{error:'AUTH_REQUIRED',redirect:'/login',revalidate:[]});}
    if(!env.fixtureLoopback&&env.qaWriteTitle){
     const allowedQaLinks:Record<string,[string,string]>={addGitHubRepositoryAction:["repositoryUrl","https://github.com/gycha0109-beep/BuildMap"],addNotionResourceAction:["resourceUrl","https://www.notion.so/10538de5a5db4002a52c01b82e2cd097"],addFigmaResourceAction:["resourceUrl","https://www.figma.com/design/1nft568oZwqyeIDxShtWkC?node-id=0-1"]};const expected=allowedQaLinks[name];if(expected&&fields.get(expected[0])!==expected[1])return finish(403,{error:"QA_PROJECT_ONLY"});
     if(name==="createProjectAction"){if(fields.get("title")!==env.qaWriteTitle)return finish(403,{error:"QA_PROJECT_ONLY"});const e=await ctx.client.from("projects").select("id").eq("title",env.qaWriteTitle).limit(1);if(e.error||e.data?.length)return finish(403,{error:"QA_PROJECT_ONLY"});}
     else{if(action.scope!=="project"||typeof body.projectId!=="string")return finish(403,{error:"QA_PROJECT_ONLY"});const p=await ctx.client.from("projects").select("id,title,archived_at").eq("id",body.projectId).eq("title",env.qaWriteTitle).is("archived_at",null).maybeSingle();if(p.error||!p.data)return finish(403,{error:"QA_PROJECT_ONLY"});}
    }
    await action.invoke(fields,body.projectId as string|undefined,body.publicSlug as string|undefined);return finish(200,{redirect:null,revalidate:[...ctx.revalidated]});
  }catch(e){if(e instanceof ActionRedirect){const redirect=safeRedirect(e.path,name,env.origin);if(!redirect)return finish(500,{error:'INVALID_REDIRECT'});return finish(200,{redirect,revalidate:[...ctx.revalidated]});}return finish(500,{error:'ACTION_FAILED'});}
 });
};}
