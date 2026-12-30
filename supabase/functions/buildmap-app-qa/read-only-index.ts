// Dedicated connected read-only QA. No write handlers or provider API calls.
import {makeReadHandler} from "./read-handler.ts";
import {parseCookieHeader,serializeCookieHeader} from "@supabase/ssr";
const origin="https://buildmap-connected-preview.gycha0109.workers.dev";
const url=Deno.env.get("SUPABASE_URL")??"";
const key=JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")??"{}").default;
if(!url||typeof key!=="string"||!key.startsWith("sb_publishable_"))throw new Error("Missing publishable config");
const read=makeReadHandler({url,publicKey:key,origin});
const marker={"Content-Type":"application/json","Cache-Control":"private, no-store","X-BuildMap-Backend":"supabase-edge-app-qa","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff"};
const fail=(status:number,error:string)=>new Response(JSON.stringify({error}),{status,headers:marker});
const cookieName="sb-"+new URL(url).hostname.split(".")[0]+"-auth-token";
Deno.serve(async request=>{
 const u=new URL(request.url),path=u.pathname.replace(/^\/functions\/v1(?=\/)/,""),prefix="/buildmap-app-qa";
 if(request.method!=="GET"||request.headers.get("Origin")!==origin||request.headers.get("apikey")!==key||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
 if(!path.startsWith(prefix+"/api/__migration-read/")||u.search)return fail(404,"NOT_FOUND");
 const raw=request.headers.get("Cookie")??"";
 if(raw.length>32768)return fail(400,"INVALID_COOKIE");
 const items=parseCookieHeader(raw).filter(c=>c.name===cookieName||c.name.startsWith(cookieName+".")&&/^\d{1,3}$/.test(c.name.slice(cookieName.length+1)));
 if(new Set(items.map(c=>c.name)).size!==items.length)return fail(400,"INVALID_COOKIE");
 const headers=new Headers({Origin:origin,Cookie:items.map(c=>serializeCookieHeader(c.name,c.value,{}).split(";")[0]).join("; ")});
 const response=await read(new Request(origin+path.slice(prefix.length),{method:"GET",headers}));
 const out=new Headers(response.headers);out.set("X-BuildMap-Backend","supabase-edge-app-qa");out.set("Cache-Control","private, no-store");
 return new Response(response.body,{status:response.status,headers:out});
});
