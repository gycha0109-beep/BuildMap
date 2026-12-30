"use server";
import { providerV2Mode,providerCanStage,providerNativeEnabled } from "@/lib/provider-cutover/v2";
import { activateExistingProviderV2, preflightProviderV2,disconnectProviderV2,tryConnectSharedProviderV2 } from "@/lib/provider-cutover/integrations";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ensureBuilderContext } from "@/lib/buildmap/account";
import { revokeNotionAccessToken } from "@/lib/notion/api";
import {
  disconnectStoredNotionAuthorization,
  loadNotionCredential,
} from "@/lib/notion/credential";
import {
  createNotionAuthorization,
  isNotionOAuthConfigured,
  openNotionCredential,
} from "@/lib/notion/oauth";
import { parseCanonicalNotionResourceUrl } from "@/lib/notion/resource";
import { createClient } from "@/lib/supabase/server";

function integrationsPath(projectId: string, params?: { error?: string; updated?: string }) {
  const search = new URLSearchParams();
  if (params?.error) search.set("error", params.error);
  if (params?.updated) search.set("updated", params.updated);
  const query = search.toString();
  return `/projects/${projectId}/integrations${query ? `?${query}` : ""}`;
}

async function ownedNotionLink(projectId: string, linkId: string) {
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
    .eq("link_type", "notion")
    .is("archived_at", null)
    .maybeSingle();
  if (link.error || !link.data || !parseCanonicalNotionResourceUrl(link.data.url)) {
    redirect(integrationsPath(projectId, { error: "notion-read-link-invalid" }));
  }

  return {
    supabase,
    context,
    user: currentUser.data.user,
    link: link.data,
  };
}

export async function beginNotionReadConnectionAction(
  projectId: string,
  formData: FormData,
) {
  const linkId = String(formData.get("linkId") ?? "").trim();
  if (!linkId) {
    redirect(integrationsPath(projectId, { error: "notion-read-link-invalid" }));
  }
  if (!isNotionOAuthConfigured()) {
    redirect(integrationsPath(projectId, { error: "notion-oauth-not-configured" }));
  }

  const { supabase, user } = await ownedNotionLink(projectId, linkId);
  const mode=providerV2Mode();
  if(mode!=="legacy"){
    if(!providerCanStage()) redirect(integrationsPath(projectId,{error:"notion-oauth-config-invalid"}));
    const generationId=String(formData.get("generationId")??"").trim();
    if(generationId){
      try{await activateExistingProviderV2(supabase,linkId,"notion",generationId);}catch{redirect(integrationsPath(projectId,{error:"notion-binding-save"}));}
      revalidatePath(`/projects/${projectId}/integrations`);
      redirect(integrationsPath(projectId,{updated:"notion-v2-activated"}));
    }
    let shared=false;
    try{shared=await tryConnectSharedProviderV2(supabase,projectId,linkId,"notion");}catch{redirect(integrationsPath(projectId,{error:"notion-binding-save"}));}
    if(shared){revalidatePath(`/projects/${projectId}/integrations`);redirect(integrationsPath(projectId,{updated:"notion-read-connected"}));}
    try{await preflightProviderV2(supabase,linkId,"notion");}catch{redirect(integrationsPath(projectId,{error:"notion-binding-save"}));}
  }
  redirect(
    createNotionAuthorization({
      projectId,
      linkId,
      userId: user.id,
    }),
  );
}

export async function disconnectNotionReadConnectionAction(
  projectId: string,
  formData: FormData,
) {
  const linkId = String(formData.get("linkId") ?? "").trim();
  if (!linkId) {
    redirect(integrationsPath(projectId, { error: "notion-read-link-invalid" }));
  }

  if(providerV2Mode()!=="legacy"){
    if(!providerNativeEnabled())redirect(integrationsPath(projectId,{error:"notion-read-disconnect"}));
    const {supabase}=await ownedNotionLink(projectId,linkId);
    try{await disconnectProviderV2(supabase,linkId,"notion");}catch{redirect(integrationsPath(projectId,{error:"notion-read-disconnect"}));}
    revalidatePath(`/projects/${projectId}/integrations`);
    redirect(integrationsPath(projectId,{updated:"notion-read-disconnected"}));
  }
  const { supabase } = await ownedNotionLink(projectId, linkId);
  let accessTokenForRevocation: string | null = null;

  if (isNotionOAuthConfigured()) {
    const loaded = await loadNotionCredential(supabase, linkId);
    if (loaded.credential) {
      try {
        accessTokenForRevocation = openNotionCredential(
          loaded.credential.botId,
          "access",
          loaded.credential.accessTokenCiphertext,
          loaded.credential.encryptionKeyVersion,
        );
      } catch {
        accessTokenForRevocation = null;
      }
    }
  }

  const localDisconnect = await disconnectStoredNotionAuthorization(supabase, linkId);
  if (!localDisconnect.disconnected) {
    redirect(integrationsPath(projectId, { error: "notion-read-disconnect" }));
  }

  let providerRevocationConfirmed = !localDisconnect.providerRevokeRequired;
  if (localDisconnect.providerRevokeRequired && accessTokenForRevocation) {
    try {
      await revokeNotionAccessToken(accessTokenForRevocation);
      providerRevocationConfirmed = true;
    } catch {
      providerRevocationConfirmed = false;
    }
  }

  revalidatePath(`/projects/${projectId}/integrations`);
  redirect(
    integrationsPath(projectId, {
      updated: providerRevocationConfirmed
        ? "notion-read-disconnected"
        : "notion-read-disconnected-local",
    }),
  );
}
