import {Buffer} from 'node:buffer';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

type Provider = 'figma' | 'notion'
type RpcResult = { data: unknown; error: unknown }
export type ProviderV2Rpc = { rpc(name:string,args:Record<string,unknown>):PromiseLike<RpcResult> }
export type ProviderV2Mode = 'legacy' | 'staged' | 'active'
type Binding = {binding_id:string;project_link_id:string;builder_profile_id:string;provider:Provider;legacy_subject:string;legacy_account:string|null;resource_id:string;resource_type:string;url:string;fingerprint:string;workspace_id:string|null;authorizer_user_id:string|null}
type Generation = Omit<Binding,'legacy_subject'|'legacy_account'> & {generation_id:string;provider_subject:string;status:'staged'|'active';binding_proof:string;activation_proof:string|null;access_token_ciphertext:string;refresh_token_ciphertext:string;access_token_expires_at:string|null;encryption_key_version:2;credential_version:number;created_at:string;lock_id?:string}
export type VerifiedProviderCandidate = {provider:Provider;providerSubject:string;workspaceId:string|null;authorizerUserId:string|null;resourceId:string;resourceType:string;pointerUrl:string;accessToken:string;refreshToken:string;accessTokenExpiresAt:string|null}

export function providerV2Mode(env:NodeJS.ProcessEnv=process.env):ProviderV2Mode {
 const mode=env.BUILDMAP_PROVIDER_V2_MODE
 if(!mode||mode==='legacy')return 'legacy'
 if(mode==='staged'||mode==='active')return mode
 throw Error('invalid provider migration mode')
}
export function figmaPublicOAuthEnabled(env:NodeJS.ProcessEnv=process.env){return providerV2Mode(env)==="legacy"||env.BUILDMAP_FIGMA_PUBLIC_OAUTH_ENABLED==="1"}
export function providerNativeEnabled(env:NodeJS.ProcessEnv=process.env){return providerV2Mode(env)==="active"&&env.BUILDMAP_PROVIDER_V2_NATIVE_ENABLED==="1"}
export function providerCanStage(env:NodeJS.ProcessEnv=process.env){return providerV2Mode(env)==="staged"||providerNativeEnabled(env)}
function serverKey(provider:Provider,kind:'ENCRYPTION_KEY'|'PROOF_KEY',env:NodeJS.ProcessEnv){
 // Supabase Edge runs Deno; some runtime releases expose a server-side Window alias.
 if(typeof window!=='undefined'&&!(globalThis as {Deno?:{version?:unknown}}).Deno?.version)throw Error('server only')
 const name=provider.toUpperCase()+'_CREDENTIAL_'+kind+'_V2',raw=env[name]
 // A stored 32-byte proof key may be encoded either canonically as base64 or as 64 lowercase hex digits. Both preserve exactly the same key bytes.
 if(kind==='PROOF_KEY'&&raw&&/^[a-f0-9]{64}$/.test(raw))return Buffer.from(raw,'hex')
 if(!raw||!/^([A-Za-z0-9+/]{4}){10}[A-Za-z0-9+/]{3}=$/.test(raw))throw Error('missing or invalid v2 provider server key')
 const key=Buffer.from(raw,'base64')
 if(key.length!==32||key.toString('base64')!==raw)throw Error('invalid v2 provider server key')
 return key
}
function record(value:unknown):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('invalid provider v2 response')
 return value as Record<string,unknown>
}
function text(r:Record<string,unknown>,k:string):string {
 const v=r[k]
 if(typeof v!=='string'||!v)throw Error('invalid provider v2 response')
 return v
}
function optional(r:Record<string,unknown>,k:string):string|null {
 return r[k]==null?null:text(r,k)
}
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
function binding(value:unknown,provider:Provider,link:string):Binding {
 const r=record(value)
 const b={binding_id:text(r,'binding_id'),project_link_id:text(r,'project_link_id'),builder_profile_id:text(r,'builder_profile_id'),provider:r.provider as Provider,
 legacy_subject:r.legacy_subject==null?'':text(r,'legacy_subject'),legacy_account:optional(r,'legacy_account'),resource_id:text(r,'resource_id'),resource_type:text(r,'resource_type'),
 url:text(r,'url'),fingerprint:text(r,'fingerprint'),workspace_id:optional(r,'workspace_id'),authorizer_user_id:optional(r,'authorizer_user_id')}
 if(b.provider!==provider||b.project_link_id!==link||![b.binding_id,b.project_link_id,b.builder_profile_id].every(x=>UUID.test(x))||!/^[a-f0-9]{64}$/.test(b.fingerprint))throw Error('provider continuity mismatch')
 return b
}
function generation(value:unknown,provider:Provider,link:string,mode:'staged'|'active'):Generation {
 const r=record(value)
 if(r.ok!==true||r.status!==mode||r.encryption_key_version!==2||typeof r.credential_version!=='number'||!Number.isSafeInteger(r.credential_version)||r.credential_version<1)throw Error('v2 credential not available')
 const b=binding(r,provider,link)
 const g={...b,generation_id:text(r,'generation_id'),provider_subject:text(r,'provider_subject'),status:mode,binding_proof:text(r,'binding_proof'),activation_proof:optional(r,'activation_proof'),
 access_token_ciphertext:text(r,'access_token_ciphertext'),refresh_token_ciphertext:text(r,'refresh_token_ciphertext'),access_token_expires_at:optional(r,'access_token_expires_at'),
 encryption_key_version:2 as const,credential_version:r.credential_version,created_at:text(r,'created_at'),...(typeof r.lock_id==='string'?{lock_id:r.lock_id}:{})}
 if(!UUID.test(g.generation_id)||g.lock_id&&!UUID.test(g.lock_id))throw Error('invalid provider generation identity')
 return g
}
type Identity = Pick<Generation,'generation_id'|'binding_id'|'project_link_id'|'builder_profile_id'|'provider'|'fingerprint'|'provider_subject'|'workspace_id'|'authorizer_user_id'|'resource_id'|'resource_type'|'url'>
function identityBytes(g:Identity,kind:string){
 return Buffer.from(JSON.stringify(['buildmap-provider-credential-v2',kind,g.generation_id,g.binding_id,g.project_link_id,g.builder_profile_id,g.provider,g.fingerprint,g.provider_subject,g.workspace_id,g.authorizer_user_id,g.resource_id,g.resource_type,g.url]),'utf8')
}
function proof(g:Identity,kind:'binding'|'activation',env:NodeJS.ProcessEnv){
 return createHmac('sha256',serverKey(g.provider,'PROOF_KEY',env)).update(identityBytes(g,kind)).digest('base64url')
}
function verifyProof(g:Generation,kind:'binding'|'activation',env:NodeJS.ProcessEnv){
 const given=kind==='binding'?g.binding_proof:g.activation_proof
 const expected=proof(g,kind,env)
 if(!given||!(/^[A-Za-z0-9_-]{43}$/).test(given)||!timingSafeEqual(Buffer.from(given),Buffer.from(expected)))throw Error('v2 provider proof invalid')
}
export function sealProviderV2(g:Identity,kind:'access'|'refresh',token:string,env:NodeJS.ProcessEnv=process.env){
 if(!token||token.length>5000)throw Error('invalid provider token length')
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',serverKey(g.provider,'ENCRYPTION_KEY',env),nonce)
 cipher.setAAD(identityBytes(g,kind))
 const encrypted=Buffer.concat([cipher.update(token,'utf8'),cipher.final()])
 return ['v2',nonce.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.')
}
export function openProviderV2(g:Identity,kind:'access'|'refresh',sealed:string,env:NodeJS.ProcessEnv=process.env){
 const [version,n,t,c,extra]=sealed.split('.')
 if(version!=='v2'||!n||!t||!c||extra!==undefined||sealed.length>8192||![n,t,c].every(x=>/^[A-Za-z0-9_-]+$/.test(x)))throw Error('invalid v2 ciphertext')
 const nonce=Buffer.from(n,'base64url'),tag=Buffer.from(t,'base64url'),encrypted=Buffer.from(c,'base64url')
 if(nonce.length!==12||tag.length!==16||!encrypted.length)throw Error('invalid v2 ciphertext')
 const cipher=createDecipheriv('aes-256-gcm',serverKey(g.provider,'ENCRYPTION_KEY',env),nonce)
 cipher.setAAD(identityBytes(g,kind));cipher.setAuthTag(tag)
 return Buffer.concat([cipher.update(encrypted),cipher.final()]).toString('utf8')
}
async function call(rpc:ProviderV2Rpc,name:string,args:Record<string,unknown>){
 const result=await rpc.rpc(name,args)
 if(result.error)throw Error('provider v2 operation rejected')
 return result.data
}
function continuity(b:Binding,v:VerifiedProviderCandidate){
 if(b.provider!==v.provider||b.resource_id!==v.resourceId||b.resource_type!==v.resourceType||b.url!==v.pointerUrl)throw Error('provider resource continuity mismatch')
 if(v.provider==='figma'){
  if(b.legacy_subject!==v.providerSubject||v.workspaceId!==null||v.authorizerUserId!==null||!v.accessTokenExpiresAt||Date.parse(v.accessTokenExpiresAt)<=Date.now())throw Error('provider identity continuity mismatch')
 }else if(!b.workspace_id||!b.authorizer_user_id||b.workspace_id!==v.workspaceId||b.authorizer_user_id!==v.authorizerUserId||v.accessTokenExpiresAt!==null)throw Error('provider identity continuity mismatch')
}
export async function stageVerifiedProviderV2(rpc:ProviderV2Rpc,link:string,v:VerifiedProviderCandidate,env:NodeJS.ProcessEnv=process.env){
 if(!providerCanStage(env))throw Error('provider staging disabled')
 const b=binding(await call(rpc,'get_provider_v2_continuity',{p_project_link_id:link,p_provider:v.provider}),v.provider,link)
 continuity(b,v)
 const g:Identity={...b,generation_id:randomUUID(),provider_subject:v.providerSubject,workspace_id:v.workspaceId,authorizer_user_id:v.authorizerUserId}
 const result=record(await call(rpc,'stage_provider_oauth_v2',{p_generation_id:g.generation_id,p_project_link_id:link,p_provider:v.provider,p_expected_fingerprint:b.fingerprint,
 p_provider_subject:v.providerSubject,p_workspace_id:v.workspaceId,p_authorizer_user_id:v.authorizerUserId,p_resource_id:v.resourceId,p_resource_type:v.resourceType,p_binding_proof:proof(g,'binding',env),
 p_access_token_ciphertext:sealProviderV2(g,'access',v.accessToken,env),p_refresh_token_ciphertext:sealProviderV2(g,'refresh',v.refreshToken,env),p_access_token_expires_at:v.accessTokenExpiresAt}))
 if(result.ok!==true||result.generation_id!==g.generation_id||result.status!=='staged')throw Error('provider staging failed')
 return {generationId:g.generation_id}
}
type FreshResourceRead=(input:{accessToken:string;provider:Provider;resourceId:string;resourceType:string;pointerUrl:string})=>Promise<{resourceId:string;resourceType:string}>
export async function activateVerifiedProviderV2(rpc:ProviderV2Rpc,link:string,provider:Provider,generationId:string,verifyFreshRead:FreshResourceRead,env:NodeJS.ProcessEnv=process.env){
 if(!providerCanStage(env))throw Error('provider activation disabled')
 const g=generation(await call(rpc,'get_provider_oauth_v2',{p_project_link_id:link,p_provider:provider,p_generation_id:generationId,p_mode:'staged'}),provider,link,'staged')
 if(g.generation_id!==generationId)throw Error('provider generation mismatch')
 verifyProof(g,'binding',env)
 const verified=await verifyFreshRead({accessToken:openProviderV2(g,'access',g.access_token_ciphertext,env),provider,resourceId:g.resource_id,resourceType:g.resource_type,pointerUrl:g.url})
 if(verified.resourceId!==g.resource_id||verified.resourceType!==g.resource_type)throw Error('provider resource continuity mismatch')
 const result=record(await call(rpc,'activate_provider_oauth_v2',{p_project_link_id:link,p_provider:provider,p_generation_id:g.generation_id,p_expected_fingerprint:g.fingerprint,p_activation_proof:proof(g,'activation',env)}))
 if(result.ok!==true||result.generation_id!==g.generation_id||result.status!=='active')throw Error('provider activation failed')
 return {generationId:g.generation_id}
}
export async function loadActiveProviderV2(rpc:ProviderV2Rpc,link:string,provider:Provider,env:NodeJS.ProcessEnv=process.env){
 if(providerV2Mode(env)!=='active')throw Error('provider v2 reading disabled')
 const g=generation(await call(rpc,'get_provider_oauth_v2',{p_project_link_id:link,p_provider:provider,p_generation_id:null,p_mode:'active'}),provider,link,'active')
 verifyProof(g,'binding',env);verifyProof(g,'activation',env)
 return {generation:g,accessToken:openProviderV2(g,'access',g.access_token_ciphertext,env)}
}
export async function claimActiveProviderV2Refresh(rpc:ProviderV2Rpc,link:string,provider:Provider,generationId:string,env:NodeJS.ProcessEnv=process.env){
 if(providerV2Mode(env)!=='active')throw Error('provider v2 reading disabled')
 // Validate active proofs before obtaining a lease; re-validate the leased state.
 const {generation:prior}=await loadActiveProviderV2(rpc,link,provider,env)
 if(prior.generation_id!==generationId)throw Error('provider generation mismatch')
 const g=generation(await call(rpc,'claim_provider_oauth_v2_refresh',{p_project_link_id:link,p_provider:provider,p_generation_id:generationId}),provider,link,'active')
 if(g.generation_id!==generationId||!g.lock_id)throw Error('provider refresh unavailable')
 verifyProof(g,'binding',env);verifyProof(g,'activation',env)
 return {generation:g,refreshToken:openProviderV2(g,'refresh',g.refresh_token_ciphertext,env)}
}
export async function completeActiveProviderV2Refresh(rpc:ProviderV2Rpc,g:Generation,next:{accessToken:string;refreshToken:string;accessTokenExpiresAt:string|null},env:NodeJS.ProcessEnv=process.env){
 if(providerV2Mode(env)!=='active'||!g.lock_id||g.status!=='active')throw Error('provider refresh unavailable')
 verifyProof(g,'binding',env);verifyProof(g,'activation',env)
 const row=record(await call(rpc,'complete_provider_oauth_v2_refresh',{p_project_link_id:g.project_link_id,p_provider:g.provider,p_generation_id:g.generation_id,p_lock_id:g.lock_id,p_expected_version:g.credential_version,
 p_access_token_ciphertext:sealProviderV2(g,'access',next.accessToken,env),p_refresh_token_ciphertext:sealProviderV2(g,'refresh',next.refreshToken,env),p_access_token_expires_at:next.accessTokenExpiresAt}))
 return row.ok===true
}
export async function releaseActiveProviderV2Refresh(rpc:ProviderV2Rpc,g:Generation){
 if(!g.lock_id)return false
 return record(await call(rpc,'release_provider_oauth_v2_refresh',{p_project_link_id:g.project_link_id,p_provider:g.provider,p_generation_id:g.generation_id,p_lock_id:g.lock_id})).ok===true
}

export async function isActiveProviderV2(rpc:ProviderV2Rpc,link:string,provider:Provider,env:NodeJS.ProcessEnv=process.env){
 if(providerV2Mode(env)!=="active")return false;
 if(providerSharedEnabled(env)){try{await resolveSharedResourceV2(rpc,link,provider,env);return true;}catch{return false;}}
 try{const g=generation(await call(rpc,"get_provider_oauth_v2",{p_project_link_id:link,p_provider:provider,p_generation_id:null,p_mode:"active"}),provider,link,"active");verifyProof(g,"binding",env);verifyProof(g,"activation",env);return true;}catch{return false;}
}

export function providerSharedEnabled(env:NodeJS.ProcessEnv=process.env){return providerNativeEnabled(env)&&env.BUILDMAP_PROVIDER_V2_SHARED_ENABLED==="1"}
export type SharedContext={kind:"anchor"|"shared"|"none"|"ambiguous"|"history_blocked"|"unavailable";link_id?:string;url?:string;builder_profile_id?:string;project_id?:string;generation_id?:string;anchor_link_id?:string;subject?:string;workspace?:string|null;authorizer?:string|null;fingerprint?:string;connected?:boolean;expected_resource_id?:string|null;expected_resource_type?:string|null;resource_id?:string|null;resource_type?:string|null;proof?:string|null}
export async function getSharedProviderContext(rpc:ProviderV2Rpc,link:string,provider:Provider,env:NodeJS.ProcessEnv=process.env):Promise<SharedContext>{
 if(!providerSharedEnabled(env))return {kind:"none"};
 const c=record(await call(rpc,"get_provider_v2_shared_context",{p_link:link,p_provider:provider})) as SharedContext;
 if(!["anchor","shared","none","ambiguous","history_blocked","unavailable"].includes(c.kind))throw Error("Invalid shared provider response");
 if((c.kind==="anchor"||c.kind==="shared")&&(c.link_id!==link||!c.url||!c.generation_id||!UUID.test(c.generation_id)||!c.anchor_link_id||!UUID.test(c.anchor_link_id)||!c.builder_profile_id||!UUID.test(c.builder_profile_id)))throw Error("Shared provider identity mismatch");
 return c;
}
function sharedProof(c:SharedContext,provider:Provider,resourceId:string,resourceType:string,env:NodeJS.ProcessEnv){
 return createHmac("sha256",serverKey(provider,"PROOF_KEY",env)).update(JSON.stringify(["buildmap-shared-resource-v2",provider,c.generation_id,c.anchor_link_id,c.builder_profile_id,c.project_id,c.link_id,c.url,c.subject,c.workspace,c.authorizer,c.fingerprint,resourceId,resourceType])).digest("base64url");
}
export async function loadSharedAnchor(rpc:ProviderV2Rpc,c:SharedContext,provider:Provider,env:NodeJS.ProcessEnv=process.env){
 if(!c.anchor_link_id||!c.generation_id)throw Error("Missing shared anchor");
 const loaded=await loadActiveProviderV2(rpc,c.anchor_link_id,provider,env),g=loaded.generation;
 if(g.generation_id!==c.generation_id||g.builder_profile_id!==c.builder_profile_id||g.provider_subject!==c.subject||g.workspace_id!==(c.workspace??null)||g.authorizer_user_id!==(c.authorizer??null))throw Error("Shared provider anchor mismatch");
 return loaded;
}
export async function resolveSharedResourceV2(rpc:ProviderV2Rpc,link:string,provider:Provider,env:NodeJS.ProcessEnv=process.env){
 const c=await getSharedProviderContext(rpc,link,provider,env);
 if(!c.connected||!(c.kind==="anchor"||c.kind==="shared"))throw Error("Provider resource disconnected");
 const loaded=await loadSharedAnchor(rpc,c,provider,env);
 if(c.kind==="anchor")return {...loaded,resourceId:loaded.generation.resource_id,resourceType:loaded.generation.resource_type,url:loaded.generation.url,anchorLink:link};
 if(!c.resource_id||!c.resource_type||!c.proof||!c.fingerprint||!/^[a-f0-9]{64}$/.test(c.fingerprint)||!/^[A-Za-z0-9_-]{43}$/.test(c.proof)||!timingSafeEqual(Buffer.from(c.proof),Buffer.from(sharedProof(c,provider,c.resource_id,c.resource_type,env))))throw Error("Shared resource proof invalid");
 return {...loaded,resourceId:c.resource_id,resourceType:c.resource_type,url:c.url,anchorLink:c.anchor_link_id!};
}
export async function saveSharedResourceV2(rpc:ProviderV2Rpc,c:SharedContext,provider:Provider,resourceId:string,resourceType:string,env:NodeJS.ProcessEnv=process.env){
 if(!providerSharedEnabled(env)||c.kind!=="shared"||!c.link_id||!c.generation_id||!c.fingerprint)throw Error("Shared resource unavailable");
 if(c.expected_resource_id&&(provider==="notion"?c.expected_resource_id.replaceAll("-","").toLowerCase()!==resourceId.replaceAll("-","").toLowerCase():c.expected_resource_id!==resourceId)||c.expected_resource_type&&c.expected_resource_type!==resourceType)throw Error("Historical resource continuity mismatch");
 const row=record(await call(rpc,"save_provider_v2_shared_resource",{p_link:c.link_id,p_provider:provider,p_generation:c.generation_id,p_fingerprint:c.fingerprint,p_resource_id:resourceId,p_resource_type:resourceType,p_proof:sharedProof(c,provider,resourceId,resourceType,env)}));
 if(row.ok!==true)throw Error("Shared resource save failed");
}
