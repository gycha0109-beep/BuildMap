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
