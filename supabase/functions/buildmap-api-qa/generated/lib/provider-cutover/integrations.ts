import type {SupabaseClient} from "@supabase/supabase-js";
import {activateVerifiedProviderV2,claimActiveProviderV2Refresh,completeActiveProviderV2Refresh,loadActiveProviderV2,providerV2Mode,providerCanStage,providerNativeEnabled,providerSharedEnabled,getSharedProviderContext,loadSharedAnchor,resolveSharedResourceV2,saveSharedResourceV2,stageVerifiedProviderV2,type VerifiedProviderCandidate,releaseActiveProviderV2Refresh} from "./v2.ts";
import {readBoundedFigmaContext,refreshFigmaTokens,verifyFigmaFileAccess,FigmaProviderError} from "../figma/api.ts";
import {readBoundedNotionResource,refreshNotionTokens,verifyNotionProjectResource,NotionProviderError} from "../notion/api.ts";
import {parseCanonicalFigmaResourceUrl} from "../figma/resource.ts";
import {parseCanonicalNotionResourceUrl} from "../notion/resource.ts";

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const compact=(value:string)=>value.replaceAll("-","").toLowerCase();
export async function providerStageV2(supabase:SupabaseClient,link:string,provider:"figma"|"notion",strict=false){
 if(!providerCanStage())return null;
 const result=await supabase.rpc("get_provider_v2_status",{p_project_link_id:link,p_provider:provider});
 if(result.error||!result.data||typeof result.data!=="object"){if(strict)throw Error("V2 status unavailable");return null;}
 const r=result.data as {status?:string;generation_id?:string;expired?:boolean};
 if((r.status!=="staged"&&r.status!=="active")||!r.generation_id||!uuid.test(r.generation_id))return null;
 return {status:r.status,generationId:r.generation_id,expired:r.expired===true};
}
export async function preflightProviderV2(supabase:SupabaseClient,link:string,provider:"figma"|"notion"){
 if(!providerCanStage())throw Error("Provider staging unavailable");
 if(providerNativeEnabled()){
  const kind=await supabase.rpc("get_provider_v2_link_kind",{p_project_link_id:link,p_provider:provider});
  if(kind.error)throw Error("Provider ownership unavailable");
  if(kind.data?.kind==="new"||kind.data?.kind==="historical_reconnect")return;
  if(kind.data?.kind!=="existing")throw Error("Provider identity group or historical recovery required");
 }
 const result=await supabase.rpc("get_provider_v2_continuity",{p_project_link_id:link,p_provider:provider});
 if(result.error||!result.data||typeof result.data!=="object")throw Error("Historical provider continuity unavailable");
 const stage=await providerStageV2(supabase,link,provider,true);
 if(stage?.status==="active"||stage?.status==="staged"&&!stage.expired)throw Error("Existing authorization generation");
 if(stage?.expired){
  const abandoned=await supabase.rpc("abandon_expired_provider_v2",{p_project_link_id:link,p_provider:provider,p_generation_id:stage.generationId});
  if(abandoned.error||abandoned.data?.ok!==true)throw Error("Expired staged authorization cannot be abandoned");
 }
}
export async function activateExistingProviderV2(supabase:SupabaseClient,link:string,provider:"figma"|"notion",generationId:string){
 if(!uuid.test(generationId))throw Error("Invalid generation");
 return activateVerifiedProviderV2(supabase,link,provider,generationId,async candidate=>{
  if(candidate.provider==="figma"){
   const pointer=parseCanonicalFigmaResourceUrl(candidate.pointerUrl);
   if(!pointer||pointer.fileKey!==candidate.resourceId)throw Error("Figma continuity mismatch");
   await verifyFigmaFileAccess(candidate.accessToken,pointer.fileKey);
   const result=await readBoundedFigmaContext({accessToken:candidate.accessToken,fileKey:pointer.fileKey,nodeId:pointer.nodeId});
   return{resourceId:result.fileKey,resourceType:result.resourceType};
  }
  const pointer=parseCanonicalNotionResourceUrl(candidate.pointerUrl);
  if(!pointer||compact(pointer.resourceId)!==compact(candidate.resourceId))throw Error("Notion continuity mismatch");
  const verified=await verifyNotionProjectResource(candidate.accessToken,pointer.resourceId);
  if(!verified||compact(verified.id)!==compact(candidate.resourceId))throw Error("Notion continuity mismatch");
  const result=await readBoundedNotionResource({accessToken:candidate.accessToken,resourceId:pointer.resourceId,resourceType:verified.type});
  if(compact(result.resourceId)!==compact(candidate.resourceId)||result.objectType!==verified.type)throw Error("Notion continuity mismatch");
  return{resourceId:candidate.resourceId,resourceType:result.objectType};
 });
}
async function scopedPointer(supabase:SupabaseClient,projectId:string,linkId:string,provider:"figma"|"notion"){
 const link=await supabase.from("project_links").select("id,url").eq("id",linkId).eq("project_id",projectId).eq("link_type",provider).is("archived_at",null).maybeSingle();
 if(link.error||!link.data)throw Error("Provider link unavailable");
 return link.data.url as string;
}
export async function readFigmaV2(input:{supabase:SupabaseClient;projectId:string;linkId:string}){
 const {supabase,linkId}=input;
 const url=await scopedPointer(supabase,input.projectId,linkId,"figma");
 const pointer=parseCanonicalFigmaResourceUrl(url), resolved=providerSharedEnabled()?await resolveSharedResourceV2(supabase,linkId,"figma"):null, loaded=resolved??await loadActiveProviderV2(supabase,linkId,"figma");
 const g=loaded.generation;
 if(!pointer||(resolved?.url??g.url)!==url||(resolved?.resourceId??g.resource_id)!==pointer.fileKey)throw Error("Provider continuity mismatch");
 let token=loaded.accessToken;
 let refreshed=false;
 async function refresh(){
  refreshed=true;
  const claimed=await claimActiveProviderV2Refresh(supabase,resolved?.anchorLink??linkId,"figma",g.generation_id);
  try{
   const rotated=await refreshFigmaTokens(claimed.refreshToken);
   const committed=await completeActiveProviderV2Refresh(supabase,claimed.generation,{accessToken:rotated.accessToken,refreshToken:rotated.refreshToken??claimed.refreshToken,accessTokenExpiresAt:new Date(Date.now()+rotated.expiresIn*1000).toISOString()});
   if(!committed)throw Error("V2 refresh not persisted");
   token=rotated.accessToken;
  }finally{await releaseActiveProviderV2Refresh(supabase,claimed.generation);}
 }
 if(!g.access_token_expires_at||Date.parse(g.access_token_expires_at)<=Date.now()+5*60_000)await refresh();
 const read=()=>readBoundedFigmaContext({accessToken:token,fileKey:pointer!.fileKey,nodeId:pointer!.nodeId});
 let preview;
 try{preview=await read();}catch(error){if(refreshed||!(error instanceof FigmaProviderError)||error.status!==401)throw error;await refresh();preview=await read();}
 if(preview.fileKey!==(resolved?.resourceId??g.resource_id)||preview.resourceType!==(resolved?.resourceType??g.resource_type)||preview.selectedNodeId!==pointer.nodeId)throw Error("Provider resource changed");
 return{canonicalUrl:url,observedAt:new Date().toISOString(),...preview};
}
export async function readNotionV2(input:{supabase:SupabaseClient;projectId:string;linkId:string}){
 const {supabase,linkId}=input;
 const url=await scopedPointer(supabase,input.projectId,linkId,"notion");
 const pointer=parseCanonicalNotionResourceUrl(url), resolved=providerSharedEnabled()?await resolveSharedResourceV2(supabase,linkId,"notion"):null, loaded=resolved??await loadActiveProviderV2(supabase,linkId,"notion");
 const g=loaded.generation;
 const verifiedId=resolved?.resourceId??g.resource_id,verifiedType=resolved?.resourceType??g.resource_type;
 if(!pointer||(resolved?.url??g.url)!==url||compact(verifiedId)!==compact(pointer.resourceId)||(verifiedType!=="page"&&verifiedType!=="database"))throw Error("Provider continuity mismatch");
 const resourceType=verifiedType;
 const read=(accessToken:string)=>readBoundedNotionResource({accessToken,resourceId:pointer.resourceId,resourceType});
 let preview;
 try{preview=await read(loaded.accessToken);}
 catch(error){
  if(!(error instanceof NotionProviderError)||error.status!==401)throw error;
  const claimed=await claimActiveProviderV2Refresh(supabase,resolved?.anchorLink??linkId,"notion",g.generation_id);
  try{
   const rotated=await refreshNotionTokens(claimed.refreshToken);
   if(rotated.botId!==g.provider_subject||rotated.workspaceId!==g.workspace_id||(rotated.authorizerUserId!==null&&rotated.authorizerUserId!==g.authorizer_user_id))throw Error("Notion refresh identity changed");
   const committed=await completeActiveProviderV2Refresh(supabase,claimed.generation,{accessToken:rotated.accessToken,refreshToken:rotated.refreshToken,accessTokenExpiresAt:null});
   if(!committed)throw Error("V2 refresh not persisted");
   preview=await read(rotated.accessToken);
  }finally{await releaseActiveProviderV2Refresh(supabase,claimed.generation);}
 }
 if(compact(preview.resourceId)!==compact(verifiedId)||preview.objectType!==resourceType)throw Error("Provider resource changed");
 return{canonicalUrl:url,workspaceLabel:null,observedAt:new Date().toISOString(),...preview};
}

export async function stageProviderConnectionV2(supabase:SupabaseClient,link:string,candidate:VerifiedProviderCandidate,label:string){
 if(providerNativeEnabled()){
  const kind=await supabase.rpc("get_provider_v2_link_kind",{p_project_link_id:link,p_provider:candidate.provider});
  if(kind.error)throw Error("Provider ownership unavailable");
  if(kind.data?.kind==="new"||kind.data?.kind==="historical_reconnect"){
   const created=await supabase.rpc("create_provider_v2_native_binding",{p_link:link,p_provider:candidate.provider,p_pointer_url:candidate.pointerUrl,p_subject:candidate.providerSubject,p_account:candidate.workspaceId,p_authorizer:candidate.authorizerUserId,p_resource_id:candidate.resourceId,p_resource_type:candidate.resourceType,p_resource_label:label});
   if(created.error||created.data?.ok!==true)throw Error("New provider binding rejected");
  }else if(kind.data?.kind!=="existing")throw Error("Provider identity group or historical recovery required");
 }
 return stageVerifiedProviderV2(supabase,link,candidate);
}
export async function disconnectProviderV2(supabase:SupabaseClient,link:string,provider:"figma"|"notion"){
 if(!providerNativeEnabled())throw Error("V2 disconnect unavailable");
 if(providerSharedEnabled()){
  const c=await getSharedProviderContext(supabase,link,provider);
  if(c.kind==="shared"||c.kind==="anchor"){
   const result=await supabase.rpc("disconnect_provider_v2_resource",{p_link:link,p_provider:provider});
   if(result.error||result.data?.ok!==true)throw Error("V2 resource retirement rejected");
   return;
  }
  if(c.kind!=="none")throw Error("V2 resource unavailable");
 }
 const status=await providerStageV2(supabase,link,provider,true);
 if(!status)throw Error("No V2 generation");
 const result=await supabase.rpc("retire_provider_oauth_v2",{p_project_link_id:link,p_provider:provider,p_generation_id:status.generationId});
 if(result.error||result.data?.ok!==true)throw Error("V2 retirement rejected");
}

export async function claimProviderConnectionV2(supabase:SupabaseClient,link:string,provider:"figma"|"notion"){
 if(!providerNativeEnabled())return null;
 const result=await supabase.rpc("claim_provider_v2_connect",{p_link:link,p_provider:provider});
 if(result.error||result.data?.ok!==true||typeof result.data.lease_id!=="string"||!uuid.test(result.data.lease_id))throw Error("Provider connection already in progress");
 return result.data.lease_id as string;
}
export async function releaseProviderConnectionV2(supabase:SupabaseClient,link:string,provider:"figma"|"notion",lease:string|null){
 if(lease)try{await supabase.rpc("release_provider_v2_connect",{p_link:link,p_provider:provider,p_lease:lease});}catch{/* lease expires automatically */}
}

export async function tryConnectSharedProviderV2(supabase:SupabaseClient,projectId:string,link:string,provider:"figma"|"notion"){
 if(!providerSharedEnabled())return false;
 const c=await getSharedProviderContext(supabase,link,provider);
 if(c.kind==="none")return false; // only then start a new OAuth grant
 if(c.kind!=="anchor"&&c.kind!=="shared")throw Error("Shared identity or history unavailable");
 const url=await scopedPointer(supabase,projectId,link,provider);
 if(c.url!==url||!c.anchor_link_id)throw Error("Shared pointer changed");
 const loaded=await loadSharedAnchor(supabase,c,provider),g=loaded.generation;
 let token=loaded.accessToken;
 async function refresh(){
  const claimed=await claimActiveProviderV2Refresh(supabase,c.anchor_link_id!,provider,g.generation_id);
  try{
   if(provider==="figma"){
    const next=await refreshFigmaTokens(claimed.refreshToken);
    if(!await completeActiveProviderV2Refresh(supabase,claimed.generation,{accessToken:next.accessToken,refreshToken:next.refreshToken??claimed.refreshToken,accessTokenExpiresAt:new Date(Date.now()+next.expiresIn*1000).toISOString()}))throw Error("Group refresh rejected");
    token=next.accessToken;
   }else{
    const next=await refreshNotionTokens(claimed.refreshToken);
    if(next.botId!==g.provider_subject||next.workspaceId!==g.workspace_id||next.authorizerUserId!==null&&next.authorizerUserId!==g.authorizer_user_id)throw Error("Group identity changed");
    if(!await completeActiveProviderV2Refresh(supabase,claimed.generation,{accessToken:next.accessToken,refreshToken:next.refreshToken,accessTokenExpiresAt:null}))throw Error("Group refresh rejected");
    token=next.accessToken;
   }
  }finally{await releaseActiveProviderV2Refresh(supabase,claimed.generation);}
 }
 let refreshed=false;
 if(provider==="figma"&&(!g.access_token_expires_at||Date.parse(g.access_token_expires_at)<=Date.now()+5*60_000)){await refresh();refreshed=true;}
 async function verify(){
  if(provider==="figma"){
   const pointer=parseCanonicalFigmaResourceUrl(url);if(!pointer)throw Error("Invalid Figma pointer");
   await verifyFigmaFileAccess(token,pointer.fileKey);
   const preview=await readBoundedFigmaContext({accessToken:token,fileKey:pointer.fileKey,nodeId:pointer.nodeId});
   if(preview.fileKey!==pointer.fileKey||preview.selectedNodeId!==pointer.nodeId)throw Error("Figma resource mismatch");
   return {id:preview.fileKey,type:preview.resourceType};
  }
  const pointer=parseCanonicalNotionResourceUrl(url);if(!pointer)throw Error("Invalid Notion pointer");
  const verified=await verifyNotionProjectResource(token,pointer.resourceId);if(!verified)throw Error("Notion resource unavailable");
  const preview=await readBoundedNotionResource({accessToken:token,resourceId:pointer.resourceId,resourceType:verified.type});
  if(compact(preview.resourceId)!==compact(pointer.resourceId)||preview.objectType!==verified.type)throw Error("Notion resource mismatch");
  return {id:verified.id,type:verified.type};
 }
 let verified;
 try{verified=await verify();}catch(error){if(refreshed||!((provider==="notion"&&error instanceof NotionProviderError||provider==="figma"&&error instanceof FigmaProviderError)&&error.status===401))throw error;await refresh();verified=await verify();}
 if(c.kind==="anchor"){
  if((provider==="notion"?compact(verified.id)!==compact(g.resource_id):verified.id!==g.resource_id)||verified.type!==g.resource_type)throw Error("Anchor resource changed");
  if(!c.connected){
   const result=await supabase.rpc("reconnect_provider_v2_anchor",{p_link:link,p_provider:provider,p_generation:g.generation_id});
   if(result.error||result.data?.ok!==true)throw Error("Anchor reconnect rejected");
  }
 }else await saveSharedResourceV2(supabase,c,provider,verified.id,verified.type);
 return true;
}
