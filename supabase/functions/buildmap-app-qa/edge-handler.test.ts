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
