import assert from "node:assert/strict";
import {createServerClient,serializeCookieHeader} from "@supabase/ssr";
import {makeHandler} from "./handler.ts";
Deno.test("read-only edge backend authenticates server-side, refreshes cookies, denies writes and revoked sessions",async()=>{
 const base="https://fixture.supabase.co",origin="https://buildmap-connected-preview.gycha0109.workers.dev",publicKey="sb_publishable_fixture_only";
 const user={id:"11111111-1111-4111-8111-111111111111",aud:"authenticated",role:"authenticated",email:"fixture@example.invalid",app_metadata:{},user_metadata:{},created_at:"2026-01-01T00:00:00Z"};
 const builder="22222222-2222-4222-8222-222222222222";
 const tokenFor=(exp:number)=>`eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify({sub:user.id,role:"authenticated",exp})).replaceAll("+","-").replaceAll("/","_").replaceAll("=","")}.fixture_signature`;
 let exp=Math.floor(Date.now()/1000)+600,token=tokenFor(exp),revoked=false,trace:string[]=[];
 const originalFetch=globalThis.fetch,originalNow=Date.now;
 const reply=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});
 globalThis.fetch=async(input,init)=>{const u=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url),h=new Headers((init as {headers?:HeadersInit}|undefined)?.headers);assert.equal(u.origin,base);trace.push(u.pathname+u.search);if(u.pathname==="/auth/v1/token"){if(u.searchParams.get("grant_type")==="refresh_token"){exp=Math.floor(Date.now()/1000)+600;token=tokenFor(exp);}return reply({access_token:token,refresh_token:"fixture_refresh",expires_in:600,expires_at:exp,token_type:"bearer",user});}if(u.pathname==="/auth/v1/user"){if(revoked)return reply({message:"Session removed",code:"session_not_found"},401);assert.equal(h.get("Authorization"),`Bearer ${token}`);return reply(user);}assert.equal(u.pathname,"/rest/v1/user_profiles");assert.equal(h.get("Authorization"),`Bearer ${token}`);return reply([{display_name:"Fixture",builder:{id:builder,public_display_name:"Fixture",projects:[]}}]);};
 try{
  const cookieParts:string[]=[];
  const sdk=createServerClient(base,publicKey,{cookieOptions:{path:"/",secure:true,httpOnly:true,sameSite:"lax"},cookies:{getAll:()=>[],setAll:items=>{for(const c of items)cookieParts.push(serializeCookieHeader(c.name,c.value,c.options).split(';')[0]);}}});
  const auth=await sdk.auth.signInWithPassword({email:user.email,password:"fixture_password"});assert.equal(auth.error,null);assert.ok(cookieParts.length);
  const handler=makeHandler({url:base,publicKey});const endpoint="https://fixture.supabase.co/functions/v1/buildmap-migration-read-qa/projects";
  const request=(cookie:string,method="GET",caller=origin)=>new Request(endpoint,{method,headers:{Origin:caller,apikey:publicKey,Cookie:cookie}});
  const cookie=cookieParts.join('; ');trace=[];let r=await handler(request(cookie));assert.equal(r.status,200);assert.equal(r.headers.get("X-BuildMap-Read-Plan"),"joined");assert.equal(trace[0],"/auth/v1/user");assert.ok(trace[1].startsWith("/rest/v1/user_profiles"));assert.equal((await r.json()).projects.length,0);
  Date.now=()=>originalNow()+700000;trace=[];r=await handler(request(cookie));Date.now=originalNow;assert.equal(r.status,200);assert.ok(trace.some(x=>x.includes("grant_type=refresh_token")));const refreshed=r.headers.getSetCookie();assert.ok(refreshed.length);for(const c of refreshed)assert.match(c,/HttpOnly; Secure; SameSite=Lax/i);
  revoked=true;trace=[];r=await handler(request(refreshed.map(c=>c.split(';')[0]).join('; ')));assert.equal(r.status,401);assert.ok(!trace.some(x=>x.startsWith('/rest/v1/')));
  for(const req of [request(cookie,"POST"),request(cookie,"GET","https://other.invalid"),new Request(endpoint,{headers:{Origin:origin,apikey:publicKey}}),new Request(endpoint,{headers:{Origin:origin,apikey:"wrong",Cookie:cookie}})]){trace=[];r=await handler(req);assert.ok([401,403].includes(r.status));assert.equal(trace.length,0);}
 }finally{globalThis.fetch=originalFetch;Date.now=originalNow;}
});
