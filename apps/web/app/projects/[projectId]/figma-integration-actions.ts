"use server";
import { providerV2Mode,providerCanStage,providerNativeEnabled,figmaPublicOAuthEnabled } from "@/lib/provider-cutover/v2";
import { activateExistingProviderV2, preflightProviderV2,disconnectProviderV2,tryConnectSharedProviderV2 } from "@/lib/provider-cutover/integrations";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ensureBuilderContext } from "@/lib/buildmap/account";
import { disconnectStoredFigmaAuthorization } from "@/lib/figma/credential";
import {
  createFigmaAuthorization,
  FIGMA_OAUTH_SESSION_COOKIE,
  getFigmaOAuthConfig,
  isFigmaOAuthConfigured,
} from "@/lib/figma/oauth";
import { FigmaProviderError } from "@/lib/figma/api";
import { parseCanonicalFigmaResourceUrl } from "@/lib/figma/resource";
import { createClient } from "@/lib/supabase/server";

function integrationsPath(projectId: string, params?: { error?: string; updated?: string; retryAfter?: string }) {
  const search = new URLSearchParams();
  if (params?.error) search.set("error", params.error);
  if (params?.updated) search.set("updated", params.updated);
  if (params?.retryAfter) search.set("retryAfter", params.retryAfter);
  const query = search.toString();
  return `/projects/${projectId}/integrations${query ? `?${query}` : ""}`;
}

async function ownedFigmaLink(projectId: string, linkId: string) {
  const supabase = await createClient();
  const currentUser = await supabase.auth.getUser();
  if (!currentUser.data.user) redirect("/login");

  const context = await ensureBuilderContext(supabase, currentUser.data.user);
  const project = await supabase
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("owner_builder_profile_id", context.builderProfileId)
    .is("archived_at", null)
    .maybeSingle();
  if (project.error || !project.data) {
    redirect("/dashboard?error=project-access");
  }

  const link = await supabase
    .from("project_links")
    .select("id, url")
    .eq("id", linkId)
    .eq("project_id", projectId)
    .eq("link_type", "figma")
    .is("archived_at", null)
    .maybeSingle();
  if (link.error || !link.data || !parseCanonicalFigmaResourceUrl(link.data.url)) {
    redirect(integrationsPath(projectId, { error: "figma-read-link-invalid" }));
  }

  return { supabase, user: currentUser.data.user };
}

export async function beginFigmaReadConnectionAction(projectId: string, formData: FormData) {
  const linkId = String(formData.get("linkId") ?? "").trim();
  if (!linkId) {
    redirect(integrationsPath(projectId, { error: "figma-read-link-invalid" }));
  }
  if (!isFigmaOAuthConfigured()) {
    redirect(integrationsPath(projectId, { error: "figma-oauth-not-configured" }));
  }

  const { supabase, user } = await ownedFigmaLink(projectId, linkId);
  const mode=providerV2Mode();
  if(mode!=="legacy"){
    if(!providerCanStage()) redirect(integrationsPath(projectId,{error:"figma-oauth-config-invalid"}));
    const generationId=String(formData.get("generationId")??"").trim();
    if(generationId){
      try{await activateExistingProviderV2(supabase,linkId,"figma",generationId);}catch{redirect(integrationsPath(projectId,{error:"figma-binding-save"}));}
      revalidatePath(`/projects/${projectId}/integrations`);
      redirect(integrationsPath(projectId,{updated:"figma-v2-activated"}));
    }
    let shared=false;
    try{shared=await tryConnectSharedProviderV2(supabase,projectId,linkId,"figma");}catch(e){if(e instanceof FigmaProviderError){const status=e.status;console.warn("Figma shared read validation",{status,retryAfterSeconds:e.retryAfterSeconds});redirect(integrationsPath(projectId,{error:status===429?"figma-rate-limited":status===401||status===403?"figma-authorization-invalid":status===404?"figma-resource-not-authorized":"figma-provider-unavailable",retryAfter:status===429&&Number.isFinite(e.retryAfterSeconds)&&Number(e.retryAfterSeconds)>0?String(Math.ceil(Number(e.retryAfterSeconds))):undefined}));}const reasons:Record<string,string>={"Shared identity or history unavailable":"identity","Shared pointer changed":"pointer","Figma resource mismatch":"resource","provider v2 operation rejected":"database","server only":"runtime","missing or invalid v2 provider server key":"key-format","v2 provider proof invalid":"proof"};const reason=e instanceof Error?reasons[e.message]??"other":"other";console.warn("Figma shared verification",{reason});redirect(integrationsPath(projectId,{error:"figma-shared-"+reason}));}
    if(shared){revalidatePath(`/projects/${projectId}/integrations`);redirect(integrationsPath(projectId,{updated:"figma-read-connected"}));}
    if(!figmaPublicOAuthEnabled())redirect(integrationsPath(projectId,{error:"figma-public-connection-pending"}));
    try{await preflightProviderV2(supabase,linkId,"figma");}catch{redirect(integrationsPath(projectId,{error:"figma-binding-save"}));}
  }
  const authorization = createFigmaAuthorization({ projectId, linkId, userId: user.id });
  const cookieStore = await cookies();
  cookieStore.set(FIGMA_OAUTH_SESSION_COOKIE, authorization.sessionCookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: getFigmaOAuthConfig().redirectUri.startsWith("https://"),
    path: "/api/integrations/figma",
    maxAge: authorization.maxAge,
  });
  redirect(authorization.url);
}

export async function disconnectFigmaReadConnectionAction(projectId: string, formData: FormData) {
  const linkId = String(formData.get("linkId") ?? "").trim();
  if (!linkId) {
    redirect(integrationsPath(projectId, { error: "figma-read-link-invalid" }));
  }

  if(providerV2Mode()!=="legacy"){
    if(!providerNativeEnabled())redirect(integrationsPath(projectId,{error:"figma-read-disconnect"}));
    const {supabase}=await ownedFigmaLink(projectId,linkId);
    try{await disconnectProviderV2(supabase,linkId,"figma");}catch{redirect(integrationsPath(projectId,{error:"figma-read-disconnect"}));}
    revalidatePath(`/projects/${projectId}/integrations`);
    redirect(integrationsPath(projectId,{updated:"figma-read-disconnected"}));
  }
  const { supabase } = await ownedFigmaLink(projectId, linkId);
  const localDisconnect = await disconnectStoredFigmaAuthorization(supabase, linkId);
  if (!localDisconnect.disconnected) {
    redirect(integrationsPath(projectId, { error: "figma-read-disconnect" }));
  }

  revalidatePath(`/projects/${projectId}/integrations`);
  redirect(integrationsPath(projectId, { updated: "figma-read-disconnected" }));
}
