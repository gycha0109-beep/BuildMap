
/** Local-only review server: synthetic auth bridge and isolated PostgreSQL/PostgREST.
 * Never deploy this fixture or expose it on a public interface. */
import {makeActionHandler} from "./action-handler.ts";
import {makeReadHandler} from "./read-handler.ts";
import {makeCommunityHandler} from "./community-handler.ts";
import {api,publicKey,bridge,userIds} from "./runtime/local-fixture-auth.ts";
const scaleMode=Deno.env.get("COMMUNITY_SCALE_FIXTURE")==="1";
const origin=scaleMode?"http://127.0.0.1:55476":"http://127.0.0.1:55466",env={url:api,publicKey,origin,fixtureLoopback:true,communityEnabled:true};
const action=makeActionHandler(env),read=makeReadHandler(env),community=makeCommunityHandler(env);
const assets:Record<string,[string,string]>={"/fast":["scripts/fast-shell-expanded/index.html","text/html"],"/__buildmap-fast.js":["scripts/fast-shell-expanded/app.js","text/javascript"],"/__buildmap-fast.css":["scripts/fast-shell-expanded/styles.css","text/css"],"/__buildmap-static-home.css":["app/globals.css","text/css"],"/community":["scripts/community-preview/index.html","text/html"],"/__buildmap-community.js":["scripts/community-preview/app.js","text/javascript"],"/__buildmap-community.css":["scripts/community-preview/styles.css","text/css"],"/privacy.html":["scripts/fast-shell-expanded/privacy.html","text/html"],"/terms.html":["scripts/fast-shell-expanded/terms.html","text/html"]};
const security={"Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const fail=(status:number,error:string)=>new Response(JSON.stringify({error}),{status,headers:{"Content-Type":"application/json",...security}});
Deno.serve({hostname:"127.0.0.1",port:scaleMode?55475:55465,onListen:()=>{}},bridge);
Deno.serve({hostname:"127.0.0.1",port:scaleMode?55476:55466,onListen:()=>console.log("Isolated community review: "+origin+"/community")},async req=>{
 const u=new URL(req.url);if(u.origin!==origin)return fail(403,"FORBIDDEN");
 if(u.pathname.startsWith("/api/community/"))return community(req);
 if(u.pathname.startsWith("/api/__migration-action/")){
  const name=u.pathname.split("/").at(-1);if(["generateAiDraftAction","assessExistingCaptureAction","captureAndAssessAction","signInWithProviderAction"].includes(name??""))return fail(503,"NOT_AVAILABLE_IN_FIXTURE");
  return action(req);
 }
 if(u.pathname.startsWith("/api/__migration-read/"))return read(req);
 if(u.pathname.startsWith("/api/"))return fail(503,"EXTERNAL_PROVIDER_DISABLED");
 if(["/","/login","/dashboard","/projects"].includes(u.pathname)){const dst=u.pathname==="/"?"/community":"/fast#"+u.pathname.slice(1)+u.search;return Response.redirect(origin+dst,303)}
 if(req.method!=="GET")return fail(405,"INVALID_METHOD");const file=assets[u.pathname];
 if(file){let body=await Deno.readTextFile(file[0]);if(scaleMode&&u.pathname==="/community")body=body.replace(/<body[^>]*>/,m=>m+'<div class="scale-qa-banner" role="status">독립 검수판 · 가상 개발자 1,000명 · 실제 서비스와 분리</div>');if(scaleMode&&u.pathname==="/__buildmap-community.css")body+="\n.scale-qa-banner{background:#edf4fb;color:#294766;text-align:center;font-size:12px;padding:7px 12px;border-bottom:1px solid #cfdfeb;}";if(u.pathname==="/__buildmap-fast.js")body=body.replace("const communityReviewEnabled=false;","const communityReviewEnabled=true;").replace('formAction("captureAndAssessAction",r,','formAction("createRoughNoteAction",r,');return new Response(body,{headers:{...security,"Content-Type":file[1]+";charset=utf-8"}})}
 return fail(404,"NOT_FOUND");
});

