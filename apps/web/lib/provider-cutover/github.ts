import {verifyExistingInstallationRepository} from "@/lib/github/api";
import {parseCanonicalGitHubRepositoryUrl} from "@/lib/github/repository";
import {Buffer} from 'node:buffer';
import {createHmac,timingSafeEqual} from "node:crypto";
import type {SupabaseClient} from "@supabase/supabase-js";
import {providerV2Mode,providerCanStage,providerNativeEnabled} from "@/lib/provider-cutover/v2";
import {getGitHubAppConfig,verifyGitHubBindingProof,type GitHubBindingIdentity} from "@/lib/github/app";

type Context={binding_id:string;link_id:string;project_id:string;owner:string;installation_id:string;owner_id:string;repository_id:string;full_name:string;url:string;fingerprint:string;app_id:string|null;proof:string|null};
async function context(supabase:SupabaseClient,linkId:string){
 const result=await supabase.rpc("get_github_binding_v2",{p_project_link_id:linkId});
 if(result.error||!result.data||typeof result.data!=="object")throw Error("GitHub continuity unavailable");
 const c=result.data as Context;
 if(c.link_id!==linkId||!c.binding_id||!c.installation_id||!c.repository_id||!c.owner_id||!c.full_name||!/^[a-f0-9]{64}$/.test(c.fingerprint))throw Error("GitHub continuity mismatch");
 return c;
}
function hmac(c:Context,appId:string){
 const secret=process.env.GITHUB_APP_STATE_SECRET_V2?.trim();
 if(!secret||Buffer.byteLength(secret)<32)throw Error("GitHub V2 state secret unavailable");
 return createHmac("sha256",secret).update(JSON.stringify(["buildmap-github-v2",appId,c.binding_id,c.link_id,c.project_id,c.owner,c.installation_id,c.owner_id,c.repository_id,c.full_name.toLowerCase(),c.url,c.fingerprint])).digest("base64url");
}
export async function existingGitHubInstallationV2(supabase:SupabaseClient,linkId:string){
 if(!providerCanStage())throw Error("GitHub staging unavailable");
 if(providerNativeEnabled()){
  const kind=await supabase.rpc("get_provider_v2_link_kind",{p_project_link_id:linkId,p_provider:"github"});
  if(kind.error)throw Error("GitHub owner link unavailable");
  if(kind.data?.kind==="new")return null;
  if(kind.data?.kind!=="existing")throw Error("Historical authorization unavailable");
 }
 const c=await context(supabase,linkId);
 if(c.proof)throw Error("GitHub V2 already verified");
 return c.installation_id;
}
export async function saveVerifiedGitHubV2(supabase:SupabaseClient,linkId:string,verified:{installationId:string;repositoryId:string;ownerId:string|null;fullName:string},pointerUrl?:string){
 if(!providerCanStage())throw Error("GitHub staging unavailable");
 if(providerNativeEnabled()){
  const kind=await supabase.rpc("get_provider_v2_link_kind",{p_project_link_id:linkId,p_provider:"github"});
  if(kind.error)throw Error("GitHub owner link unavailable");
  if(kind.data?.kind==="new"){
   if(!pointerUrl||!verified.ownerId)throw Error("GitHub identity unavailable");
   const created=await supabase.rpc("create_provider_v2_native_binding",{p_link:linkId,p_provider:"github",p_pointer_url:pointerUrl,p_subject:verified.installationId,p_account:verified.ownerId,p_authorizer:null,p_resource_id:verified.repositoryId,p_resource_type:"repository",p_resource_label:verified.fullName});
   if(created.error||created.data?.ok!==true)throw Error("GitHub native binding rejected");
  }else if(kind.data?.kind!=="existing")throw Error("Historical authorization unavailable");
 }
 const c=await context(supabase,linkId);
 if(c.installation_id!==verified.installationId||c.repository_id!==verified.repositoryId||c.owner_id!==verified.ownerId||c.full_name.toLowerCase()!==verified.fullName.toLowerCase())throw Error("GitHub historical identity mismatch");
 const appId=getGitHubAppConfig().appId, proof=hmac(c,appId);
 const result=await supabase.rpc("save_github_binding_v2",{p_project_link_id:linkId,p_expected_fingerprint:c.fingerprint,p_app_id:appId,p_proof:proof});
 if(result.error||result.data?.ok!==true)throw Error("GitHub continuity save failed");
}
export async function verifyGitHubBindingForMode(supabase:SupabaseClient,input:GitHubBindingIdentity,legacyProof:string){
 if(providerV2Mode()==="legacy")return verifyGitHubBindingProof(input,legacyProof);
 if(providerV2Mode()!=="active")return false;
 try{
  const c=await context(supabase,input.projectLinkId),appId=getGitHubAppConfig().appId;
  if(c.installation_id!==input.installationId||c.repository_id!==input.repositoryId||c.full_name.toLowerCase()!==input.fullName.toLowerCase()||c.app_id!==appId||!c.proof||!/^[A-Za-z0-9_-]{43}$/.test(c.proof))return false;
  return timingSafeEqual(Buffer.from(c.proof),Buffer.from(hmac(c,appId)));
 }catch{return false;}
}

export async function disconnectGitHubV2(supabase:SupabaseClient,linkId:string){
 if(!providerNativeEnabled())throw Error("GitHub disconnect unavailable");
 const result=await supabase.rpc("disconnect_github_binding_v2",{p_project_link_id:linkId});
 if(result.error||result.data?.ok!==true)throw Error("GitHub disconnect rejected");
}

export async function tryReuseGitHubRepositoryV2(supabase:SupabaseClient,linkId:string,pointerUrl:string){
 if(!providerNativeEnabled())return false;
 const repository=parseCanonicalGitHubRepositoryUrl(pointerUrl);
 if(!repository)throw Error("GitHub pointer unavailable");
 const result=await supabase.rpc("get_github_v2_reuse_candidate",{p_target_link:linkId});
 if(result.error||!result.data)throw Error("GitHub reuse lookup unavailable");
 if(result.data.kind==="none")return false;
 if(result.data.kind!=="reuse"||result.data.target_url!==pointerUrl||typeof result.data.source_link_id!=="string")throw Error("GitHub reuse identity ambiguous");
 const source=await context(supabase,result.data.source_link_id);
 const appId=getGitHubAppConfig().appId;
 if(source.app_id!==appId||source.fingerprint!==result.data.fingerprint||source.url.toLowerCase()!==pointerUrl.toLowerCase()||!source.proof||!/^[A-Za-z0-9_-]{43}$/.test(source.proof)||!timingSafeEqual(Buffer.from(source.proof),Buffer.from(hmac(source,appId))))throw Error("GitHub saved proof invalid");
 const verified=await verifyExistingInstallationRepository({installationId:source.installation_id,repositoryId:source.repository_id,ownerId:source.owner_id,owner:repository.owner,repository:repository.repository,fullName:repository.fullName});
 const created=await supabase.rpc("create_github_v2_reused_binding",{p_target_link:linkId,p_source_link:source.link_id,p_expected_fingerprint:source.fingerprint,p_expected_app_id:appId});
 if(created.error||created.data?.ok!==true)throw Error("GitHub reuse binding rejected");
 await saveVerifiedGitHubV2(supabase,linkId,verified,pointerUrl);
 return true;
}
