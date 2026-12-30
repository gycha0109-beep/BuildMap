import {Buffer} from 'node:buffer';
import {createHmac,timingSafeEqual} from "node:crypto";
import type {SupabaseClient} from "@supabase/supabase-js";
import {providerV2Mode} from "@/lib/provider-cutover/v2";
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
 if(providerV2Mode()!=="staged")throw Error("GitHub staging unavailable");
 const c=await context(supabase,linkId);
 if(c.proof)throw Error("GitHub V2 already verified");
 return c.installation_id;
}
export async function saveVerifiedGitHubV2(supabase:SupabaseClient,linkId:string,verified:{installationId:string;repositoryId:string;ownerId:string|null;fullName:string}){
 if(providerV2Mode()!=="staged")throw Error("GitHub staging unavailable");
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
