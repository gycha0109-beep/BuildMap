// Read-only browser preview generated exclusively from successful synthetic RPC results.
// The role selector is a display choice, NOT real authentication or a permission system.
import S from "./discussion-snapshot.mjs";
const h={"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
const result=(value,status=200)=>Response.json(value,{status,headers:h}),pid=S.owner.project.id;
const roles=["owner","contributor","reader"];
export default{async fetch(req,env){
 const u=new URL(req.url),p=u.pathname,role=(req.headers.get("Cookie")||"").match(/(?:^|;\s*)discussion_preview_role=(owner|contributor|reader)(?:;|$)/)?.[1]||"owner";const state=S[role];
 if(req.method!=="GET"&&req.method!=="HEAD")return result({error:"READ_ONLY_SNAPSHOT"},403);
 const select=p.match(/^\/review\/(owner|contributor|reader)$/);
 if(select)return new Response(null,{status:303,headers:{...h,"Set-Cookie":"discussion_preview_role="+select[1]+"; Path=/; Secure; HttpOnly; SameSite=Strict","Location":"/fast#discussion/"+pid}});
 if(p==="/robots.txt")return new Response("User-agent: *\nDisallow: /\n",{headers:{...h,"Content-Type":"text/plain"}});
 if(p==="/api/__migration-read/discussion/"+pid)return result(state);
 if(p==="/api/__migration-read/dashboard"||p==="/api/__migration-read/projects")return result({builderName:state.builderName,projects:role==="owner"?[S.owner.project]:[],discussionProjects:role==="owner"?[]:[{project_id:pid,title:state.project.title,role:state.discussion.role,status:"active"}],reviewCount:0,approvedCount:role==="owner"?1:0,recentDecisions:role==="owner"?S.core.decisions:[],accountRequests:[],archivedProjects:[]});
 if(role==="owner"&&["/api/__migration-read/project/","/api/__migration-read/workspace/","/api/__migration-read/decisions/"].some(k=>p===k+pid))return result(S.core);
 if(p.startsWith("/api/"))return result({error:"NOT_FOUND"},404);
 if(p==="/")return new Response(null,{status:303,headers:{...h,Location:"/review/owner"}});
 if(!["/fast","/dashboard","/projects","/fast.html","/discussion-review.html"].includes(p)&&!/^\/__buildmap-[a-z0-9.-]+\.(?:js|css|svg|png)$/.test(p))return result({error:"NOT_FOUND"},404);
 const target=new URL(req.url);if(["/fast","/dashboard","/projects"].includes(p))target.pathname="/fast.html";
 const asset=await env.ASSETS.fetch(new Request(target,req));const r=new Response(asset.body,asset);for(const [k,v] of Object.entries(h))r.headers.set(k,v);return r;
}};
