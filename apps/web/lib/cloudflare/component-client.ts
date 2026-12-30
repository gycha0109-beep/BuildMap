import { AuthClient } from "@supabase/auth-js";
import { PostgrestClient } from "@supabase/postgrest-js";
import { parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
import { createStorageFromOptions, applyServerStorage } from "@supabase/ssr/dist/module/cookies.js";
import type { createServerClient } from "@supabase/ssr";
import type { Env } from "./connected-preview";

/** Experimental benchmark: reuse the pinned Supabase SSR cookie adapter and
 * official Auth/PostgREST SDKs, omitting unused realtime/storage/functions SDKs.
 * No session token is decoded by application code. Never use getSession's
 * user object for authorization; ownership continues to require live getUser. */
export function componentClient(request:Request,env:Env,headers:Headers):ReturnType<typeof createServerClient>{
  const base=new URL(env.NEXT_PUBLIC_SUPABASE_URL), key=env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if(base.protocol!=="https:"||!base.hostname.endsWith(".supabase.co")||!key.startsWith("sb_publishable_"))throw new Error("Unexpected Supabase client configuration");
  const jar=new Map(parseCookieHeader(request.headers.get("cookie")??"").map(c=>[c.name,c.value]));
  const cookieOptions={path:"/",sameSite:"lax" as const,secure:true,httpOnly:true};
  const cookieMethods={getAll:()=>Array.from(jar,([name,value])=>({name,value})),setAll:(items:Parameters<NonNullable<import("@supabase/ssr").CookieMethodsServer["setAll"]>>[0],cacheHeaders?:Record<string,string>)=>{for(const c of items){jar.set(c.name,c.value);headers.append("Set-Cookie",serializeCookieHeader(c.name,c.value,{...c.options,...cookieOptions}));}for(const [name,value] of Object.entries(cacheHeaders??{}))headers.set(name,value);}};
  // Identical cookie chunking, storage and refresh callback used by pinned SSR.
  const storageState=createStorageFromOptions({cookieEncoding:"base64url",cookieOptions,cookies:cookieMethods},true);
  const auth=new AuthClient({url:new URL("/auth/v1",base).href,headers:{Authorization:`Bearer ${key}`,apikey:key,"X-Client-Info":"supabase-ssr/0.12.4 createServerClient"},storageKey:`sb-${base.hostname.split(".")[0]}-auth-token`,flowType:"pkce",autoRefreshToken:false,detectSessionInUrl:false,persistSession:true,skipAutoInitialize:true,storage:storageState.storage,hasCustomAuthorizationHeader:false});
  auth.onAuthStateChange(async event=>{if((Object.keys(storageState.setItems).length||Object.keys(storageState.removedItems).length)&&["SIGNED_IN","TOKEN_REFRESHED","USER_UPDATED","PASSWORD_RECOVERY","SIGNED_OUT","MFA_CHALLENGE_VERIFIED"].includes(event))await applyServerStorage(storageState,{cookieOptions,cookieEncoding:"base64url"});});
  const rest=new PostgrestClient(new URL("/rest/v1",base).href,{schema:"public",fetch:async(input,init)=>{
    const target=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
    if(target.origin!==base.origin||!target.pathname.startsWith("/rest/v1/"))throw new Error("Unexpected REST origin");
    const {data,error}=await auth.getSession();
    if(error||!data.session?.access_token)return new Response(JSON.stringify({message:"Authentication required"}),{status:401,headers:{"Content-Type":"application/json"}});
    const h=new Headers(init?.headers);h.set("apikey",key);h.set("Authorization",`Bearer ${data.session.access_token}`);h.set("X-Client-Info","supabase-ssr/0.12.4 createServerClient");
    return fetch(input,{...init,headers:h});
  }});
  return {auth,from:rest.from.bind(rest)} as unknown as ReturnType<typeof createServerClient>;
}
