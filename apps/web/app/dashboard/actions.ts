"use server";

import {writeRequestId} from "@/lib/buildmap/write-receipt";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createRoughNoteAction } from "@/app/projects/[projectId]/actions";
import { captureAndAssessAction } from "@/app/projects/[projectId]/capture-actions";
import { ensureBuilderContext } from "@/lib/buildmap/account";
import { createClient } from "@/lib/supabase/server";

async function authenticatedContext() {
  const supabase = await createClient();
  const currentUser = await supabase.auth.getUser();

  if (!currentUser.data.user) {
    redirect("/login");
  }

  const context = await ensureBuilderContext(supabase, currentUser.data.user);
  return { supabase, context };
}

export async function bootstrapAccountAction() {
  await authenticatedContext();
  revalidatePath("/dashboard");
  redirect("/dashboard");
}

export async function captureFromDashboardAction(formData: FormData) {
  const projectId = String(formData.get("projectId") ?? "").trim();

  if (!projectId) {
    redirect("/dashboard?error=invalid-capture-project");
  }

  if(process.env.BUILDMAP_APP_ORIGIN&&process.env.BUILDMAP_EDGE_APP_AI_ENABLED!=="1"){await createRoughNoteAction(projectId,formData);return;}
  await captureAndAssessAction(projectId, formData);
}

export async function createProjectAction(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const requestId=writeRequestId(formData);

  if (!requestId || !title || title.length > 120 || description.length > 280) {
    redirect("/projects?error=invalid-project");
  }

  const {supabase} = await authenticatedContext();
  const inserted=await supabase.rpc("create_project_once",{p_request_id:requestId,p_title:title,p_description:description||null});
  if(inserted.error||inserted.data?.ok!==true||typeof inserted.data.id!=="string"){
    redirect("/projects?error=project-create");
  }
  const projectId=inserted.data.id as string;

  revalidatePath("/dashboard");
  revalidatePath("/projects");
  redirect(`/projects/${projectId}/workspace`);
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
