import { createServerClient, parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
import { readMigrationData, readMigrationDataEmbedded, readMigrationDataJoined } from "./migration-read";

type Env = { NEXT_PUBLIC_SUPABASE_URL: string; NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: string };
const common = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "same-origin", "X-Content-Type-Options": "nosniff", "X-BuildMap-Preview": "connected-readonly" };
const htmlHeaders = { ...common, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" };
function page(body: string, status = 200, headers = new Headers(htmlHeaders)) {
  return new Response(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BuildMap 이전 검수</title><link rel="stylesheet" href="/__buildmap-static-home.css"></head><body><main class="public-shell"><section class="public-card narrow stack"><a class="public-brand" href="/"><span class="brand-mark">BM</span>BuildMap</a>${body}</section></main></body></html>`, {status,headers});
}
function loginPage(failed = false) {
  return page(`<h1>기존 BuildMap 계정으로 로그인</h1><p>Cloudflare 이전 검수 전용입니다. 기존 프로젝트는 읽기만 하며 새 계정이나 게시물을 만들지 않습니다.</p>${failed ? '<p class="alert error">로그인하지 못했습니다. 기존 계정을 확인해 주세요.</p>' : ''}<form method="post" action="/__migration-login" class="stack"><label class="field"><span>이메일</span><input type="email" name="email" autocomplete="username" required></label><label class="field"><span>비밀번호</span><input type="password" name="password" autocomplete="current-password" required></label><button class="button" type="submit">기존 계정 로그인</button></form>`);
}
function client(request: Request, env: Env, headers: Headers) {
  const cookies = new Map(parseCookieHeader(request.headers.get("cookie") ?? "").map(c=>[c.name,c.value]));
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: { path: "/", sameSite: "lax", secure: true, httpOnly: true },
    cookies: {
      getAll: () => Array.from(cookies, ([name,value])=>({name,value})),
      setAll: (items, cacheHeaders) => {
        for (const c of items) { cookies.set(c.name,c.value); headers.append("Set-Cookie", serializeCookieHeader(c.name,c.value,{...c.options,path:"/",secure:true,httpOnly:true,sameSite:"lax"})); }
        for(const [name,value] of Object.entries(cacheHeaders ?? {})) headers.set(name,value);
      },
    },
  });
}
function redirect(path: string, headers = new Headers(common)) { headers.set("Location",path); return new Response(null,{status:303,headers}); }
async function readBody(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/x-www-form-urlencoded") || Number(request.headers.get("content-length") ?? 0)>16384 || !request.body) return null;
  const reader=request.body.getReader();const chunks:Uint8Array[]=[];let total=0;
  try { while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>16384){await reader.cancel();return null;}chunks.push(value);} }
  finally {reader.releaseLock();}
  const body=new Uint8Array(total);let at=0;for(const part of chunks){body.set(part,at);at+=part.length;}return new URLSearchParams(new TextDecoder().decode(body));
}
async function existingProfile(supabase: ReturnType<typeof client>, userId: string) {
  const profile=await supabase.from("user_profiles").select("id").eq("auth_user_id",userId).maybeSingle();
  if(profile.error||!profile.data)return null;
  const builder=await supabase.from("builder_profiles").select("id").eq("user_profile_id",profile.data.id).maybeSingle();
  return builder.error||!builder.data ? null : builder.data.id;
}
export function createConnectedPreview(legacy?: (request:Request, env:Env, context:unknown)=>Promise<Response>) { return {
  async fetch(request: Request, env: Env, context: unknown): Promise<Response> {
    const url=new URL(request.url), path=url.pathname;
    const get=request.method==="GET"||request.method==="HEAD";
    if(path==="/login"&&get)return loginPage(url.searchParams.has("error"));
    if(path==="/__migration-login"&&request.method==="POST") {
      if(request.headers.get("origin")!==url.origin || request.headers.get("sec-fetch-site")==="cross-site") return new Response("Forbidden",{status:403,headers:common});
      const form=await readBody(request), email=form?.get("email")?.trim(), password=form?.get("password");
      if(!email||!password||email.length>320||password.length>1024)return loginPage(true);
      const headers=new Headers(common), sb=client(request,env,headers);
      const auth=await sb.auth.signInWithPassword({email,password});
      if(auth.error||!auth.data.user)return loginPage(true);
      if(!await existingProfile(sb,auth.data.user.id))return loginPage(true);
      return redirect("/__migration-check",headers);
    }
    if(path==="/__migration-check"&&get) {
      const headers=new Headers(htmlHeaders), sb=client(request,env,headers), auth=await sb.auth.getUser();
      if(auth.error||!auth.data.user)return redirect("/login",headers);
      const builderId=await existingProfile(sb,auth.data.user.id);if(!builderId)return page("<h1>기존 계정을 확인할 수 없습니다.</h1>",403,headers);
      const projects=await sb.from("projects").select("id",{count:"exact",head:true}).eq("owner_builder_profile_id",builderId).is("archived_at",null);
      if(projects.error)return page("<h1>프로젝트 조회를 확인하지 못했습니다.</h1>",502,headers);
      return page(`<h1>기존 계정 인증 성공</h1><p>기존 프로젝트 ${Number(projects.count??0)}개를 확인했습니다. 아래 화면은 읽기 전용 검수입니다.</p><div class="row"><a class="button" href="/dashboard">Dashboard 확인</a><a class="button secondary" href="/projects">프로젝트 확인</a><a class="button secondary" href="/fast#dashboard">빠른 회원 화면 검수</a></div>`,200,headers);
    }
    if(path.startsWith("/api/__migration-read/")) {
      const headers=new Headers({...common,"Content-Type":"application/json; charset=utf-8",Vary:"Cookie"});
      if(request.method!=="GET" || request.headers.get("sec-fetch-site")==="cross-site" || (request.headers.has("origin") && request.headers.get("origin")!==url.origin)) {
        return new Response(JSON.stringify({error:"FORBIDDEN"}),{status:403,headers});
      }
      const sb=client(request,env,headers), route=path.slice("/api/__migration-read".length);
      const joined=await readMigrationDataJoined(sb,route);
      const embedded=joined?null:await readMigrationDataEmbedded(sb,route);
      const result=joined??embedded??await readMigrationData(sb,route);
      headers.set("X-BuildMap-Read-Plan",joined?"joined":embedded?"embedded":"standard");
      return new Response(JSON.stringify(result.data),{status:result.status,headers});
    }
    // Existing pages only. Never send a provider callback, API request, server
    // action or mutation to the real router on this read-only verification host.
    const projectPath=/^\/projects\/[0-9a-f-]{36}(?:\/(?:decisions|evidence|feedback|feedback\/outcomes|integrations|workspace|workspace\/review))?$/i.test(path);
    if(get&&(path==="/dashboard"||path==="/projects"||projectPath)){
      if(!request.headers.has("cookie")&&!request.headers.has("authorization")&&!request.headers.has("rsc"))return redirect("/login");
      if(!legacy){
        if(path==="/dashboard")return redirect("/fast#dashboard");
        if(path==="/projects")return redirect("/fast#projects");
        if(/^\/projects\/[0-9a-f-]{36}$/i.test(path))return redirect("/fast#project/"+path.split("/")[2]);
        if(/^\/projects\/[0-9a-f-]{36}\/decisions$/i.test(path))return redirect("/fast#decisions/"+path.split("/")[2]);
        return new Response("This verification variant supports the four lean member views only",{status:403,headers:common});
      }
      const response=await legacy(request,env,context);const headers=new Headers(response.headers);
      for(const [name,value] of Object.entries(common))headers.set(name,value);
      return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
    }
    return new Response("Read-only migration preview; this action is disabled",{status:403,headers:common});
  },
}; }




