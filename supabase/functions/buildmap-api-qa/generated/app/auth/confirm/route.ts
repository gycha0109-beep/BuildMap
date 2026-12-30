import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "../../../../runtime/next-server.ts";
import { ensureBuilderContext, ensureUserProfile } from "../../../lib/buildmap/account.ts";
import { createClient } from "../../../../runtime/context.ts";

function safeNextPath(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("/p/") || value.startsWith("//")) {
    return null;
  }
  return value;
}

function loginUrl(request: NextRequest, error: string, next: string | null) {
  const url = new URL("/login", request.url);
  url.searchParams.set("error", error);
  if (next) url.searchParams.set("next", next);
  return url;
}

export async function GET(request: NextRequest) {
  const code=request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type") as EmailOtpType | null;
  let queryNext = safeNextPath(request.nextUrl.searchParams.get("next"));
  const social=request.nextUrl.searchParams.get("social")==="1";
  const consent=request.cookies.get("buildmap_social_consent")?.value??"";
  const [provider,issued,returnPath=""]=consent.split(":");
  if(social){queryNext=null;try{const value=decodeURIComponent(returnPath);if(/^\/p\/[a-z0-9가-힣_%.-]+(?:\/feedback)?$/i.test(value)&&value.length<=400)queryNext=value}catch{/* discard malformed destination */}}
  const validIntent=!!code&&["google","github"].includes(provider)&&Number.isFinite(Number(issued))&&Date.now()-Number(issued)>=0&&Date.now()-Number(issued)<=600000;
  if(social&&!validIntent)return NextResponse.redirect(loginUrl(request,"social-cancelled",queryNext));

  if ((code&&tokenHash)||(!code&&(!tokenHash||!type))) {
    return NextResponse.redirect(loginUrl(request, "confirmation-failed", queryNext));
  }

  const supabase = await createClient();
  const verified = code?await supabase.auth.exchangeCodeForSession(code):await supabase.auth.verifyOtp({token_hash:tokenHash!,type:type!});

  if (verified.error) {
    return NextResponse.redirect(loginUrl(request, "confirmation-failed", queryNext));
  }

  const currentUser = await supabase.auth.getUser();
  if (!currentUser.data.user) {
    return NextResponse.redirect(loginUrl(request, "confirmation-failed", queryNext));
  }

  if(social){
    const user=currentUser.data.user;
    if(!user.email||!user.email_confirmed_at||!user.identities?.some((identity:{provider:string})=>identity.provider===provider)){await supabase.auth.signOut();return NextResponse.redirect(loginUrl(request,"social-email-required",queryNext));}
    // This is a notice acknowledgement, not a role or authorization claim.
    if(!user.user_metadata?.buildmap_use_notice_version){const accepted=await supabase.auth.updateUser({data:{buildmap_use_notice_version:"2026-12-30"}});if(accepted.error){await supabase.auth.signOut();return NextResponse.redirect(loginUrl(request,"profile-bootstrap",queryNext));}}
  }
  if(type==="recovery"||code&&request.nextUrl.searchParams.get("recovery")==="1") return NextResponse.redirect(new URL("/login?message=password-recovery",request.url));

  const metadataNext =
    currentUser.data.user.user_metadata?.buildmap_signup_intent === "scout"
      ? safeNextPath(currentUser.data.user.user_metadata?.buildmap_return_path)
      : null;
  const next = queryNext ?? metadataNext;

  try {
    if (next) {
      await ensureUserProfile(supabase, currentUser.data.user);
    } else {
      await ensureBuilderContext(supabase, currentUser.data.user);
    }
  } catch {
    await supabase.auth.signOut();
    return NextResponse.redirect(loginUrl(request, "profile-bootstrap", next));
  }

  const response=NextResponse.redirect(new URL(next ?? "/dashboard", request.url));
  if(social)response.cookies.delete("buildmap_social_consent");
  return response;
}
