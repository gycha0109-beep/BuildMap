"use server";
import {redirect} from "next/navigation";
import {cookies} from "next/headers";
import {createClient} from "@/lib/supabase/server";
import {ensureBuilderContext,ensureUserProfile} from "@/lib/buildmap/account";
const login=(message:string)=>"/login?message="+encodeURIComponent(message);
export async function requestPasswordRecoveryAction(formData:FormData){
 const email=String(formData.get("email")??"").trim();
 if(!email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))redirect("/login?error=recovery-email-invalid");
 const origin=process.env.BUILDMAP_APP_ORIGIN?.trim();
 if(origin!=="https://buildmap-connected-preview.gycha0109.workers.dev")redirect("/login?error=recovery-unavailable");
 const sb=await createClient();
 const result=await sb.auth.resetPasswordForEmail(email,{redirectTo:origin+"/auth/confirm"});
 // Do not disclose account existence; SMTP rate/unavailability separately communicated.
 if((result.error?.code==="over_email_send_rate_limit"||result.error?.status===429))redirect("/login?error=email-rate-limit");
 redirect(login("recovery-requested"));
}
export async function completePasswordRecoveryAction(formData:FormData){
 const password=String(formData.get("password")??""),confirm=String(formData.get("confirmPassword")??"");
 if(password.length<8||password.length>128||password!==confirm)redirect("/login?error=recovery-password-invalid&message=password-recovery");
 const sb=await createClient(),auth=await sb.auth.getUser();
 if(auth.error||!auth.data.user)redirect("/login?error=confirmation-failed");
 const result=await sb.auth.updateUser({password});if(result.error)redirect("/login?error=recovery-update-failed&message=password-recovery");
 await sb.auth.signOut();redirect(login("password-updated"));
}
export async function submitAccountServiceRequestAction(formData:FormData){
 const category=String(formData.get("category")??""),body=String(formData.get("body")??"").trim();
 if(!["help","privacy","account-deletion"].includes(category)||!body||body.length>2000||category==="account-deletion"&&formData.get("confirm")!=="request")redirect("/dashboard?error=account-request-invalid");
 const sb=await createClient(),auth=await sb.auth.getUser();if(!auth.data.user)redirect("/login");
 const result=await sb.rpc("submit_my_account_service_request",{p_category:category,p_body:body});
 if(result.error||result.data!==true)redirect("/dashboard?error=account-request-limit");
 redirect("/dashboard?updated=account-request-received");
}
export async function verifyAuthEmailOtpAction(formData:FormData){
 const email=String(formData.get("email")??"").trim(),token=String(formData.get("token")??"").trim(),purpose=String(formData.get("purpose")??"");
 const message=purpose==="recovery"?"recovery-requested":"check-email";
 if(!email||email.length>254||!/^\d{8}$/.test(token)||!["signup","recovery"].includes(purpose))redirect("/login?error=otp-invalid&message="+message);
 const sb=await createClient(),result=await sb.auth.verifyOtp({email,token,type:purpose==="recovery"?"recovery":"signup"});
 if(result.error||!result.data.user||!result.data.session)redirect("/login?error=otp-invalid&message="+message);
 if(purpose==="recovery")redirect(login("password-recovery"));
 const metadata=result.data.user.user_metadata;const next=metadata?.buildmap_signup_intent==="scout"&&typeof metadata.buildmap_return_path==="string"&&metadata.buildmap_return_path.startsWith("/p/")&&!metadata.buildmap_return_path.startsWith("//")?metadata.buildmap_return_path:null;
 try{if(next)await ensureUserProfile(sb,result.data.user);else await ensureBuilderContext(sb,result.data.user)}catch{await sb.auth.signOut();redirect("/login?error=profile-bootstrap")}
 redirect(next??"/dashboard");
}
export async function resendSignupOtpAction(formData:FormData){
 const email=String(formData.get("email")??"").trim();
 if(!email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))redirect("/login?error=missing-fields&message=check-email");
 const sb=await createClient(),result=await sb.auth.resend({type:"signup",email});
 if((result.error?.code==="over_email_send_rate_limit"||result.error?.status===429))redirect("/login?error=email-rate-limit&message=check-email");
 redirect(login("check-email"));
}

// Only identity scopes; source-provider repository read connections are separate.
export async function signInWithProviderAction(formData:FormData){
 const provider=String(formData.get("provider")??"");
 const origin=process.env.BUILDMAP_APP_ORIGIN?.trim();
 const nextRaw=String(formData.get("next")??"");
 const next=/^\/p\/[a-z0-9가-힣_%.-]+(?:\/feedback)?$/i.test(nextRaw)&&nextRaw.length<=400?nextRaw:null;
 const error=(code:string)=>"/login?"+new URLSearchParams({error:code,...(next?{next}:{})}).toString();
 if(provider!=="google"&&provider!=="github")redirect(error("social-unavailable"));
 if(formData.get("acceptUseNotice")!=="on")redirect(error("notice-required"));
 if(origin!=="https://buildmap-connected-preview.gycha0109.workers.dev")redirect(error("social-unavailable"));
 const callback=new URL("/auth/confirm",origin);callback.searchParams.set("social","1");if(next)callback.searchParams.set("next",next);
 const sb=await createClient();
 const result=await sb.auth.signInWithOAuth({provider,options:{redirectTo:callback.href,scopes:provider==="github"?"read:user user:email":"openid email profile",skipBrowserRedirect:true}});
 if(result.error||!result.data.url)redirect(error("social-unavailable"));
 const target=new URL(result.data.url);
 if(target.origin!=="https://fuzwuotlbodlpkwcqygj.supabase.co"||target.pathname!=="/auth/v1/authorize"||target.searchParams.get("provider")!==provider||target.searchParams.get("code_challenge_method")?.toLowerCase()!=="s256"||!target.searchParams.get("code_challenge"))redirect(error("social-unavailable"));
 const jar=await cookies();jar.set("buildmap_social_consent",provider+":"+Date.now(),{path:"/",maxAge:600,httpOnly:true,secure:true,sameSite:"lax"});
 redirect(target.href);
}
