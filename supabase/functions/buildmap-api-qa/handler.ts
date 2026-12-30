import {GET as confirm} from "./generated/app/auth/confirm/route.ts";
import {GET as figmaCallback} from "./generated/app/api/integrations/figma/callback/route.ts";
import {GET as githubCallback} from "./generated/app/api/integrations/github/callback/route.ts";
import {GET as githubSetup} from "./generated/app/api/integrations/github/setup/route.ts";
import {GET as notionCallback} from "./generated/app/api/integrations/notion/callback/route.ts";
import {GET as figmaContext} from "./generated/app/api/projects/[projectId]/integrations/figma/context/route.ts";
import {GET as githubActivity} from "./generated/app/api/projects/[projectId]/integrations/github/activity/route.ts";
import {GET as notionResource} from "./generated/app/api/projects/[projectId]/integrations/notion/resource/route.ts";
import {NextRequest} from "./runtime/next-server.ts";
import {createClient,runWithContext,type ContextEnv,type Client} from "./runtime/context.ts";
import {parseCookieHeader,serializeCookieHeader} from "@supabase/ssr";

type Env=ContextEnv & {origin:string;providerRoutesEnabled?:boolean;authConfirmationEnabled?:boolean};
type Dependencies={makeClient?:(request:Request)=>Client};
const prefix="/buildmap-api-qa";
const projectPattern=/^\/api\/projects\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/integrations\/(figma\/context|github\/activity|notion\/resource)$/i;
const routeMap=new Map([
 ["/auth/confirm",confirm],["/api/integrations/figma/callback",figmaCallback],["/api/integrations/github/setup",githubSetup],
 ["/api/integrations/github/callback",githubCallback],["/api/integrations/notion/callback",notionCallback],
]);
const safeHeaders={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex,nofollow","Vary":"Cookie","X-BuildMap-Backend":"supabase-edge-api-qa"};
function fail(status:number,code:string){return new Response(JSON.stringify({error:{code}}),{status,headers:{...safeHeaders,"Content-Type":"application/json"}});}
function normalizeOrigin(value:string){const u=new URL(value);if(u.protocol!=="https:"||u.origin!==value||u.username||u.password)throw Error("Invalid API origin");return u.origin;}
export function makeApiHandler(env:Env,deps:Dependencies={}){
 const origin=normalizeOrigin(env.origin);
 const sbUrl=normalizeOrigin(env.url);
 if(!env.publicKey.startsWith("sb_publishable_"))throw Error("Invalid Supabase publishable configuration");
 const authCookie="sb-"+new URL(sbUrl).hostname.split(".")[0]+"-auth-token";
 const hasAuthCookie=(name:string)=>name===authCookie||(name.startsWith(authCookie+".")&&/^\d{1,3}$/.test(name.slice(authCookie.length+1)));
 const isCookieAllowed=(name:string)=>hasAuthCookie(name)||name==="buildmap_figma_oauth_session"||name==="buildmap_github_oauth"||name==="buildmap_social_consent"||name===authCookie+"-code-verifier";
 return async (incoming:Request)=>{
  const url=new URL(incoming.url);
  if(incoming.method!=="GET"||incoming.headers.get("Origin")!==origin||incoming.headers.get("apikey")!==env.publicKey)return fail(403,"FORBIDDEN");
  // Only exact function prefix (Supabase gateway may prepend /functions/v1).
  const path=url.pathname.replace(/^\/functions\/v1(?=\/)/,"");
  if(!path.startsWith(prefix+"/")||url.search.length>8192)return fail(404,"NOT_FOUND");
  const route=path.slice(prefix.length);
  const project=projectPattern.exec(route);
  const callback=routeMap.get(route);
  if(!project&&!callback)return fail(404,"NOT_FOUND");
  if(route==="/auth/confirm"&&!env.authConfirmationEnabled)return fail(503,"AUTH_CUTOVER_PENDING");
  if(route!=="/auth/confirm"&&!env.providerRoutesEnabled)return fail(503,"PROVIDER_CUTOVER_PENDING");
  if(project&&incoming.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
  const rawCookie=incoming.headers.get("Cookie")??"";
  if(rawCookie.length>32768)return fail(400,"INVALID_COOKIE");
  const cookies=parseCookieHeader(rawCookie).filter(c=>isCookieAllowed(c.name));
  if(project&&!cookies.some(c=>hasAuthCookie(c.name)))return fail(401,"AUTH_REQUIRED");
  if(new Set(cookies.map(c=>c.name)).size!==cookies.length)return fail(400,"INVALID_COOKIE");
  const headers=new Headers();
  headers.set("Cookie",cookies.map(c=>serializeCookieHeader(c.name,c.value,{}).split(";")[0]).join("; "));
  const request=new NextRequest(new Request(new URL(route+url.search,origin),{headers}));
  try{
   const result=await runWithContext(request,env,async()=>{
    if(callback)return callback(request);
    const params={params:Promise.resolve({projectId:project![1]})};
    // Require a valid authenticated user before any project API handler can execute.
    const current=await (await createClient()).auth.getUser();
    if(!current.data.user)return fail(401,"AUTH_REQUIRED");
    switch(project![2]){
     case "figma/context":return figmaContext(request,params);
     case "github/activity":return githubActivity(request,params);
     case "notion/resource":return notionResource(request,params);
     default:return fail(404,"NOT_FOUND");
    }
   },deps.makeClient);
   const responseHeaders=new Headers(result.headers);
   for(const [k,v] of Object.entries(safeHeaders))responseHeaders.set(k,v);
   const location=responseHeaders.get("Location");
   if(location){
    const target=new URL(location,origin);
    // Existing GitHub setup is the sole external redirect (OAuth authorization).
    if(target.origin!==origin&&!(route==="/api/integrations/github/setup"&&target.origin==="https://github.com"&&target.pathname==="/login/oauth/authorize"))return fail(502,"INVALID_REDIRECT");
   }
   const status=location&&callback&&result.status===307?303:result.status;
   return new Response(result.body,{status,headers:responseHeaders});
  }catch{return fail(502,"REQUEST_FAILED");}
 };
}
