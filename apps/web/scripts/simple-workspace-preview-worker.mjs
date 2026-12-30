// Read-only synthetic review service. No database, credentials, provider calls, or state.
const a="00000000-0000-4000-8000-000000000001",b="00000000-0000-4000-8000-000000000002",d="00000000-0000-4000-8000-000000000003";
const project={id:a,title:"동네 산책 지도",one_line_description:"쉽게 찾는 동네 산책 코스와 쉼터",lifecycle_status:"testing",visibility_status:"private",updated_at:"2026-12-30T09:00:00Z"};
const second={id:b,title:"작은 독서 기록 앱",one_line_description:"책을 읽고 생각을 저장하는 앱",lifecycle_status:"building",visibility_status:"private",updated_at:"2026-12-29T09:00:00Z"};
const decision={id:d,project_id:a,title:"지도에서 먼저 장소를 선택하기",card_type:"decision_changed",structured_summary:"지도에서 장소를 찾아 바로 상세 정보를 볼 수 있도록 합니다.",change_content:"목록보다 지도를 먼저 보여주는 방향으로 변경했습니다.",next_check:"모바일에서 장소 선택과 지도 이동이 자연스러운지 확인하기",approved_at:"2026-12-30T09:00:00Z",visibility_status:"internal",sensitivity_status:"normal"};
const drafts=[{...decision,id:"00000000-0000-4000-8000-000000000004",title:"작은 화면 지도 이동 검토",work_status:"draft"},{...decision,id:"00000000-0000-4000-8000-000000000005",title:"쉼터 검색 조건 검토",work_status:"editing"}];
const recent=[decision],builderName="가상 검수 사용자";
const headers={"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-src 'self'; frame-ancestors 'self'; form-action 'self'"};
const response=(value,status=200)=>Response.json(value,{status,headers});
function reading(route){
 if(route==="dashboard")return response({builderName,projects:[project,second],recentDecisions:recent,reviewCount:2,approvedCount:1,accountRequests:[]});
 if(route==="projects")return response({builderName,projects:[project,second],archivedProjects:[]});
 const [kind,pid]=route.split("/"),p=pid===a?project:pid===b?second:null;
 if(!p)return response({error:"NOT_FOUND"},404);
 if(!["project","decisions","workspace","review","evidence","feedback","outcomes","integrations"].includes(kind))return response({error:"NOT_FOUND"},404);
 const primary=pid===a,latest=primary?decision:null;
 return response({builderName,project:p,latestDecision:latest,timelineCards:latest?[latest]:[],majorTurningPoints:0,majorTurningPointCards:[],reviewCount:primary?2:0,decisions:latest?[latest]:[],captures:[],hypotheses:[],cards:primary?drafts:[],drafts:[],requests:[],feedbacks:[],links:[],problem:primary?{current_text:"동네 산책 장소를 쉽게 찾고 싶습니다."}:null});
}
export default {async fetch(req,env){
 const u=new URL(req.url),p=u.pathname;
 if(p==="/mobile-preview")return new Response('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>빌드맵 모바일 화면 검수</title><link rel="stylesheet" href="/mobile-preview.css"><main><h1>모바일 화면 · 390 × 844</h1><iframe title="빌드맵 모바일 검수" src="/fast#dashboard" width="390" height="844"></iframe></main></html>',{headers:{...headers,"Content-Type":"text/html; charset=utf-8"}});
 if(p==="/mobile-preview.css")return new Response('body{margin:0;background:#e8edf5;font:16px system-ui;color:#263247}main{max-width:100%;text-align:center;padding:10px}h1{font-size:16px}iframe{display:block;margin:0 auto;border:1px solid #aab5c8;background:white;max-width:100%}',{headers:{...headers,"Content-Type":"text/css; charset=utf-8"}});
 if(p==="/robots.txt")return new Response("User-agent: *\nDisallow: /\n",{headers:{...headers,"Content-Type":"text/plain"}});
 if(p.startsWith("/api/__migration-read/")&&req.method==="GET")return reading(p.slice("/api/__migration-read/".length));
 if(req.method==="GET"&&p==="/api/community/context")return response({authenticated:false});
 if(req.method==="GET"&&["/api/community/feed","/api/community/projects","/api/community/people","/api/community/discover"].includes(p))return response({items:[],projects:[],profiles:[]});
 if(p.startsWith("/api/"))return response({error:"REVIEW_ONLY",message:"가상 검수판: 실제 저장 및 계정 변경은 실행하지 않습니다."},403);
 if(req.method!=="GET"&&req.method!=="HEAD")return response({error:"REVIEW_ONLY"},405);
 if(!["/","/fast","/dashboard","/projects","/login","/community","/community.html","/fast.html","/privacy.html","/terms.html"].includes(p)&&!/^\/__buildmap-[a-z0-9.-]+\.(?:js|css)$/.test(p))return response({error:"NOT_FOUND"},404);
 const assetUrl=new URL(req.url);if(["/fast","/dashboard","/projects","/login","/"].includes(p))assetUrl.pathname="/fast.html";
 const asset=await env.ASSETS.fetch(new Request(assetUrl,req));const res=new Response(asset.body,asset);for(const [k,v] of Object.entries(headers))res.headers.set(k,v);return res;
}};
