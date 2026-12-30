import {createClient as pinnedSupabaseClient} from "@supabase/supabase-js";
// Pin the peer dependency in the Deno dependency graph to the same SDK.
void pinnedSupabaseClient;
import {createServerClient,parseCookieHeader,serializeCookieHeader} from "@supabase/ssr";
import {readMigrationDataJoined,readMigrationDataEmbedded,readMigrationData} from "./migration-read.ts";
const previewOrigin="https://buildmap-connected-preview.gycha0109.workers.dev";
const functionPrefix="/buildmap-migration-read-qa";
const jsonHeaders={"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow","Vary":"Cookie"};
export function makeHandler(env:{url:string;publicKey:string}){
 return async (request:Request)=>{
  const headers=new Headers({...jsonHeaders,"X-BuildMap-Backend":"supabase-edge-read-qa"});
  const fail=(status:number,error:string)=>new Response(JSON.stringify({error}),{status,headers});
  const path=new URL(request.url).pathname;
  const prefix=path.indexOf(functionPrefix);const route=prefix<0?"":path.slice(prefix+functionPrefix.length);
  if(request.method!=="GET"||request.headers.get("Origin")!==previewOrigin||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
  if(!/^\/(?:dashboard|projects|(?:project|decisions)\/[0-9a-f-]{36})$/i.test(route))return fail(404,"NOT_FOUND");
  // Only the publishable key and the request's own session. The gateway is not
  // the user authorization boundary; live getUser + owner FK/RLS are mandatory.
  if(!env.publicKey.startsWith("sb_publishable_")||request.headers.get("apikey")!==env.publicKey)return fail(403,"FORBIDDEN");
  const cookieHeader=request.headers.get("Cookie");if(!cookieHeader||cookieHeader.length>32768)return fail(401,"AUTH_REQUIRED");
  const jar=new Map(parseCookieHeader(cookieHeader).map(c=>[c.name,c.value]));
  if(![...jar.keys()].some(k=>k===`sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`||k.startsWith(`sb-${new URL(env.url).hostname.split('.')[0]}-auth-token.`)))return fail(401,"AUTH_REQUIRED");
  const client=createServerClient(env.url,env.publicKey,{cookieOptions:{path:"/",sameSite:"lax",secure:true,httpOnly:true},cookies:{getAll:()=>Array.from(jar,([name,value])=>({name,value})),setAll:(items,cacheHeaders)=>{for(const c of items){jar.set(c.name,c.value);headers.append("Set-Cookie",serializeCookieHeader(c.name,c.value,{...c.options,path:"/",secure:true,httpOnly:true,sameSite:"lax"}));}for(const [k,v] of Object.entries(cacheHeaders??{}))headers.set(k,v);}}});
  const joined=await readMigrationDataJoined(client,route),embedded=joined?null:await readMigrationDataEmbedded(client,route);
  const result=joined??embedded??await readMigrationData(client,route);
  headers.set("X-BuildMap-Read-Plan",joined?"joined":embedded?"embedded":"standard");
  return new Response(JSON.stringify(result.data),{status:result.status,headers});
 };
}
