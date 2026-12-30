import type {SupabaseClient} from "@supabase/supabase-js";
import {activateVerifiedProviderV2,claimActiveProviderV2Refresh,completeActiveProviderV2Refresh,loadActiveProviderV2,providerV2Mode,providerCanStage,providerNativeEnabled,stageVerifiedProviderV2,type VerifiedProviderCandidate,releaseActiveProviderV2Refresh} from "./v2.ts";
import {readBoundedFigmaContext,refreshFigmaTokens,verifyFigmaFileAccess} from "../figma/api.ts";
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
  if(kind.data?.kind==="new")return;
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
 const pointer=parseCanonicalFigmaResourceUrl(url), loaded=await loadActiveProviderV2(supabase,linkId,"figma");
 const g=loaded.generation;
 if(!pointer||g.url!==url||g.resource_id!==pointer.fileKey)throw Error("Provider continuity mismatch");
 let token=loaded.accessToken;
 if(!g.access_token_expires_at||Date.parse(g.access_token_expires_at)<=Date.now()+5*60_000){
  const claimed=await claimActiveProviderV2Refresh(supabase,linkId,"figma",g.generation_id);
  try{
   const rotated=await refreshFigmaTokens(claimed.refreshToken);
   const committed=await completeActiveProviderV2Refresh(supabase,claimed.generation,{accessToken:rotated.accessToken,refreshToken:rotated.refreshToken??claimed.refreshToken,accessTokenExpiresAt:new Date(Date.now()+rotated.expiresIn*1000).toISOString()});
   if(!committed)throw Error("V2 refresh not persisted");
   token=rotated.accessToken;
  }finally{await releaseActiveProviderV2Refresh(supabase,claimed.generation);}
 }
 const preview=await readBoundedFigmaContext({accessToken:token,fileKey:pointer.fileKey,nodeId:pointer.nodeId});
 if(preview.fileKey!==g.resource_id||preview.resourceType!==g.resource_type||preview.selectedNodeId!==pointer.nodeId)throw Error("Provider resource changed");
 return{canonicalUrl:url,observedAt:new Date().toISOString(),...preview};
}
export async function readNotionV2(input:{supabase:SupabaseClient;projectId:string;linkId:string}){
 const {supabase,linkId}=input;
 const url=await scopedPointer(supabase,input.projectId,linkId,"notion");
 const pointer=parseCanonicalNotionResourceUrl(url), loaded=await loadActiveProviderV2(supabase,linkId,"notion");
 const g=loaded.generation;
 if(!pointer||g.url!==url||compact(g.resource_id)!==compact(pointer.resourceId)||(g.resource_type!=="page"&&g.resource_type!=="database"))throw Error("Provider continuity mismatch");
 const resourceType=g.resource_type;
 const read=(accessToken:string)=>readBoundedNotionResource({accessToken,resourceId:pointer.resourceId,resourceType});
 let preview;
 try{preview=await read(loaded.accessToken);}
 catch(error){
  if(!(error instanceof NotionProviderError)||error.status!==401)throw error;
  const claimed=await claimActiveProviderV2Refresh(supabase,linkId,"notion",g.generation_id);
  try{
   const rotated=await refreshNotionTokens(claimed.refreshToken);
   if(rotated.botId!==g.provider_subject||rotated.workspaceId!==g.workspace_id||(rotated.authorizerUserId!==null&&rotated.authorizerUserId!==g.authorizer_user_id))throw Error("Notion refresh identity changed");
   const committed=await completeActiveProviderV2Refresh(supabase,claimed.generation,{accessToken:rotated.accessToken,refreshToken:rotated.refreshToken,accessTokenExpiresAt:null});
   if(!committed)throw Error("V2 refresh not persisted");
   preview=await read(rotated.accessToken);
  }finally{await releaseActiveProviderV2Refresh(supabase,claimed.generation);}
 }
 if(compact(preview.resourceId)!==compact(g.resource_id)||preview.objectType!==resourceType)throw Error("Provider resource changed");
 return{canonicalUrl:url,workspaceLabel:null,observedAt:new Date().toISOString(),...preview};
}

export async function stageProviderConnectionV2(supabase:SupabaseClient,link:string,candidate:VerifiedProviderCandidate,label:string){
 if(providerNativeEnabled()){
  const kind=await supabase.rpc("get_provider_v2_link_kind",{p_project_link_id:link,p_provider:candidate.provider});
  if(kind.error)throw Error("Provider ownership unavailable");
  if(kind.data?.kind==="new"){
   const created=await supabase.rpc("create_provider_v2_native_binding",{p_link:link,p_provider:candidate.provider,p_pointer_url:candidate.pointerUrl,p_subject:candidate.providerSubject,p_account:candidate.workspaceId,p_authorizer:candidate.authorizerUserId,p_resource_id:candidate.resourceId,p_resource_type:candidate.resourceType,p_resource_label:label});
   if(created.error||created.data?.ok!==true)throw Error("New provider binding rejected");
  }else if(kind.data?.kind!=="existing")throw Error("Provider identity group or historical recovery required");
 }
 return stageVerifiedProviderV2(supabase,link,candidate);
}
export async function disconnectProviderV2(supabase:SupabaseClient,link:string,provider:"figma"|"notion"){
 if(!providerNativeEnabled())throw Error("V2 disconnect unavailable");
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
