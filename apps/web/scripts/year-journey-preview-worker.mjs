// Only a synthetic snapshot from rolled-back QA SQL. No network/API/credential writes.
import S from "./year-snapshot.mjs";
const headers={"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'"};
const json=(value,status=200)=>Response.json(value,{status,headers}),bad=()=>json({error:"NOT_FOUND"},404);
const core=S.coreProject,pid=core.id,owner=S.context.builder_id;
const projects=S.projects.map(p=>({...p,stage:S.updates.find(x=>x.project_id===p.project_id)?.stage||"",technologies:S.technologies[p.project_id]?.technologies||[]}));
const search=(rows,q,keys)=>rows.filter(r=>keys.some(k=>String(r[k]||"").toLowerCase().includes(q.toLowerCase())));
const data={builderName:"QA 산책지도 개발자",projects:[core],recentDecisions:S.decisions.slice(-5).reverse(),reviewCount:0,approvedCount:S.decisions.length,accountRequests:[]};
const common={builderName:data.builderName,project:core,latestDecision:S.decisions.at(-1),timelineCards:S.decisions.slice(-8),majorTurningPoints:0,majorTurningPointCards:[],reviewCount:0,approvedCount:S.decisions.length,decisions:S.decisions,captures:S.notes,hypotheses:[],cards:S.decisions,drafts:[],feedbacks:[],requests:[],links:[]};
function community(u,path){
 const [kind,id]=path.split("/"),q=u.searchParams.get("q")||"",tech=u.searchParams.get("technology")||"",st=u.searchParams.get("stage")||"",before=u.searchParams.has("before"),limit=Number(u.searchParams.get("limit")||30);
 switch(kind){
  case "context":return json(S.context);
  case "projects":return json(search(projects,q,["title","summary","display_name"]).slice(0,limit));
  case "discover":return json(search(projects,q,["title","summary","display_name"]).filter(p=>(!tech||p.technologies.includes(tech))&&(!st||p.stage===st)).slice(0,limit));
  case "profiles":return json(search(S.profiles,q,["bio","display_name"]).slice(0,limit));
  case "profile":{const p=S.profiles.find(x=>x.builder_id===id);return p?json(p):bad();}
  case "project":{const p=projects.find(x=>x.project_id===id);return p?json(p):bad();}
  case "technologies":return S.technologies[id]?json(S.technologies[id]):bad();
  case "feed":return json(before?[]:S.updates.filter(x=>u.searchParams.get("mode")!=="following"||S.context.project_follows.includes(x.project_id)).slice(0,limit));
  case "updates":return json(before?[]:S.updates.filter(x=>x.project_id===id).slice(0,limit));
  case "profile-updates":return json(before?[]:S.updates.filter(x=>x.builder_id===id).slice(0,limit));
  case "update":{const a=S.updates.find(x=>x.id===id);return a?json(a):bad();}
  case "comments":return json(S.comments[u.searchParams.get("updateId")]||[]);
  case "reports":return json([]);
  case "saved-ids":return json(S.savedIds);
  case "saved":return json(S.saved.filter(x=>!u.searchParams.get("kind")||x.kind===u.searchParams.get("kind")));
  case "notifications":return json({...S.notifications,items:before?[]:S.notifications.items.slice(0,limit)});
  case "collaborations":return json(before?[]:S.collaborations.slice(0,limit));
  default:return bad();
 }
}
export default {async fetch(req,env){
 const u=new URL(req.url),p=u.pathname;
 if(req.method!=="GET"&&req.method!=="HEAD")return json({error:"READ_ONLY_SNAPSHOT"},403);
 if(p==="/robots.txt")return new Response("User-agent: *\nDisallow: /\n",{headers:{...headers,"Content-Type":"text/plain"}});
 if(p.startsWith("/api/community/"))return community(u,p.slice("/api/community/".length));
 if(p.startsWith("/api/__migration-read/")){
  const [kind,id]=p.slice("/api/__migration-read/".length).split("/");
  if(kind==="dashboard")return json(data);
  if(kind==="projects")return json({...data,archivedProjects:[]});
  if(id===pid&&["project","decisions","workspace","review","evidence","feedback","outcomes","integrations"].includes(kind))return json(common);
  return bad();
 }
 if(p.startsWith("/api/"))return json({error:"READ_ONLY_SNAPSHOT"},403);
 if(!["/","/fast","/dashboard","/projects","/login","/community","/community.html","/fast.html","/privacy.html","/terms.html","/year-concept.html"].includes(p)&&!/^\/__buildmap-[a-z0-9.-]+\.(?:js|css)$/.test(p))return bad();
 const url=new URL(req.url);if(["/fast","/dashboard","/projects","/login","/"].includes(p))url.pathname="/fast.html";else if(p==="/community")url.pathname="/community.html";
 const asset=await env.ASSETS.fetch(new Request(url,req));const result=new Response(asset.body,asset);for(const [k,v] of Object.entries(headers))result.headers.set(k,v);return result;
}};
