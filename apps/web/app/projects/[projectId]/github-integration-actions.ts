"use server";
import {providerV2Mode,providerNativeEnabled} from "@/lib/provider-cutover/v2";
import {existingGitHubInstallationV2,disconnectGitHubV2,tryReuseGitHubRepositoryV2} from "@/lib/provider-cutover/github";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ensureBuilderContext } from "@/lib/buildmap/account";
import {
  createGitHubInstallState,
  createGitHubInstallUrl,
  createGitHubOAuthSession,
  githubOAuthCookieName,
  isGitHubAppConfigured,
  verifyGitHubBindingProof,
} from "@/lib/github/app";
import { createInstallationAccessToken } from "@/lib/github/api";
import { parseCanonicalGitHubRepositoryUrl } from "@/lib/github/repository";
import { createClient } from "@/lib/supabase/server";

function integrationsPath(projectId: string, params?: { error?: string; updated?: string }) {
  const search = new URLSearchParams();
  if (params?.error) search.set("error", params.error);
  if (params?.updated) search.set("updated", params.updated);
  const query = search.toString();
  return `/projects/${projectId}/integrations${query ? `?${query}` : ""}`;
}

async function ownedGitHubLink(projectId: string, linkId: string) {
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
    .eq("link_type", "github")
    .is("archived_at", null)
    .maybeSingle();
  if (link.error || !link.data || !parseCanonicalGitHubRepositoryUrl(link.data.url)) {
    redirect(integrationsPath(projectId, { error: "github-read-link-invalid" }));
  }

  return {
    supabase,
    context,
    user: currentUser.data.user,
    link: link.data,
  };
}

export async function beginGitHubReadConnectionAction(projectId: string, formData: FormData) {
  const linkId = String(formData.get("linkId") ?? "").trim();
  if (!linkId) {
    redirect(integrationsPath(projectId, { error: "github-read-link-invalid" }));
  }
  if (!isGitHubAppConfigured()) {
    redirect(integrationsPath(projectId, { error: "github-app-not-configured" }));
  }

  const { supabase, user, link } = await ownedGitHubLink(projectId, linkId);
  const repository = parseCanonicalGitHubRepositoryUrl(link.url);
  if (!repository) {
    redirect(integrationsPath(projectId, { error: "github-read-link-invalid" }));
  }

  if(providerV2Mode()!=="legacy"){
    let reused=false;
    try{reused=await tryReuseGitHubRepositoryV2(supabase,linkId,link.url);}catch{redirect(integrationsPath(projectId,{error:"github-binding-save"}));}
    if(reused){revalidatePath(`/projects/${projectId}/integrations`);redirect(integrationsPath(projectId,{updated:"github-read-connected"}));}
    let installationId:string|null;
    try{installationId=await existingGitHubInstallationV2(supabase,linkId);}catch{redirect(integrationsPath(projectId,{error:"github-binding-save"}));}
    if(!installationId){const state=createGitHubInstallState({projectId,linkId,userId:user.id});redirect(createGitHubInstallUrl(state));}
    const oauth=createGitHubOAuthSession({projectId,linkId,userId:user.id,installationId});
    const cookieStore=await cookies();
    cookieStore.set(githubOAuthCookieName(),oauth.sealedCookie,{httpOnly:true,secure:true,sameSite:"lax",path:"/api/integrations/github",maxAge:oauth.maxAge});
    redirect(oauth.authorizeUrl);
  }
  const previous = await supabase
    .from("integration_bindings")
    .select(
      "external_connection_id, external_resource_id, external_resource_label, binding_proof, archived_at",
    )
    .eq("project_link_id", linkId)
    .eq("provider", "github")
    .eq("status", "disconnected")
    .not("archived_at", "is", null)
    .order("archived_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let reusableInstallationId: string | null = null;
  if (previous.data) {
    const proofValid =
      previous.data.external_resource_label.toLowerCase() === repository.fullName.toLowerCase() &&
      verifyGitHubBindingProof(
        {
          projectLinkId: linkId,
          installationId: previous.data.external_connection_id,
          repositoryId: previous.data.external_resource_id,
          fullName: repository.fullName,
        },
        previous.data.binding_proof,
      );

    if (proofValid) {
      try {
        await createInstallationAccessToken({
          installationId: previous.data.external_connection_id,
          repositoryId: previous.data.external_resource_id,
        });
        reusableInstallationId = previous.data.external_connection_id;
      } catch {
        reusableInstallationId = null;
      }
    }
  }

  if (reusableInstallationId) {
    const oauth = createGitHubOAuthSession({
      projectId,
      linkId,
      userId: user.id,
      installationId: reusableInstallationId,
    });
    const cookieStore = await cookies();
    cookieStore.set(githubOAuthCookieName(), oauth.sealedCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/integrations/github",
      maxAge: oauth.maxAge,
    });
    redirect(oauth.authorizeUrl);
  }

  const state = createGitHubInstallState({
    projectId,
    linkId,
    userId: user.id,
  });
  redirect(createGitHubInstallUrl(state));
}

export async function disconnectGitHubReadConnectionAction(
  projectId: string,
  formData: FormData,
) {
  const linkId = String(formData.get("linkId") ?? "").trim();
  if (!linkId) {
    redirect(integrationsPath(projectId, { error: "github-read-link-invalid" }));
  }

  if(providerV2Mode()!=="legacy"){
    if(!providerNativeEnabled())redirect(integrationsPath(projectId,{error:"github-read-disconnect"}));
    const {supabase}=await ownedGitHubLink(projectId,linkId);
    try{await disconnectGitHubV2(supabase,linkId);}catch{redirect(integrationsPath(projectId,{error:"github-read-disconnect"}));}
    revalidatePath(`/projects/${projectId}/integrations`);
    redirect(integrationsPath(projectId,{updated:"github-read-disconnected"}));
  }
  const { supabase } = await ownedGitHubLink(projectId, linkId);
  const archived = await supabase
    .from("integration_bindings")
    .update({
      status: "disconnected",
      archived_at: new Date().toISOString(),
    })
    .eq("project_link_id", linkId)
    .eq("provider", "github")
    .is("archived_at", null)
    .select("id");

  if (archived.error) {
    redirect(integrationsPath(projectId, { error: "github-read-disconnect" }));
  }

  revalidatePath(`/projects/${projectId}/integrations`);
  redirect(integrationsPath(projectId, { updated: "github-read-disconnected" }));
}
