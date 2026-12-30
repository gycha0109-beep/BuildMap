import type {Env} from "./lib/cloudflare/connected-preview";
import {proxyRead} from "./lib/cloudflare/edge-read-proxy";
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Referrer-Policy":"same-origin","X-BuildMap-Preview":"connected-readonly"};
const edgeProxyPreview = {async fetch(request:Request,env:Env,context:unknown){
 const path=new URL(request.url).pathname;
 if(path.startsWith("/api/__migration-read/"))return proxyRead(request,env);
 const read=request.method==="GET"||request.method==="HEAD";
 const knownRead=read&&["/login","/__migration-check","/dashboard","/projects"].includes(path)||read&&/^\/projects\/[0-9a-f-]{36}(?:\/decisions)?$/i.test(path);
 const loginWrite=request.method==="POST"&&path==="/__migration-login";
 if(!knownRead&&!loginWrite)return new Response("Read-only migration preview; this action is disabled",{status:403,headers});
 // Only existing login and four read aliases import the original SDK.
 const {default:legacy}=await import("./cloudflare-lean-preview");
 return legacy.fetch(request,env,context);
}};

export default edgeProxyPreview;
