import assert from "node:assert/strict";
import {makeAppEdgeHandler} from "./edge-handler.ts";
const origin='https://fixture.buildmap.invalid',url='https://fixture.supabase.co',publicKey='sb_publishable_fixture_only',prefix=url+'/functions/v1/buildmap-app-qa';
Deno.test('prepared Edge adapter has production writes and provider actions off by default',async()=>{
 const handler=makeAppEdgeHandler({url,publicKey,origin});const headers={Origin:origin,apikey:publicKey,'Content-Type':'application/json'};
 const write=await handler(new Request(prefix+'/api/__migration-action/createProjectAction',{method:'POST',headers,body:JSON.stringify({fields:{title:'Must not write'}})}));assert.equal(write.status,503);assert.equal((await write.json()).error,'WRITE_CUTOVER_PENDING');
 const denied=await handler(new Request(prefix+'/api/__migration-read/dashboard',{headers:{...headers,Origin:'https://foreign.invalid'}}));assert.equal(denied.status,403);
 const read=await handler(new Request(prefix+'/api/__migration-read/dashboard',{headers}));assert.equal(read.status,401);assert.equal(read.headers.get('X-BuildMap-Backend'),'supabase-edge-app-qa');
 const providers=makeAppEdgeHandler({url,publicKey,origin,writeEnabled:true});const provider=await providers(new Request(prefix+'/api/__migration-action/beginFigmaReadConnectionAction',{method:'POST',headers,body:JSON.stringify({projectId:'11111111-1111-4111-8111-111111111111',fields:{linkId:'synthetic'}})}));assert.equal(provider.status,503);assert.equal((await provider.json()).error,'PROVIDER_CUTOVER_PENDING');
});
Deno.test('provider-only stage leaves all unrelated writes locked and authenticates existing provider starts',async()=>{
 const headers={Origin:origin,apikey:publicKey,'Content-Type':'application/json'};
 const run=(h:ReturnType<typeof makeAppEdgeHandler>,name:string)=>h(new Request(prefix+'/api/__migration-action/'+name,{method:'POST',headers,body:JSON.stringify({projectId:'11111111-1111-4111-8111-111111111111',fields:{linkId:'synthetic'}})}));
 const h=makeAppEdgeHandler({url,publicKey,origin,providerStageOnly:true,providerActionsEnabled:true});
 for(const name of ['createProjectAction','disconnectFigmaReadConnectionAction','captureNotionObservationAction']){const r=await run(h,name);assert.equal(r.status,503);assert.equal((await r.json()).error,'WRITE_CUTOVER_PENDING');}
 for(const name of ['beginFigmaReadConnectionAction','beginNotionReadConnectionAction','beginGitHubReadConnectionAction']){const r=await run(h,name);assert.equal(r.status,401);}
 const off=makeAppEdgeHandler({url,publicKey,origin,providerStageOnly:true});const r=await run(off,'beginFigmaReadConnectionAction');assert.equal(r.status,503);assert.equal((await r.json()).error,'PROVIDER_CUTOVER_PENDING');
});
Deno.test('private QA mode admits only specifically scoped test action names and still requires auth',async()=>{
 const h=makeAppEdgeHandler({url,publicKey,origin,qaWriteTitle:'BuildMap Cloudflare QA 20261230 (synthetic)'});const headers={Origin:origin,apikey:publicKey,'Content-Type':'application/json'};
 const call=(name:string)=>h(new Request(prefix+'/api/__migration-action/'+name,{method:'POST',headers,body:JSON.stringify({projectId:'11111111-1111-4111-8111-111111111111',fields:{title:'BuildMap Cloudflare QA 20261230 (synthetic)'}})}));
 assert.equal((await call('publishProjectAction')).status,503);assert.equal((await call('disconnectNotionReadConnectionAction')).status,503);assert.equal((await call('createProjectAction')).status,401);assert.equal((await call('saveProblemDefinitionAction')).status,401);
});
Deno.test('initial release rejects new AI jobs before database writes',async()=>{
 const h=makeAppEdgeHandler({url,publicKey,origin,writeEnabled:true});const headers={Origin:origin,apikey:publicKey,'Content-Type':'application/json'};
 for(const action of ['generateAiDraftAction','assessExistingCaptureAction','captureAndAssessAction']){const r=await h(new Request(prefix+'/api/__migration-action/'+action,{method:'POST',headers,body:JSON.stringify({projectId:'11111111-1111-4111-8111-111111111111',fields:{body:'fixture'}})}));assert.equal(r.status,503);assert.equal((await r.json()).error,'AI_NOT_AVAILABLE');}
});
Deno.test("email OTP signup/recovery, resend limits and wrong codes use only authenticated provider API",async()=>{
 const previous=Deno.env.get("BUILDMAP_APP_ORIGIN"),old=globalThis.fetch;Deno.env.set("BUILDMAP_APP_ORIGIN","https://buildmap-connected-preview.gycha0109.workers.dev");
 const h=makeAppEdgeHandler({url,publicKey,origin,writeEnabled:true});const headers={Origin:origin,apikey:publicKey,"Content-Type":"application/json"};
 const calls:{path:string;body:Record<string,unknown>}[]=[];
 const user={id:"33330000-0000-4000-8000-000000000011",aud:"authenticated",email:"otp-fixture@example.invalid",role:"authenticated",created_at:"2026-01-01T00:00:00Z",app_metadata:{},user_metadata:{}};
 const b64=(s:string)=>btoa(s).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
 const token=b64('{"alg":"HS256","typ":"JWT"}')+"."+b64(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600,aud:"authenticated"}))+".fixture";
 globalThis.fetch=async(input,init)=>{
  const target=new URL(input instanceof Request?input.url:String(input));assert.equal(target.origin,url);
  const raw=init?.body??(input instanceof Request?await input.text():"{}");const body=JSON.parse(String(raw||"{}"));calls.push({path:target.pathname,body});
  if(target.pathname==="/auth/v1/verify"){
   if(body.token!=="12345678")return Response.json({code:"otp_expired",msg:"expired"},{status:403});
   return Response.json({access_token:token,refresh_token:"fixture-refresh",expires_in:3600,token_type:"bearer",user});
  }
  if(target.pathname==="/rest/v1/user_profiles")return Response.json({id:"33330000-0000-4000-8000-000000000021",auth_user_id:user.id,display_name:"Fixture"});
  if(target.pathname==="/rest/v1/builder_profiles")return Response.json({id:"33330000-0000-4000-8000-000000000031",user_profile_id:"33330000-0000-4000-8000-000000000021",public_display_name:"Fixture"});
  if(target.pathname==="/auth/v1/resend")return Response.json({code:"over_email_send_rate_limit",msg:"rate limited"},{status:429});
  if(target.pathname==="/auth/v1/recover")return Response.json({});
  throw Error("unexpected fixture route "+target.pathname);
 };
 const run=async(name:string,fields:Record<string,string>)=>{const r=await h(new Request(prefix+"/api/__migration-action/"+name,{method:"POST",headers,body:JSON.stringify({fields})}));assert.equal(r.status,200);return await r.json();};
 try{
  const email=user.email;
  assert.match((await run("signUpAction",{email,password:"fixture-password"})).redirect,/notice-required/);assert.equal(calls.length,0);
  assert.match((await run("verifyAuthEmailOtpAction",{email,token:"12",purpose:"signup"})).redirect,/otp-invalid/);assert.equal(calls.length,0);
  assert.match((await run("verifyAuthEmailOtpAction",{email,token:"00000000",purpose:"signup"})).redirect,/otp-invalid.*check-email/);
  assert.equal((await run("verifyAuthEmailOtpAction",{email,token:"12345678",purpose:"signup"})).redirect,"/dashboard");
  assert.match((await run("verifyAuthEmailOtpAction",{email,token:"12345678",purpose:"recovery"})).redirect,/password-recovery/);
  assert.match((await run("resendSignupOtpAction",{email})).redirect,/email-rate-limit.*check-email/);
  assert.match((await run("requestPasswordRecoveryAction",{email})).redirect,/recovery-requested/);
  assert.equal(calls.filter(x=>x.path==="/auth/v1/verify").length,3);assert.ok(calls.some(x=>x.path==="/auth/v1/verify"&&x.body.type==="recovery"));
 }finally{globalThis.fetch=old;if(previous===undefined)Deno.env.delete("BUILDMAP_APP_ORIGIN");else Deno.env.set("BUILDMAP_APP_ORIGIN",previous);}
});
