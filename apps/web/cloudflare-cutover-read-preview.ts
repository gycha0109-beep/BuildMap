import {fullAppProxy,type FullProxyEnv} from "./lib/cloudflare/full-app-proxy";
import type {Env} from "./lib/cloudflare/connected-preview";
const origin="https://buildmap-connected-preview.gycha0109.workers.dev";
const deny=(status:number,error:string)=>new Response(JSON.stringify({error}),{status,headers:{"Content-Type":"application/json","Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff"}});
export default {async fetch(request:Request,env:FullProxyEnv&Env,context:unknown){
 const u=new URL(request.url),p=u.pathname;
 if(u.origin!==origin||env.BUILDMAP_APP_ORIGIN!==origin)return deny(403,"FORBIDDEN");
 if(request.method==="POST"&&p==="/__migration-login"||request.method==="GET"&&["/login","/__migration-check"].includes(p)){
   const {default:legacy}=await import("./cloudflare-lean-preview");
   return legacy.fetch(request,env,context);
 }
 if(request.method!=="GET"&&request.method!=="HEAD"||p.startsWith("/api/")&&!p.startsWith("/api/__migration-read/")||p.startsWith("/auth/"))
   return deny(503,"WRITE_CUTOVER_PENDING");
 return fullAppProxy(request,env);
}};
