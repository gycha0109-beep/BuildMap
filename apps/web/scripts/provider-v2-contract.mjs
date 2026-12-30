import assert from 'node:assert/strict'
import {stageVerifiedProviderV2,activateVerifiedProviderV2,loadActiveProviderV2,claimActiveProviderV2Refresh,completeActiveProviderV2Refresh,releaseActiveProviderV2Refresh,openProviderV2,providerV2Mode} from '../lib/provider-cutover/v2.ts'
const link='00000000-0000-4000-8000-000000000041'
const binding={binding_id:'00000000-0000-4000-8000-000000000051',project_link_id:link,builder_profile_id:'00000000-0000-4000-8000-000000000021',provider:'figma',legacy_subject:'fixture-user',legacy_account:'fixture-user',resource_id:'fixture-file',resource_type:'file',url:'https://figma.example/fixture-file',fingerprint:'a'.repeat(64),workspace_id:null,authorizer_user_id:null}
const env={BUILDMAP_PROVIDER_V2_MODE:'staged',FIGMA_CREDENTIAL_ENCRYPTION_KEY_V2:Buffer.alloc(32,7).toString('base64'),FIGMA_CREDENTIAL_PROOF_KEY_V2:Buffer.alloc(32,8).toString('hex')}
const active={...env,BUILDMAP_PROVIDER_V2_MODE:'active',FIGMA_CREDENTIAL_PROOF_KEY_V2:Buffer.alloc(32,8).toString('base64')}
const candidate={provider:'figma',providerSubject:'fixture-user',workspaceId:null,authorizerUserId:null,resourceId:'fixture-file',resourceType:'file',pointerUrl:binding.url,accessToken:'synthetic-access-only',refreshToken:'synthetic-refresh-only',accessTokenExpiresAt:new Date(Date.now()+3600000).toISOString()}
let row,locked=false;const calls=[]
const rpc={async rpc(name,args){
 calls.push(name)
 if(name==='get_provider_v2_continuity')return {data:binding,error:null}
 if(name==='stage_provider_oauth_v2'){
  row={...binding,ok:true,generation_id:args.p_generation_id,provider_subject:args.p_provider_subject,status:'staged',binding_proof:args.p_binding_proof,activation_proof:null,
   access_token_ciphertext:args.p_access_token_ciphertext,refresh_token_ciphertext:args.p_refresh_token_ciphertext,access_token_expires_at:args.p_access_token_expires_at,encryption_key_version:2,credential_version:1,created_at:new Date().toISOString()}
  assert.notEqual(row.access_token_ciphertext,candidate.accessToken);assert.match(row.access_token_ciphertext,/^v2\./)
  return {data:{ok:true,generation_id:row.generation_id,status:'staged'},error:null}
 }
 if(name==='get_provider_oauth_v2')return {data:row?.status===args.p_mode?{...row}:{ok:false},error:null}
 if(name==='activate_provider_oauth_v2'){row.status='active';row.activation_proof=args.p_activation_proof;return {data:{ok:true,generation_id:row.generation_id,status:'active'},error:null}}
 if(name==='claim_provider_oauth_v2_refresh'){if(locked)return {data:{ok:false},error:null};locked=true;return {data:{...row,lock_id:'00000000-0000-4000-8000-000000000071'},error:null}}
 if(name==='complete_provider_oauth_v2_refresh'){assert.equal(args.p_expected_version,row.credential_version);row.access_token_ciphertext=args.p_access_token_ciphertext;row.refresh_token_ciphertext=args.p_refresh_token_ciphertext;row.credential_version++;locked=false;return{data:{ok:true},error:null}}
 if(name==='release_provider_oauth_v2_refresh'){locked=false;return{data:{ok:true},error:null}}
 throw Error('unexpected RPC')
}}
assert.equal(providerV2Mode({}),'legacy')
await assert.rejects(stageVerifiedProviderV2(rpc,link,candidate,{}),/disabled/)
await assert.rejects(stageVerifiedProviderV2(rpc,link,{...candidate,providerSubject:'wrong'},env),/continuity/)
assert.ok(!calls.includes('stage_provider_oauth_v2'))
const {generationId}=await stageVerifiedProviderV2(rpc,link,candidate,env)
assert.equal(row.status,'staged')
await assert.rejects(loadActiveProviderV2(rpc,link,'figma',active),/not available/)
await assert.rejects(activateVerifiedProviderV2(rpc,link,'figma',generationId,async()=>({resourceId:'wrong',resourceType:'file'}),env),/continuity/)
assert.equal(row.status,'staged')
await activateVerifiedProviderV2(rpc,link,'figma',generationId,async input=>{assert.equal(input.accessToken,candidate.accessToken);assert.equal(input.pointerUrl,binding.url);return {resourceId:'fixture-file',resourceType:'file'}},env)
const loaded=await loadActiveProviderV2(rpc,link,'figma',active)
assert.equal(loaded.accessToken,candidate.accessToken)
assert.throws(()=>openProviderV2({...loaded.generation,resource_id:'wrong'},'access',row.access_token_ciphertext,env))
assert.throws(()=>openProviderV2(loaded.generation,'refresh',row.access_token_ciphertext,env))
assert.throws(()=>openProviderV2(loaded.generation,'access',row.access_token_ciphertext,{...env,FIGMA_CREDENTIAL_ENCRYPTION_KEY_V2:Buffer.alloc(32,9).toString('base64')}))
const original=row.activation_proof;row.activation_proof='a'.repeat(43)
await assert.rejects(loadActiveProviderV2(rpc,link,'figma',active),/proof invalid/);row.activation_proof=original
const claim=await claimActiveProviderV2Refresh(rpc,link,'figma',generationId,active);assert.equal(claim.refreshToken,candidate.refreshToken)
assert.equal(await completeActiveProviderV2Refresh(rpc,claim.generation,{accessToken:'rotated-access-fixture',refreshToken:'rotated-refresh-fixture',accessTokenExpiresAt:candidate.accessTokenExpiresAt},active),true)
assert.equal((await loadActiveProviderV2(rpc,link,'figma',active)).accessToken,'rotated-access-fixture')
const claim2=await claimActiveProviderV2Refresh(rpc,link,'figma',generationId,active);assert.equal(await releaseActiveProviderV2Refresh(rpc,claim2.generation),true)
console.log('PASS v2 staged/explicit activation/identity mismatch/no fallback/cryptographic context tamper/refresh/legacy-off contract (synthetic)')
