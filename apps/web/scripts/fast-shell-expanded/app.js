"use strict";

const root = document.getElementById("fast-shell");
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dateFormat = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul" });
const cardTypeLabels = Object.freeze({
  problem_found: "문제 발견", problem_definition_changed: "문제 정의 변경", hypothesis_created: "가설 생성",
  hypothesis_refuted: "가설 반박", experiment: "실험", user_feedback: "사용자 피드백",
  feature_added: "기능 추가", feature_removed: "기능 제거", decision_kept: "판단 유지", decision_changed: "판단 변경",
  pivot: "방향 전환", release: "릴리즈", handoff_note: "인수인계 메모"
});
const lifecycleLabels = Object.freeze({idea:"기획",building:"개발 중",testing:"테스트",beta:"베타",operating:"운영 중",paused:"일시 중단",ended:"종료",builder_draft:"Builder Draft",active:"Active",completed:"Completed"});
const visibilityLabels = Object.freeze({private:"비공개",unlisted:"링크로 공개",public:"공개"});
const text = value => typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? String(value) : "";
const list = value => Array.isArray(value) ? value.filter(item => item && typeof item === "object" && !Array.isArray(item)) : [];
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const label = (map,key) => Object.hasOwn(map,key) ? map[key] : text(key);
const date = value => {const d=new Date(value??"");return Number.isFinite(d.valueOf())?dateFormat.format(d):"";};
const direction = card => card ? text(card.change_content)||text(card.decision)||text(card.structured_summary) : "";
const id = value => typeof value==="string" && uuidPattern.test(value) ? value : null;
const routeHref = (page,projectId) => "#"+page+(projectId?"/"+projectId:"");
const projectHref = projectId => "/projects/"+projectId;
const node = (tag,cls,...children) => {
  const el=document.createElement(tag);
  if(cls) el.className=cls;
  for(const child of children.flat(Infinity)) if(child!==null&&child!==undefined&&child!==false) el.append(child instanceof Node ? child : document.createTextNode(text(child)));
  return el;
};
const link = (cls,href,...children) => {const a=node("a",cls,...children);a.href=href;return a;};
const badge = (value,tone="neutral") => node("span","badge "+tone,value);
const button = (href,title,secondary=false) => link("button"+(secondary?" secondary":""),href,title);
const muted = value => node("span","muted",value);
const empty = (title,detail,action) => node("div","empty-state",node("strong","",title),node("span","",detail),action);
const styled = (el, cls) => {el.classList.add(cls);return el;};
const meta = (...items) => node("div","metadata-row",items.filter(Boolean).map(item=>node("span","",item)));
const sectionHead = (kicker,title,help,action) => node("div","section-head",node("div","",node("p","section-kicker",kicker),node("h2","",title),help&&node("p","section-help",help)),action);
const surface = (kicker,title,help,action,...children) => node("section","surface-card",sectionHead(kicker,title,help,action),children);
const rowHead = (kicker,title,help,action) => node("div","row",node("div","",node("p","section-kicker",kicker),styled(node("h2","",title),"fast-heading-tight"),node("p","section-help",help)),action);
const metric = (title,value,note,href) => {
  const children=[node("span","metric-label",title),node("strong","metric-value",value),node("span","metric-note",note)];
  return href?link("metric-card project-row-link",href,children):node("div","metric-card",children);
};
const pageHeader = (kicker,title,description,action) => node("header","page-header",node("div","",node("p","eyebrow",kicker),node("h1","",title),node("p","page-description",description)),node("div","header-actions",action));

function navLink(icon,title,href,active=false,cls="nav-link") {
  const a=link(cls+(active?" active":""),href,icon&&node("span","nav-icon",icon),title);
  if(active)a.setAttribute("aria-current","page");
  return a;
}
function shell(route,builderName,project,content) {
  const name=text(builderName).trim()||"Builder", projectId=project&&id(project.id);
  const original=projectId?projectHref(projectId)+(routeSegments[route.page]||""):route.page==="projects"?"/projects":"/dashboard";
  const globals=node("nav","nav-group",node("span","nav-label","BuildMap"),
    navLink("⌂","내 작업",routeHref("dashboard"),route.page==="dashboard"),
    navLink("▤","전체 프로젝트",routeHref("projects"),route.page==="projects"),communityReviewEnabled?navLink("◎","커뮤니티","/community",false):null);
  globals.setAttribute("aria-label","Global navigation");
  const sidebar=node("aside","sidebar",link("brand",routeHref("dashboard"),node("span","brand-mark","BM"),"BuildMap"),
    projectId&&node("div","sidebar-project-name",project.title),
    node("div","sidebar-scroll",globals),
    node("div","sidebar-footer",node("div","builder-chip",node("span","builder-avatar",Array.from(name)[0]?.toUpperCase()||"B"),node("div","builder-copy",node("strong","",name),node("small","","개인 작업공간"))),
      miniForm("signOutAction",{},{},"로그아웃",true)));
  return node("div","app-shell",sidebar,node("main","app-main",node("div","app-content",node("div","page-stack",node("div","fast-fallback",link("muted",original,"기존 화면 열기 ↗")),content))));
}

function projectItems(projects,limit=Infinity) {
  if(!projects.length)return empty("아직 프로젝트가 없습니다.","Projects에서 첫 프로젝트를 생성하세요.");
  return node("ul","project-list",projects.slice(0,limit).map(project=>{
    const p=id(project.id);
    if(!p)return null;
    return node("li","project-row-link",link("",routeHref("project",p),
      node("div","project-row-title",node("strong","",project.title),muted("→")),
      node("p","project-row-description",text(project.one_line_description)||"설명 없음"),
      meta(label(lifecycleLabels,project.lifecycle_status),"·",label(visibilityLabels,project.visibility_status),"·",date(project.updated_at))));
  }));
}

function confirmField(value,copy){const box=node("input","");box.name="confirm";box.type="checkbox";box.value=value;box.required=true;return node("label","row fast-checkbox",box,node("span","",copy));}
function expand(title,...contents){return node("details","subpanel",node("summary","",title),node("div","stack",contents));}
function publicUpdateDraft(project,sourceText,kind="progress",sensitive=false){
 if(!communityReviewEnabled||!id(project?.id))return null;
 const detail=node("details","subpanel public-draft"),summary=node("summary","","공개 개발 업데이트 초안 만들기"),content=node("div","stack");detail.append(summary,content);
 const source=node("textarea","");source.readOnly=true;source.rows=4;source.value=sensitive?"":text(sourceText);source.setAttribute("aria-label","비공개 원문 · 참고용");
 const body=node("textarea","");body.rows=5;body.maxLength=2000;body.required=true;body.setAttribute("aria-label","공개용 개발 기록");body.placeholder="외부에 공개해도 되는 내용만 작성하세요.";
 const preview=node("div","subpanel public-draft-preview",node("strong","","공개될 내용 미리보기"),node("p","note-body","아직 내용이 없습니다."));
 const status=node("div",""),confirm=node("input","");confirm.type="checkbox";confirm.required=true;
 const copy=node("button","button secondary","선택한 문장만 복사");copy.type="button";copy.disabled=sensitive;const prohibited=v=>/https?:\/\/|www\.|(?:api[ _-]?key|password|secret|token)\s*[:=]|-----BEGIN|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(v);
 copy.addEventListener("click",()=>{const selected=source.value.slice(source.selectionStart,source.selectionEnd);if(!selected.trim()||prohibited(selected)){status.replaceChildren(toast("문장 일부를 직접 선택하세요. 외부 주소·인증정보·이메일은 복사하지 않습니다."));return;}body.value=(body.value+(body.value?"\n":"")+selected).slice(0,2000);body.dispatchEvent(new Event("input"));});
 const draw=()=>{confirm.checked=false;preview.replaceChildren(node("strong","","공개될 내용 미리보기"),node("p","note-body",body.value.trim()||"아직 내용이 없습니다."));};body.addEventListener("input",draw);
 const send=node("button","button","검토한 내용만 공개 게시");send.type="submit";const f=node("form","stack",node("label","field",node("span","","공개용 개발 기록"),body),preview,node("label","row fast-checkbox",confirm,"이 내용만 공개됨을 확인했고 개인정보·비밀정보가 없습니다."),status,send);let op=null;
 f.addEventListener("submit",async ev=>{ev.preventDefault();if(send.disabled||!confirm.checked||!body.value.trim())return;const publicBody=body.value.trim();if(prohibited(publicBody)){status.replaceChildren(toast("외부 링크·이메일·인증정보로 보이는 내용은 제거하고 다시 검토하세요."));return;}if(!op||op.body!==publicBody)op={body:publicBody,id:crypto.randomUUID()};send.disabled=true;try{const ctx=await fetch("/api/community/context",{cache:"no-store",credentials:"same-origin"});if(!ctx.ok)throw Error("profile");const data=await ctx.json();const ownProject=list(data.owned_projects||data.projects||data.own_projects).find(p=>(p.project_id||p.id)===project.id);if(data.profile?.enabled!==true||!(ownProject?.enabled===true||ownProject?.community_enabled===true)){status.replaceChildren(toast("먼저 커뮤니티 공개 프로필과 이 프로젝트의 공개 설정을 선택해야 합니다."),button("/community#settings","공개 설정 열기",true));return;}
 const response=await fetch("/api/community/publish-update",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({projectId:project.id,updateType:kind,stage:Object.hasOwn(lifecycleLabels,project.lifecycle_status)&&["idea","building","testing","beta","operating","paused","ended"].includes(project.lifecycle_status)?project.lifecycle_status:"",body:publicBody,requestId:op.id})});const result=await response.json().catch(()=>({}));if(!response.ok||result.ok===false)throw Error("publish");
 status.replaceChildren(toast("공개 기록을 게시했습니다. 개인 원문은 변경하지 않았습니다.","success"),button("/community#project/"+project.id,"공개 프로젝트 보기",true));body.value="";draw();op=null;
 }catch{status.replaceChildren(toast("공개하지 못했습니다. 작성 내용은 보존됩니다. 다시 시도해 주세요."));}finally{send.disabled=false;}});
 content.append(node("p","muted","개인 원문은 전송하지 않습니다. 공개할 문장만 선택·편집한 뒤 마지막 확인을 눌러 게시하세요."),sensitive?node("p","muted","민감 기록이므로 원문을 복사하지 않습니다. 공개 가능한 내용만 새로 작성하세요."):node("div","stack",source,copy),f);
 return detail;
}
function confirmArchive(action,route,values,labelText,copy){return expand(labelText,formAction(action,route,[...Object.entries(values).map(([k,v])=>hidden(k,v)),confirmField("archive",copy)],"보관 확인",{secondary:true}));}
function accountServices(data){
 const requests=list(data.accountRequests),categoryLabels={help:"도움 요청",privacy:"개인정보 문의","account-deletion":"계정 삭제 요청"};
 return surface("Account","계정 및 문의","이곳에서 서비스·개인정보 문의 또는 계정 삭제를 요청할 수 있습니다. 삭제 요청은 즉시 삭제를 실행하지 않습니다.",null,
  requests.length?node("ul","compact-list",requests.map(r=>node("li","compact-item",node("div","row",node("strong","",label(categoryLabels,r.category)),badge(label({received:"접수됨",pending:"접수 대기",reviewing:"검토 중",completed:"완료",closed:"종료"},r.status))),meta(date(r.created_at))))):null,
  ...Object.entries(categoryLabels).map(([category,title])=>expand(title,formAction("submitAccountServiceRequestAction",{page:"dashboard"},[hidden("category",category),field("body","요청 내용","",{rows:4,max:2000,required:true}),category==="account-deletion"?confirmField("request","계정 삭제 요청을 제출합니다. 즉시 삭제되지 않습니다."):null],"요청 보내기",{secondary:true}))));
}
function dashboard(data) {
  const projects=list(data.projects).filter(p=>id(p.id)), recent=list(data.recentDecisions);
  const latest=projects[0], pending=count(data.reviewCount);
  const byProject=new Map();for(const d of recent)if(!byProject.has(d.project_id))byProject.set(d.project_id,d);
  const projectRows=projects.length?node("div","simple-project-list",projects.map(p=>{
    const decision=byProject.get(p.id);
    return link("simple-project-row",routeHref("project",p.id),node("span","simple-project-icon",Array.from(text(p.title).trim())[0]||"P"),node("div","simple-project-main",node("strong","",p.title),node("span","simple-project-desc",text(p.one_line_description)||"설명 없음"),decision&&node("span","simple-project-recent","최근 결정 · "+text(decision.title))),node("div","simple-project-meta",badge(label(lifecycleLabels,p.lifecycle_status),"primary"),node("span","",label(visibilityLabels,p.visibility_status)),muted("→")));
  })):empty("아직 프로젝트가 없습니다.","첫 프로젝트를 만들고 기록을 시작하세요.",button(routeHref("projects"),"프로젝트 만들기"));
  const capture=latest?expand("＋ 지금 있었던 일 빠르게 기록",formAction("captureFromDashboardAction",{},[selectField("projectId","프로젝트",projects.map(p=>[p.id,p.title]),latest.id),field("body","기록할 내용","",{rows:4,max:10000,required:true,placeholder:"오늘 한 일, 발견한 문제, 새로 결정한 내용을 남기세요."})],"기록 저장")):null;
  return node("div","page-stack simple-workspace",
    node("header","simple-page-head",node("div","",node("p","simple-kicker","개인 작업공간"),node("h1","","내 작업"),node("p","","만들고 있는 프로젝트와 다음에 할 일을 한곳에서 확인하세요.")),button(routeHref("projects"),"＋ 새 프로젝트")),
    optionalStatus({query:parseRoute()?.query}),
    node("section","simple-focus",node("div","",node("p","simple-kicker","다음 할 일"),node("h2","",!latest?"첫 프로젝트를 시작해 보세요.":pending?pending+"개의 기록을 정리할 차례입니다.":"이어서 진행할 프로젝트를 선택하세요."),node("p","",!latest?"프로젝트 이름만 정하면 시작할 수 있습니다.":pending?"각 프로젝트의 검토하기에서 확인할 기록을 마무리할 수 있습니다.":"최근 프로젝트의 진행과 다음 확인 내용을 한눈에 볼 수 있습니다.")),button(routeHref(latest&&!pending?"project":"projects",latest&&!pending?latest.id:undefined),latest&&!pending?latest.title+" 열기":!latest?"프로젝트 만들기":"프로젝트 확인",false)),
    node("section","simple-section",node("div","simple-section-head",node("h2","","내 프로젝트"),node("span","muted",projects.length+"개")),projectRows),
    discussionReviewEnabled&&discussionDiscovery(data),capture,
    node("section","simple-section",node("div","simple-section-head",node("h2","","최근 결정"),node("span","muted","전체 "+count(data.approvedCount)+"개")),recent.length?node("ul","simple-history",recent.map(d=>node("li","",link("",routeHref("decisions",d.project_id),node("strong","",d.title),node("span","muted",projects.find(p=>p.id===d.project_id)?.title||"프로젝트")),node("time","",date(d.approved_at))))):empty("아직 결정 기록이 없습니다.","진행하며 중요한 결정을 남겨 보세요.")),
    expand("계정 및 문의",accountServices(data)));
}

function projects(data) {
  const rows=list(data.projects),archived=list(data.archivedProjects);
  return node("div","page-stack",pageHeader("","전체 프로젝트","진행 중인 프로젝트를 관리하고 새 프로젝트를 시작하세요.",button(routeHref("dashboard"),"내 작업",true)),optionalStatus({query:parseRoute()?.query}),
    node("div","projects-layout",surface("Project index","내 프로젝트","최근 변경 순으로 표시됩니다.",badge(rows.length+" projects","primary"),projectItems(rows)),
      surface("New project","이름만 정하고 시작하세요","생성 직후 Capture로 이동합니다. 프로젝트 설명은 필요할 때만 짧게 남기면 됩니다.",null,formAction("createProjectAction",{},[field("title","프로젝트 이름","",{max:120,required:true}),field("description","한 줄 설명 · 선택","",{rows:4,max:280})],"만들고 Capture 시작"))),archived.length?surface("Archive","보관한 프로젝트","복원한 프로젝트는 비공개 상태로 돌아옵니다.",badge(archived.length),node("ul","compact-list",archived.map(p=>node("li","compact-item",node("strong","",p.title),node("p","muted",p.one_line_description),meta(date(p.archived_at)),miniForm("restoreArchivedProjectAction",{page:"projects"},{projectId:p.id},"비공개로 복원"))))):null);
}

function firstDecisionActivation(project,activation){
 if(!activation||activation.approvedCount!==0)return null;
 const hasCapture=activation.hasCapture===true,reviewCount=count(activation.reviewCount),ready=reviewCount>0;
 const step=(index,title,copy,state)=>node("div","fast-activation-step "+state,node("span","fast-activation-index",index),node("div","",node("strong","",title),node("span","",copy)));
 const section=node("section","fast-activation-card",sectionHead("First decision","첫 판단 기록까지",ready?"판단 후보가 준비되었습니다. Builder가 확인하고 기록하면 첫 Decision이 완성됩니다.":hasCapture?"첫 Capture는 저장되었습니다. 직접 판단 기록 또는 AI 판단 후보를 Review에서 확인할 수 있습니다.":"프로젝트 설명을 더 작성할 필요 없습니다. 만드는 과정에서 생긴 중요한 일을 그대로 남겨 첫 Decision을 시작하세요.",ready?badge("Review "+reviewCount,"review"):badge("시작하기","primary")),
  node("div","fast-activation-steps",step(1,"Capture",hasCapture?"첫 기록 저장됨":"무슨 일이 있었는지 적기",hasCapture?"complete":"active"),step(2,"Review",ready?"판단 후보 확인 필요":"기록을 검토하고 직접 작성 가능",ready?"active":"waiting"),step(3,"Decision","Builder가 공식 판단으로 확정","waiting")),
  node("div","fast-activation-action",button(routeHref(ready||hasCapture?"review":"workspace",project.id),ready?"판단 후보 확인하기":hasCapture?"기록 검토 또는 직접 작성":"첫 Capture 남기기"),node("span","muted","첫 Decision이 생기면 이 가이드는 자동으로 사라집니다.")));
 section.setAttribute("aria-label","첫 Decision 진행 상태");return section;
}
function projectHeader(project,route,activation) {
  const tabs=[["한눈에 보기","project"],["기록하기","workspace"],["검토하기","review"],["결정 기록","decisions"],...(discussionReviewEnabled?[["논의","discussion"]]:[]),["근거 자료","evidence"],["피드백","feedback"],["피드백 결과","outcomes"],["외부 연결","integrations"]].map(([title,page])=>[title,routeHref(page,project.id),page]);
  const links=tabs.map(([title,href,page])=>navLink("",title,href,page===route.page,"project-tab"));const extra=node("details","simple-more-tabs",node("summary","","더보기"),node("div","simple-more-menu",links.slice(discussionReviewEnabled?5:4)));if(tabs.slice(discussionReviewEnabled?5:4).some(t=>t[2]===route.page))extra.open=true;const nav=node("nav","project-tabs simple-tabs",links.slice(0,discussionReviewEnabled?5:4),extra);
  nav.setAttribute("aria-label","Project sections");
  const publicHref=project.visibility_status==="public"&&typeof project.public_slug==="string"&&slugOk(project.public_slug)?"/p/"+encodeURIComponent(project.public_slug):null;
  return [node("header","project-header",node("div","",node("p","eyebrow","내 프로젝트"),node("h1","",project.title),node("p","project-description",text(project.one_line_description)||"설명 없음"),node("div","project-meta",badge(label(lifecycleLabels,project.lifecycle_status),"primary"),badge(label(visibilityLabels,project.visibility_status)))),
    publicHref&&node("div","header-actions",button(publicHash("public",project.public_slug),"Public Map ↗",true))),nav,firstDecisionActivation(project,activation)];
}
function decisionCard(card,compact=false) {
  const detail=(name,value)=>value?node("div","detail-block",node("span","detail-label",name),node("p","detail-value",value)):null;
  const details=!compact?styled(node("div","page-stack",
    card.evidence||card.decision?node("div","detail-grid",detail("근거",card.evidence),detail("판단",card.decision)):null,
    detail("변경",card.change_content),detail("다음 확인",card.next_check)),"fast-details-gap"):null;
  return node("article","decision-card",node("div","decision-card-content",
    node("div","row",styled(node("div","row",badge("Approved","success"),badge(label(cardTypeLabels,card.card_type)),card.importance==="major_turning_point"&&badge("주요 전환점","review")),"fast-row-start"),date(card.approved_at)&&node("time","muted",date(card.approved_at))),
    node("h3","",card.title),node("p","decision-summary",card.structured_summary),details,
    node("footer","decision-footer",node("span","","공식 Decision Record"),node("span","",card.visibility_status))));
}
function currentDirection(latest,projectId,overview) {
  const current=direction(latest);
  return node("section","hero-card",node("p","section-kicker","Current direction"),current?
    [node("h2","",current),node("div","hero-meta",badge("공식 Decision에서 파생","success"),date(latest.approved_at)&&muted("마지막 판단 "+date(latest.approved_at))),
      styled(node("p","",overview?"별도 상태값을 입력하지 않고 가장 최근 승인 Decision의 변경·판단·요약을 기준으로 표시합니다.":"가장 최근 승인 Decision의 변경·판단·요약을 기준으로 현재 방향을 보여줍니다."),"fast-no-bottom")]:
    empty("아직 공식 Current Direction이 없습니다.","중요한 판단을 Capture하고 Decision으로 확정하면 현재 방향이 자동으로 나타납니다.",button(routeHref("workspace",projectId),"첫 Capture 남기기")));
}
const decisionMeta = card => meta(label(cardTypeLabels,card.card_type),date(card.approved_at));
function pointList(points,limit=Infinity,callback) {
  if(!points.length)return empty("아직 주요 전환점이 없습니다.","프로젝트 방향을 크게 바꾼 판단만 선택적으로 표시합니다.");
  return node("ul","compact-list",points.slice(0,limit).map(card=>{
    const inside=node("div","",node("p","",card.title),decisionMeta(card));
    if(callback&&id(card.id)){const a=link("","#decision-"+card.id,inside);a.addEventListener("click",event=>{event.preventDefault();callback(card.id);});return node("li","compact-item",a);}
    return node("li","compact-item",inside);
  }));
}
function overview(data,route) {
  const project=data.project,latest=data.latestDecision||null,points=list(data.majorTurningPointCards),timeline=list(data.timelineCards),current=direction(latest),pending=count(data.reviewCount);
  const next=text(latest?.next_check).trim();
  const history=timeline.length?node("ul","simple-history",timeline.slice().reverse().map(card=>node("li","",link("",routeHref("decisions",project.id),node("strong","",card.title),node("span","muted",label(cardTypeLabels,card.card_type))),node("time","",date(card.approved_at))))):empty("아직 결정 기록이 없습니다.","기록하기에서 첫 기록을 남겨 보세요.");
  return node("div","page-stack simple-workspace",
    projectHeader(project,route,null),optionalStatus(route),
    node("section","simple-focus",node("div","",node("p","simple-kicker","다음 할 일"),node("h2","",pending?pending+"개의 기록 정리하기":next?"다음 확인할 내용":"오늘 작업을 기록하세요."),node("p","",pending?"정리할 초안을 확인하고 결정 기록으로 마무리하세요.":next||"새로 작업한 내용이나 발견한 문제를 기록해 두세요.")),button(routeHref(pending?"review":"workspace",project.id),pending?"검토하기":"기록하기")),
    node("section","simple-section",node("div","simple-section-head",node("h2","","현재 진행"),badge(label(lifecycleLabels,project.lifecycle_status),"primary")),node("p","simple-current",current||"아직 확정한 진행 방향이 없습니다."),latest&&node("div","simple-project-recent",node("strong","","최근 결정 · "+text(latest.title)),node("span","muted",date(latest.approved_at))),node("div","simple-actions",button(routeHref("workspace",project.id),"작업 기록",true),button(routeHref("decisions",project.id),"결정 기록",true),discussionReviewEnabled&&button(routeHref("discussion",project.id),"함께 논의",true))),
    node("section","simple-section",node("div","simple-section-head",node("h2","","진행 기록"),button(routeHref("decisions",project.id),"전체 보기",true)),history),
    expand("상세 정보 · 근거와 주요 전환점",latest?decisionCard(latest):null,points.length?pointList(points):null,data.problem?node("div","detail-block",node("strong","","현재 해결할 문제"),node("p","detail-value",data.problem.current_text)):null,button(routeHref("evidence",project.id),"근거 자료",true)),
    expand("프로젝트 설정",formAction("updateProjectDetailsAction",route,[field("title","프로젝트 이름",project.title,{max:120,required:true}),field("description","한 줄 설명",project.one_line_description,{rows:3,max:280}),selectField("lifecycleStatus","진행 상태",Object.entries(lifecycleLabels).filter(([k])=>["idea","building","testing","beta","operating","paused","ended"].includes(k)),project.lifecycle_status)],"저장"),
      button(routeHref("decisions",project.id),"공개 범위 설정",true),confirmArchive("archiveProjectAction",route,{},"프로젝트 보관","프로젝트가 비공개로 전환됩니다. 목록에서 다시 복원할 수 있습니다.")));
}

const discussionKinds=Object.freeze({question:"질문",task:"할 일",feedback:"피드백"});
const discussionStatuses=Object.freeze({open:"진행 중",resolved:"해결됨"});
const discussionRoles=Object.freeze({owner:"프로젝트 소유자",reader:"열람",contributor:"작성 및 참여",pending:"초대 대기"});
const discussionMemberships=Object.freeze({pending:"응답 대기",active:"참여 중",declined:"초대 거절",revoked:"참여 종료"});
const discussionKindOptions=Object.entries(discussionKinds),discussionStatusOptions=Object.entries(discussionStatuses);
const discussionMemberPanelOpen=new Set();
function discussionConfirm(copy){const box=node("input","");box.type="checkbox";box.required=true;return node("label","row fast-checkbox",box,node("span","",copy));}
function discussionDiscovery(data){
 const rows=list(data.discussionProjects).map(p=>({...p,id:id(p.project_id)||id(p.id)})).filter(p=>p.id&&["active","pending"].includes(p.status)&&p.role!=="owner");
 if(!rows.length)return null;
 return node("section","simple-section discussion-discovery",node("div","simple-section-head",node("h2","","함께하는 프로젝트"),muted(rows.length+"개")),node("ul","simple-history",rows.map(p=>node("li","",link("",routeHref("discussion",p.id),node("strong","",p.title),muted(p.status==="pending"?"새 초대 · 참여 범위 확인":p.archived?"보관된 논의":label(discussionRoles,p.role))),badge(p.status==="pending"?"초대 확인":"논의 열기",p.status==="pending"?"primary":"neutral")))));
}
function discussionMemberShell(data,content){
 // Never emit links to owner-only project routes for a discussion member or invitee.
 const name=text(data.builderName)||"참여자";
 return node("div","app-shell",node("aside","sidebar",link("brand","#dashboard",node("span","brand-mark","BM"),"BuildMap"),node("nav","nav-group",navLink("⌂","내 작업","#dashboard"),navLink("▤","전체 프로젝트","#projects")),node("div","sidebar-footer",node("div","builder-chip",node("span","builder-avatar",Array.from(name)[0]||"B"),node("div","builder-copy",node("strong","",name),node("small","","논의 참여자"))),miniForm("signOutAction",{},{},"로그아웃",true))),node("main","app-main",node("div","app-content",content)));
}
function discussion(data,route){
 const d=data.discussion&&typeof data.discussion==="object"?data.discussion:null;
 if(!d)return statusView("논의를 불러올 수 없습니다.","참여할 권한이 있는 프로젝트인지 확인해 주세요.",button("#dashboard","내 작업으로",true));
 const project=data.project,owner=d.role==="owner",manage=owner&&d.canManage===true,write=d.canWrite===true&&(owner||d.role==="contributor"),archived=d.archived===true||project.archived===true||Boolean(project.archived_at),members=list(d.members).filter(m=>id(m.builder_id)),threads=list(d.threads).filter(t=>id(t.id)&&Object.hasOwn(discussionStatuses,t.status)),invitation=d.invitation;
 const roleText=label(discussionRoles,d.role),viewerId=id(d.viewerId)||id(d.builderId);route={...route,discussionViewer:viewerId};
 const memberHeader=node("header","project-header",node("div","",node("p","eyebrow","함께하는 프로젝트"),node("h1","",project.title),node("p","project-description","이 프로젝트에서 초대받은 논의만 확인할 수 있습니다."),node("div","project-meta",badge(roleText,"primary"),archived&&badge("보관된 논의"))),button("#dashboard","내 작업으로",true));
 const header=owner?projectHeader(project,route,null):memberHeader;
 if(invitation?.status==="pending"||d.role==="pending"){
  const inviteRole=label(discussionRoles,invitation?.role||"reader");
  return node("div","page-stack simple-workspace discussion-page",memberHeader,optionalStatus(route),
   node("section","simple-focus",node("div","",node("p","simple-kicker","참여 여부 확인"),node("h2","","프로젝트 논의에 초대받았습니다."),node("p","","초대된 권한: "+inviteRole+". 수락하면 이 프로젝트의 기존 논의와 앞으로 작성될 논의를 확인할 수 있습니다. 개인 기록, 결정 원문, 외부 연결 또는 운영 코드는 공유되지 않습니다."))),
   node("section","simple-section",node("div","simple-section-head",node("h2","","초대에 응답하기")),node("div","discussion-inline-actions",miniForm("discussionRespondAction",route,{accept:"true"},"참여 수락",false),formAction("discussionRespondAction",route,[hidden("accept","false")],"참여하지 않기",{secondary:true,cls:"fast-inline-form",returnToDashboard:true}))));
 }
 if(!["owner","reader","contributor"].includes(d.role))return statusView("논의에 접근할 수 없습니다.","초대를 수락했는지 확인해 주세요.",button("#dashboard","내 작업으로",true));
 const assignmentOptions=[["","담당자 미지정"],...members.filter(m=>m.status==="active"||m.role==="owner").map(m=>[m.builder_id,m.display_name||"참여자"])];
 const referenceChoices=(key,title)=>[["","연결하지 않음"],...list(d.references?.[key]).filter(x=>id(x.id)).map(x=>[x.id,text(x.title)||title])];
 const chosenThread=id(route.query?.get("thread"));
 const chosenReference=(key,ref)=>list(d.references?.[key]).find(x=>x.id===ref);
 const openThreads=threads.filter(t=>t.status==="open"),resolvedThreads=threads.filter(t=>t.status==="resolved");
 const candidates=list(d.inviteCandidates).filter(c=>id(c.builder_id)&&!members.some(m=>m.builder_id===c.builder_id&&["active","pending"].includes(m.status)));
 const membership=members.length?node("ul","discussion-members",members.map(m=>node("li","",node("div","",node("strong","",m.display_name||"참여자"),meta(label(discussionRoles,m.role),label(discussionMemberships,m.status))),owner&&m.role!=="owner"&&["active","pending"].includes(m.status)?expand(m.status==="pending"?"초대 취소":"참여 종료",formAction("discussionRevokeAction",route,[hidden("builderId",m.builder_id),discussionConfirm("이 사용자는 이전·이후 논의에 더 이상 접근할 수 없습니다. 작성된 논의와 댓글은 팀의 기록으로 남습니다.")],m.status==="pending"?"초대 취소 확인":"참여 종료 확인",{secondary:true})):null))):empty("함께하는 사람이 아직 없습니다.","협업 제안을 수락한 사람에게 논의 참여를 초대할 수 있습니다.");
 const invitationForm=manage&&candidates.length?formAction("discussionInviteAction",route,[selectField("builderId","참여할 사람",candidates.map(c=>[c.builder_id,c.display_name||"참여 후보"])),selectField("role","허용 범위",[["reader","열람만"],["contributor","열람 및 논의 작성"]],"reader"),node("p","muted","수락할 때까지 논의 내용은 보이지 않습니다. 수락 후에도 개인 기록·결정·외부 연동 정보에는 접근할 수 없습니다.")],"논의 초대 보내기"):manage?node("p","muted","초대할 사람은 커뮤니티에서 서로 수락한 협업 제안이 있는 사람입니다."):null;
 const newForm=write&&!archived?expand("＋ 새 논의 열기",formAction("discussionCreateAction",route,[field("title","제목","",{max:160,required:true,placeholder:"예: 첫 사용자의 가입 흐름 점검"}),selectField("kind","종류",discussionKindOptions,"question"),field("body","논의할 내용","",{rows:4,max:4000,required:true,placeholder:"함께 결정하거나 확인하고 싶은 내용을 적으세요."}),manage?selectField("assigneeId","담당자",assignmentOptions,""):viewerId?selectField("assigneeId","담당자",[["","담당자 미지정"],[viewerId,"나에게 맡기기"]],""):hidden("assigneeId",""),owner?expand("개인 기록 또는 결정 연결 · 나만 열람",node("div","form-grid-2",selectField("decisionId","결정 기록",referenceChoices("decisions","결정"),""),selectField("noteId","개인 기록",referenceChoices("notes","기록"),"")),node("p","muted","이 연결의 제목, 원문, 주소는 다른 참여자에게 공개되지 않습니다.")):null],"논의 등록")):null;
 const commentForm=(thread,parent)=>formAction("discussionCommentAction",route,[hidden("threadId",thread.id),hidden("parentId",parent||""),field("body",parent?"답글":"의견 남기기","",{rows:3,max:2000,required:true,placeholder:"무엇을 확인했는지, 어떤 의견인지 기록하세요."})],parent?"답글 등록":"댓글 등록",{secondary:Boolean(parent)});
 function commentView(c,t,depth,seen){
  if(!id(c.id)||seen.has(c.id))return null;seen.add(c.id);
  const kids=list(t.comments).filter(x=>x.parent_id===c.id);
  const item=node("li","discussion-comment",node("div","discussion-comment-head",node("strong","",c.author_name||"참여자"),muted(date(c.created_at))),node("p","discussion-copy",c.body));
  if(t.canComment===true&&write&&!archived&&t.status==="open"&&depth<3)item.append(expand("답글 달기",commentForm(t,c.id)));
  if(kids.length&&depth<3)item.append(node("ul","discussion-replies",kids.map(k=>commentView(k,t,depth+1,seen))));
  return item;
 }
 function threadView(t){
  const comments=list(t.comments),seen=new Set(),roots=comments.filter(c=>!id(c.parent_id)||!comments.some(x=>x.id===c.parent_id));
  const detail=node("details","discussion-thread"),summary=node("summary","discussion-thread-summary",node("div","discussion-thread-title",node("div","discussion-thread-badges",badge(label(discussionKinds,t.kind)),badge(label(discussionStatuses,t.status),t.status==="resolved"?"success":"primary")),node("h3","",t.title),meta(t.author_name||"참여자",date(t.created_at))),node("div","discussion-thread-meta",node("span","",t.assignee_name?"담당 · "+t.assignee_name:"담당자 미지정"),node("span","","댓글 "+comments.length+"개"),node("span","discussion-chevron","›")));
  detail.id="thread-"+t.id;detail.open=chosenThread===t.id;detail.append(summary);
  const ownerLinks=owner&&(id(t.decision_id)||id(t.note_id))?node("div","discussion-reference",node("strong","","나만 보는 연결 기록"),id(t.decision_id)&&button(routeHref("decisions",project.id)+"?decision="+encodeURIComponent(t.decision_id),chosenReference("decisions",t.decision_id)?.title||"연결된 결정 보기",true),id(t.note_id)&&button(routeHref("workspace",project.id)+"?note="+encodeURIComponent(t.note_id),chosenReference("notes",t.note_id)?.title||"연결된 기록 보기",true)):null;
  const statusControls=!archived&&write&&(t.canManageStatus===true||t.canAssign===true)?expand("담당자 및 상태 변경",formAction("discussionStatusAction",route,[hidden("threadId",t.id),node("div","form-grid-2",t.canManageStatus===true?selectField("status","상태",discussionStatusOptions,t.status):hidden("status",t.status),t.canAssign===true?selectField("assigneeId","담당자",assignmentOptions,id(t.assignee_id)||""):hidden("assigneeId",id(t.assignee_id)||""))],"변경 저장",{secondary:true})):null;
  const replyList=node("ul","discussion-comments",roots.map(c=>commentView(c,t,0,seen)));
  for(const c of comments)if(!seen.has(c.id))replyList.append(commentView(c,t,3,seen)||document.createTextNode(""));
  detail.append(node("div","discussion-thread-body",node("p","discussion-copy",t.body),ownerLinks,statusControls,node("div","discussion-divider"),node("h4","","의견·답글"),comments.length?replyList:node("p","muted","아직 의견이 없습니다."),t.canComment===true&&write&&!archived&&t.status==="open"?commentForm(t,null):t.status==="resolved"?node("p","muted","해결된 논의입니다. 의견과 결정의 이력은 계속 남습니다."):null));
  detail.addEventListener("toggle",()=>{if(!detail.isConnected)return;const u=new URL(location.href),base=routeHref("discussion",project.id),hash=base+"?thread="+encodeURIComponent(t.id);if(!detail.open){if(location.hash===hash)history.replaceState(history.state,"",u.pathname+u.search+base);return;}for(const other of document.querySelectorAll(".discussion-thread[open]"))if(other!==detail)other.open=false;if(location.hash!==hash)history.replaceState(history.state,"",u.pathname+u.search+hash);});
  return detail;
 }
 const activeSection=node("section","simple-section discussion-section",node("div","simple-section-head",node("h2","","진행 중인 논의"),muted(openThreads.length+"개")),openThreads.length?node("div","discussion-thread-list",openThreads.map(threadView)):empty("열려 있는 논의가 없습니다.","질문, 할 일, 피드백처럼 주제를 하나씩 나누어 논의할 수 있습니다."));
 const resolvedSection=node("section","simple-section discussion-section",node("div","simple-section-head",node("h2","","해결된 논의"),muted(resolvedThreads.length+"개")),resolvedThreads.length?node("div","discussion-thread-list",resolvedThreads.map(threadView)):node("p","muted","해결된 주제는 이곳으로 이동하며 기록과 의견이 유지됩니다."));
 const memberPanel=expand("함께하는 사람 · "+members.filter(m=>m.status==="active"||m.role==="owner").length+"명",membership,invitationForm);
 const memberPanelKey=project.id+":"+(viewerId||d.role);memberPanel.open=discussionMemberPanelOpen.has(memberPanelKey);memberPanel.addEventListener("toggle",()=>{if(!memberPanel.isConnected)return;if(memberPanel.open)discussionMemberPanelOpen.add(memberPanelKey);else discussionMemberPanelOpen.delete(memberPanelKey);});
 return node("div","page-stack simple-workspace discussion-page",header,optionalStatus(route),
  node("section","simple-focus discussion-intro",node("div","",node("p","simple-kicker","프로젝트 구성원만 볼 수 있는 공간"),node("h2","","함께 논의"),node("p","",archived?"보관된 프로젝트입니다. 기존 논의 이력은 열람할 수 있지만 새 작성과 수정은 잠겨 있습니다.":"주제마다 질문과 할 일, 피드백을 기록하고 결론을 남깁니다. 개인 작업공간의 원문이나 외부 자료는 공유하지 않습니다.")),badge(archived?"읽기 전용":roleText,"primary")),
  newForm,activeSection,resolvedSection,memberPanel,!owner&&viewerId?expand("논의에서 나가기",formAction("discussionRevokeAction",route,[hidden("builderId",viewerId),discussionConfirm("이 논의의 기존·이후 기록을 더 이상 볼 수 없습니다. 내가 남긴 논의와 댓글은 팀 이력으로 남습니다.")],"참여 종료 확인",{secondary:true,returnToDashboard:true})):null);
}

function decisions(data,route) {
  const project=data.project,rows=list(data.decisions),latest=rows.at(-1)||null,points=rows.filter(card=>card.importance==="major_turning_point"),current=direction(latest);
  const published=rows.filter(card=>card.visibility_status==="published"&&card.sensitivity_status==="normal"),sensitive=rows.filter(card=>card.sensitivity_status==="sensitive"),isPublic=project.visibility_status==="public";
  const publicHref=isPublic&&typeof project.public_slug==="string"&&slugOk(project.public_slug)?"/p/"+encodeURIComponent(project.public_slug):null;
  const publication=surface("Publication","Public Project Map","프로젝트 공개 여부와 외부에 보여줄 공식 Decision을 Builder가 직접 선택합니다. 공개 화면에는 승인됨 + 공개됨 + 민감 정보 없음 Decision만 나타납니다.",
    node("div","header-actions",badge(isPublic?"Project public":"Project private",isPublic?"success":"neutral"),badge(published.length+" public decisions","primary"),sensitive.length>0&&badge(sensitive.length+" sensitive","danger")),
    node("div","subpanel",node("div","row",node("div","",node("strong","",isPublic?"현재 외부에서 읽을 수 있습니다.":"현재 Builder에게만 보입니다."),node("p","muted","Builder가 공개 또는 비공개 상태를 선택합니다.")),node("div","header-actions",publicHref&&button(publicHash("public",project.public_slug),"Public Map 열기 ↗",true),miniForm(isPublic?"unpublishProjectAction":"publishProjectAction",route,{},isPublic?"프로젝트 비공개":"Public Map 공개",!isPublic)))),
    rows.length?styled(node("div","stack",node("div","",node("strong","","Decision 공개 상태"),node("p","section-help","공식 기록의 공개 상태와 민감도를 확인합니다.")),node("ul","compact-list",rows.map(card=>node("li","compact-item",node("p","",card.title),node("div","metadata-row",label(cardTypeLabels,card.card_type),date(card.approved_at),card.sensitivity_status==="sensitive"?badge("Sensitive · hidden","danger"):card.visibility_status==="published"?badge("Public","success"):card.visibility_status==="publishable"?badge("Publishable","primary"):badge("Internal")),node("div","header-actions",card.sensitivity_status!=="sensitive"&&miniForm(card.visibility_status==="published"?"hideDecisionAction":"publishDecisionAction",route,{changeCardId:card.id},card.visibility_status==="published"?"공개에서 내리기":"Public Map에 공개"),miniForm(card.sensitivity_status==="sensitive"?"markDecisionNormalAction":"markDecisionSensitiveAction",route,{changeCardId:card.id},card.sensitivity_status==="sensitive"?"민감 해제":"민감 처리")))))),"fast-publications-gap"):null);
  const cards=rows.length?styled(node("div","timeline",rows.map((card,index)=>{
    const item=node("div","timeline-item",styled(node("div","metadata-row","Decision "+(index+1)+" / "+rows.length,card.visibility_status==="published"&&card.sensitivity_status==="normal"?badge("Public","success"):card.sensitivity_status==="sensitive"?badge("Sensitive","danger"):badge("Internal")),"fast-card-meta"),decisionCard(card),publicUpdateDraft(project,[card.title,card.structured_summary].filter(Boolean).join("\n"),"decision",card.sensitivity_status==="sensitive"),card.revision_of_change_card_id?node("p","muted","기존 Decision의 수정 기록 · 원본 유지"):null,expand("새 수정 초안 만들기",node("p","muted","승인된 원본은 변경되지 않으며 새로운 비공개 초안을 만듭니다."),miniForm("createDecisionRevisionAction",route,{changeCardId:card.id},"수정 초안 만들기")));
    if(id(card.id))item.id="decision-"+card.id;
    return item;
  }),current&&node("div","timeline-item",node("time","","현재"),node("strong","","Current direction"),node("p","",current))),"fast-timeline-gap"):null;
  const history=rows.length?[currentDirection(latest,project.id,false),node("div","overview-grid",surface("Decision timeline","How this project got here","첫 공식 판단부터 현재 방향까지 하나의 연속된 변화 흐름으로 읽습니다.",null,cards),
    styled(node("div","page-stack",surface("Major turning points","큰 방향 전환만 빠르게 보기","전체 기록을 읽기 전에 프로젝트의 큰 변곡점부터 훑을 수 있습니다.",badge(points.length,"review"),pointList(points,Infinity,cardId=>document.getElementById("decision-"+cardId)?.scrollIntoView({behavior:"smooth",block:"start"}))),
      surface("Latest decision","현재 방향을 만든 마지막 판단","",null,decisionCard(latest,true))),"fast-side-gap"))]:
    empty("아직 공식 판단이 없습니다.","Review에서 판단 후보를 확인하고 기록하면 프로젝트의 Decision History가 여기서 시작됩니다.",button(routeHref("review",project.id),"Review 열기"));
  return node("div","page-stack",projectHeader(project,route,data.activation),rowHead("Project map","왜 지금 이렇게 되었는가","공식 Decision을 오래된 순서부터 현재 방향까지 이어서 읽습니다. 큰 방향 전환은 주요 전환점으로 따로 표시합니다.",node("div","header-actions",badge(rows.length+" decisions","success"),badge(points.length+" turning points","review"),button(routeHref("review",project.id),"Review",true))),publication,history);
}

const HYPOTHESIS={assumed:"가정",validating:"검증 중",partially_validated:"부분 검증",validated:"검증됨",refuted:"반박됨",held:"보류"};
const FEEDBACK={new:"New",reviewing:"Reviewing",reflected:"Reflected",not_reflected:"Not reflected"};
const slugOk=v=>typeof v==="string"&&/^[a-z0-9가-힣][a-z0-9가-힣_-]{0,200}$/i.test(v);
const decodeSlug=v=>{try{const decoded=decodeURIComponent(v);return slugOk(decoded)?decoded:null}catch{return null}};
const communityReviewEnabled=false; // independent preview gate
const discussionReviewEnabled=false; // isolated collaboration review only
const socialLoginProviders=[]; // release build supplies explicitly verified providers
const safeExternal=v=>{try{const u=new URL(v);return u.protocol==="https:"&&!u.username&&!u.password?u.href:null}catch{return null}};
function providerUrl(provider,value){const raw=safeExternal(value);if(!raw)return null;const u=new URL(raw);const host=u.hostname.toLowerCase();if(provider==="github"&&host==="github.com"&&/^\/[^/]+\/[^/]+(?:\/.*)?$/.test(u.pathname))return raw;if(provider==="notion"&&(host==="notion.so"||host.endsWith(".notion.so")||host==="notion.site"||host.endsWith(".notion.site")))return raw;if(provider==="figma"&&(host==="figma.com"||host==="www.figma.com"))return raw;return null;}
const publicHash=(page,slug)=>"#"+page+"/"+encodeURIComponent(slug);
const decisionHash=(route,cardId)=>route+(id(cardId)?"?decision="+encodeURIComponent(cardId):"");
const projectPage=(page,p)=>routeHref(page,p);
function toast(message,tone="error"){const el=node("div","alert "+tone,message);el.setAttribute("role","status");return el;}
function field(name,title,value="",opts={}){
  const input=node(opts.rows?"textarea":"input","");
  input.name=name;input.value=text(value);
  if(opts.rows)input.rows=opts.rows;else input.type=opts.type||"text";
  if(opts.max)input.maxLength=opts.max;
  if(opts.min)input.minLength=opts.min;
  if(opts.required)input.required=true;
  if(opts.placeholder)input.placeholder=opts.placeholder;
  if(opts.autocomplete)input.autocomplete=opts.autocomplete;
  return node("label","field",node("span","",title),input);
}
function selectField(name,title,options,value){
 const select=node("select","");select.name=name;
 for(const [v,l] of options){const option=node("option","",l);option.value=v;select.append(option);}
 select.value=text(value)||options[0]?.[0]||"";
 return node("label","field",node("span","",title),select);
}
function hidden(name,value){const input=node("input","");input.type="hidden";input.name=name;input.value=text(value);return input;}
function checkbox(name,title){const input=node("input","");input.type="checkbox";input.name=name;return node("label","row fast-checkbox",input,node("span","",title));}
function submit(title,secondary=false,action){const b=node("button","button"+(secondary?" secondary":""),title);b.type="submit";if(action)b.dataset.action=action;return b;}
function navigationTarget(raw){
 if(typeof raw!=="string"||!raw.startsWith("/")||raw.startsWith("//")||raw.includes("\\"))return null;
 let u;try{u=new URL(raw,location.origin)}catch{return null}
 if(u.origin!==location.origin)return null;
 const pathname=u.pathname, q=u.search;
 if(pathname==="/dashboard"||pathname==="/projects")return "/fast#"+pathname.slice(1)+q;
 if(pathname==="/login")return "/fast#login"+q;
 const p=pathname.match(/^\/projects\/([0-9a-f-]+)(?:\/(.*))?$/i);
 if(p&&id(p[1])){
  const segment=p[2]||"", page={"":"project",workspace:"workspace","workspace/review":"review",decisions:"decisions",evidence:"evidence",feedback:"feedback","feedback/outcomes":"outcomes",integrations:"integrations",discussion:"discussion"}[segment];
  if(page)return "/fast#"+page+"/"+p[1]+q;
 }
 const pub=pathname.match(/^\/p\/([^/]+)(\/feedback)?$/i);
 if(pub&&decodeSlug(pub[1]))return "/fast#"+(pub[2]?"public-feedback":"public")+"/"+encodeURIComponent(decodeSlug(pub[1]))+q;
 if(pathname==="/")return "/";
 return pathname+q;
}
function providerRedirect(raw,action){
 if(action==="signInWithProviderAction"){const u=safeExternal(raw);if(!u)return null;const p=new URL(u);return p.origin==="https://fuzwuotlbodlpkwcqygj.supabase.co"&&p.pathname==="/auth/v1/authorize"&&socialLoginProviders.includes(p.searchParams.get("provider"))&&p.searchParams.get("code_challenge_method")?.toLowerCase()==="s256"?u:null;}
 if(!/^begin(?:GitHub|Notion|Figma)ReadConnectionAction$/.test(action))return null;
 const u=safeExternal(raw);if(!u)return null;
 const parsed=new URL(u),hosts={beginGitHubReadConnectionAction:["github.com"],beginNotionReadConnectionAction:["api.notion.com","www.notion.so","notion.so"],beginFigmaReadConnectionAction:["www.figma.com","figma.com"]};
 return hosts[action]?.includes(parsed.hostname)?u:null;
}
// Draft data lives only within this running tab. Never persist passwords or private
// project text to browser storage. Scope forms to their route and immutable source ID.
const formDrafts=new Map(),pendingRequests=new Map(),DRAFT_TTL=30*60*1000;
const idempotentActions=new Set(["createProjectAction","createRoughNoteAction","submitExternalFeedbackAction","captureAndAssessAction","captureFromDashboardAction","discussionCreateAction","discussionCommentAction"]);
let returnAfterLogin=null;
function draftKey(form,action,route){
 if(["signInAction","signUpAction","signOutAction","verifyAuthEmailOtpAction","resendSignupOtpAction","requestPasswordRecoveryAction","completePasswordRecoveryAction","signInWithProviderAction"].includes(action))return null;
 const source=[...form.querySelectorAll('input[type="hidden"]')].map(e=>[e.name,e.value]);
 return JSON.stringify([route?.page||"dashboard",route?.projectId||"",route?.publicSlug||"",action,source,route?.page==="discussion"?route?.discussionViewer||"":null]);
}
function draftControls(form){return [...form.querySelectorAll("textarea,select,input:not([type=hidden]):not([type=password]):not([type=email]):not([type=file])")].filter(e=>e.name&&e.name!=="confirm"&&!e.disabled);}
function readDraft(form){return Object.fromEntries(draftControls(form).map(e=>[e.name,e.type==="checkbox"?e.checked:e.value]));}
function saveDraft(key,form){
 if(!key)return;
 const values=readDraft(form);if(!Object.keys(values).length)return;
 formDrafts.delete(key);formDrafts.set(key,{values,at:Date.now()});
 for(const [k,v] of formDrafts)if(Date.now()-v.at>DRAFT_TTL)formDrafts.delete(k);
 while(formDrafts.size>40||JSON.stringify([...formDrafts]).length>150000)formDrafts.delete(formDrafts.keys().next().value);
}
function restoreDraft(key,form){
 const draft=key&&formDrafts.get(key);if(!draft)return;
 if(Date.now()-draft.at>DRAFT_TTL){formDrafts.delete(key);return;}
 for(const e of draftControls(form)){if(!Object.hasOwn(draft.values,e.name))continue;
  if(e.type==="checkbox")e.checked=draft.values[e.name]===true;
  else if(e.tagName==="SELECT"){if([...e.options].some(o=>o.value===draft.values[e.name]))e.value=draft.values[e.name];}
  else e.value=String(draft.values[e.name]??"").slice(0,e.maxLength>0?e.maxLength:10000);
 }
}
function requestReauthentication(){
 const route=parseRoute();if(route&&route.page!=="login"){returnAfterLogin=location.hash||"#dashboard";
  // A new identity may sign in. Only private project drafts have a reliable
  // owner-checked route boundary; discard global/public drafts on auth expiry.
  for(const map of [formDrafts,pendingRequests])for(const key of map.keys()){const parts=JSON.parse(key);if(!parts[1]||parts[0]==="discussion")map.delete(key);}
 }
 location.assign("/fast#login");
}
function formAction(action,route,children,labelText,extra={}){
 const form=node("form",extra.cls||"stack",children,labelText&&submit(labelText,extra.secondary),node("div","fast-form-message"));form.method="post";form.action="/api/__migration-action/"+action;
 const key=draftKey(form,action,route);
 restoreDraft(key,form);
 form.addEventListener("input",()=>saveDraft(key,form));
 form.addEventListener("change",()=>saveDraft(key,form));
 let busy=false;
 form.addEventListener("submit",async event=>{
   event.preventDefault();if(busy)return;busy=true;
   const startedAt=location.hash,startedSequence=sequence;saveDraft(key,form);const sentDraft=key&&formDrafts.get(key);
   const stillCurrent=()=>location.hash===startedAt&&sequence===startedSequence&&form.isConnected;
   const selected=event.submitter?.dataset.action||action,fields={};
   if(selected==="signOutAction"){formDrafts.clear();pendingRequests.clear();returnAfterLogin=null;}
   for(const [name,value] of new FormData(form))if(typeof value==="string")fields[name]=value;
   if(selected==="signInWithProviderAction")fields.provider=event.submitter?.dataset.provider||"";
   let operation=null;
   if(key&&idempotentActions.has(selected)){
    const signature=JSON.stringify(fields),previous=pendingRequests.get(key);
    operation=previous&&Date.now()-previous.at<DRAFT_TTL&&previous.signature===signature?previous:{signature,id:crypto.randomUUID(),at:Date.now()};
    pendingRequests.delete(key);pendingRequests.set(key,operation);fields.requestId=operation.id;
    for(const [k,v] of pendingRequests)if(Date.now()-v.at>DRAFT_TTL)pendingRequests.delete(k);
    while(pendingRequests.size>40||JSON.stringify([...pendingRequests]).length>150000)pendingRequests.delete(pendingRequests.keys().next().value);
   }
   const controls=[...form.querySelectorAll("button,input,textarea,select")].filter(e=>!e.disabled);controls.forEach(e=>e.disabled=true);form.setAttribute("aria-busy","true");
   const message=form.querySelector(".fast-form-message");message.replaceChildren(toast("처리 중…","success"));
   try{
     const response=await fetch("/api/__migration-action/"+selected,{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"manual",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({...(route?.projectId?{projectId:route.projectId}:{}),...(route?.publicSlug?{publicSlug:route.publicSlug}:{}),fields})});
     if(response.status===401){if(stillCurrent())requestReauthentication();return;}
     if(!response.ok){message.replaceChildren(toast(response.status===403?"권한이 없거나 요청이 만료되었습니다.":"요청을 완료하지 못했습니다. 다시 시도해 주세요."));return;}
     const data=await response.json();let target=navigationTarget(data.redirect)||providerRedirect(data.redirect,selected);
     const redirectUrl=target?new URL(target,location.origin):null;
     const failed=Boolean(data.error||redirectUrl?.searchParams.has("error")||redirectUrl?.hash.includes("?error=")||redirectUrl?.hash.includes("&error="));
     if(failed&&redirectUrl?.hash.includes("error=project-access")&&route?.projectId)for(const map of [formDrafts,pendingRequests])for(const k of map.keys()){if(JSON.parse(k)[1]===route.projectId)map.delete(k);}
     if(!failed&&key&&formDrafts.get(key)===sentDraft)formDrafts.delete(key);
     if(!failed&&operation&&pendingRequests.get(key)===operation)pendingRequests.delete(key);
     if(selected==="signOutAction"&&!failed){formDrafts.clear();pendingRequests.clear();returnAfterLogin=null;}
     if(!stillCurrent())return;
     if(!failed&&extra.returnToDashboard===true){for(const map of [formDrafts,pendingRequests])for(const k of map.keys()){const parts=JSON.parse(k);if(parts[0]==="discussion"&&parts[1]===route?.projectId)map.delete(k);}target="/fast#dashboard";}
     if(selected==="signInAction"&&!failed&&returnAfterLogin&&target&&!target.startsWith("/fast#login")){target="/fast"+returnAfterLogin;returnAfterLogin=null;}
     if(data.redirect&&!target){message.replaceChildren(toast("안전하지 않은 이동 주소가 반환되었습니다."));return;}
     if(target){const u=new URL(target,location.origin);if(u.href===location.href){render();return;}location.assign(target);return;}
     if(data.error){message.replaceChildren(toast("요청을 완료하지 못했습니다. 입력을 다시 확인해 주세요."));return;}
     render();
   }catch{message.replaceChildren(toast("연결이 끊겼습니다. 입력값을 보존했습니다. 다시 시도해 주세요."));}
   finally{busy=false;controls.forEach(e=>e.disabled=false);form.setAttribute("aria-busy","false");}
 });
 return form;
}
const miniForm=(action,r,values,title,secondary=true)=>formAction(action,r,Object.entries(values).map(([k,v])=>hidden(k,v)),title,{cls:"fast-inline-form",secondary});
const loginStatus=(r)=>{const code=r.query?.get("error"),messages={"social-unavailable":"간편 로그인을 시작하지 못했습니다. 이메일 로그인은 계속 이용할 수 있습니다.","social-cancelled":"간편 로그인 요청이 만료되었거나 취소되었습니다. 다시 시도해 주세요.","social-email-required":"확인된 이메일 주소가 있는 계정으로 로그인해 주세요.","notice-required":"회원가입 시 개인정보 처리 및 서비스 이용 안내를 확인해 주세요.","missing-fields":"이메일과 비밀번호를 모두 입력해 주세요.","invalid-credentials":"로그인 정보를 확인해 주세요.","email-not-confirmed":"이메일 인증이 필요합니다. 받은 확인 메일에서 인증을 완료해 주세요.","email-rate-limit":"기본 메일 발송 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.","profile-bootstrap":"계정 프로필을 준비하지 못했습니다. 다시 시도해 주세요.","password-length":"비밀번호는 8자 이상이어야 합니다.","signup-failed":"회원가입을 완료하지 못했습니다.","confirmation-failed":"이메일 확인 링크가 유효하지 않거나 만료되었습니다.","otp-invalid":"인증번호가 올바르지 않거나 만료되었습니다. 받은 번호를 확인하거나 다시 요청해 주세요.","recovery-email-invalid":"이메일 주소를 확인해 주세요.","recovery-unavailable":"비밀번호 복구를 현재 이용할 수 없습니다.","recovery-password-invalid":"8자 이상 비밀번호와 확인 입력이 일치해야 합니다.","recovery-update-failed":"비밀번호를 변경하지 못했습니다. 다시 시도해 주세요."};return code&&Object.hasOwn(messages,code)?toast(messages[code]):r.query?.get("message")==="check-email"?toast("확인 이메일을 보냈습니다. 이메일 인증 후 다시 접속해 주세요.","success"):r.query?.get("message")==="recovery-requested"?toast("등록된 이메일이라면 복구 안내를 받을 수 있습니다.","success"):r.query?.get("message")==="password-updated"?toast("비밀번호가 변경되었습니다. 새 비밀번호로 로그인하세요.","success"):null;};
const optionalStatus=(route)=>route.query?.get("error")==="figma-public-connection-pending"?toast("Figma의 일반 사용자 공개 연결을 준비 중입니다. 이미 연결된 자료는 계속 열람할 수 있습니다."): route.query?.get("error")==="figma-rate-limited"?toast("Figma의 연결 요청 한도에 도달했습니다. 기존 연결은 그대로 유지됩니다. "+(/^[1-9][0-9]{0,8}$/.test(route.query.get("retryAfter")||"")?Math.ceil(Number(route.query.get("retryAfter"))/60)+"분 뒤에 다시 시도해 주세요.":"Figma가 허용하는 다음 요청 시점 이후 다시 시도해 주세요.")):route.query?.get("error")?toast("요청을 완료하지 못했습니다. 입력과 권한을 확인해 주세요."):route.query?.get("updated")||route.query?.get("message")?toast("요청을 처리했습니다.","success"):null;
function workspace(data,r){
 const captures=list(data.captures),archived=list(data.archivedCaptures),hypotheses=list(data.hypotheses),problem=data.problem;
 return node("div","page-stack",projectHeader(data.project,r,data.activation),optionalStatus(r),
   node("section","editor-card",sectionHead("Capture","지금 프로젝트에서 무슨 일이 있었나요?","구현 중 발견, 사용자 반응, 고민, 방향 변경을 그대로 적으세요. 원문은 AI 처리 전에 먼저 보존됩니다.",badge("AI triage","ai")),
     formAction("captureAndAssessAction",r,[field("body","Capture","",{rows:7,max:10000,required:true,placeholder:"구현 과정에서 생긴 발견과 판단을 그대로 기록하세요."}),node("p","muted","단순 작업은 보관하고, 의미 있는 판단만 Review로 올립니다.")],"정리하기")),
   surface("Recent captures","최근 기록","",button(projectPage("review",r.projectId),"Review 열기",true),
     captures.length?node("ul","compact-list",captures.map(c=>{const item=node("li","compact-item",node("p","note-body",c.body),node("div","row",meta(date(c.created_at)),badge(c.converted_to_change_card_at?"Decision 전환됨":"원문 보존됨")),publicUpdateDraft(data.project,c.body,"progress"),c.editable===true?expand("기록 수정 또는 보관",formAction("updatePersonalNoteAction",r,[hidden("noteId",c.id),field("body","기록 내용",c.body,{rows:4,max:10000,required:true})],"수정 저장"),confirmArchive("archivePersonalNoteAction",r,{noteId:c.id},"기록 보관","보관 후 다시 복원할 수 있습니다.")):null);if(id(c.id))item.id="note-"+c.id;return item;})):empty("아직 Capture가 없습니다.","지금 프로젝트에서 생긴 일을 기록해 보세요.")),
   archived.length?surface("Archive","보관한 개인 기록","복원하면 최근 기록에 다시 표시됩니다.",badge(archived.length),node("ul","compact-list",archived.map(c=>node("li","compact-item",node("p","note-body",c.body),meta(date(c.archived_at)),miniForm("restorePersonalNoteAction",r,{noteId:c.id},"복원"))))):null,
   rowHead("Project context · optional","필요할 때만 맥락을 정리하세요","문제와 가설을 필수 단계로 만들지 않습니다. 필요할 때만 보완하세요."),
   node("div","workspace-grid",
     node("section","editor-card",sectionHead("Current problem","현재 문제 정의","누구의 어떤 문제를 해결하려는지 정리합니다."),
       formAction("saveProblemDefinitionAction",r,[field("currentText","현재 문제",problem?.current_text,{rows:6,max:4000,required:true}),problem?.updated_at&&meta("마지막 저장 "+date(problem.updated_at))],"저장")),
     node("section","editor-card",sectionHead("Hypotheses","가설","필요한 경우에만 가정을 기록하고 검증 상태를 갱신합니다."),
       formAction("createHypothesisAction",r,field("statement","가설","",{rows:3,max:2000,required:true}),"가설 추가"),
       hypotheses.length?node("ul","compact-list",hypotheses.map(h=>node("li","compact-item",node("div","row",node("strong","",h.statement),badge(label(HYPOTHESIS,h.status))),formAction("updateHypothesisStatusAction",r,[hidden("hypothesisId",h.id),selectField("status","검증 상태",Object.entries(HYPOTHESIS),h.status)],"저장",{secondary:true}),meta(date(h.updated_at||h.created_at))))):empty("아직 등록한 가설이 없습니다.","가설은 선택적으로 추가할 수 있습니다."))));
}
function review(data,r){
 const captures=list(data.captures),drafts=list(data.drafts),cards=list(data.cards),hypotheses=list(data.hypotheses),problem=data.problem;
 const draftsByNote=new Map();for(const d of drafts)if(!draftsByNote.has(d.rough_note_id))draftsByNote.set(d.rough_note_id,d);
 const retry=captures.filter(c=>!c.converted_to_change_card_at&&(!draftsByNote.has(c.id)||draftsByNote.get(c.id)?.status==="failed"));
 const manual=captures.filter(c=>!c.converted_to_change_card_at&&!drafts.some(d=>d.rough_note_id===c.id&&["generating","generated","editing","converted_to_change_card"].includes(d.status)));
 const candidates=drafts.filter(d=>["generating","generated","editing"].includes(d.status)&&!captures.find(c=>c.id===d.rough_note_id)?.converted_to_change_card_at),pending=cards.filter(c=>["draft","editing"].includes(c.work_status));
 const renderCandidate=d=>{
   const capture=captures.find(c=>c.id===d.rough_note_id);
   if(d.status==="generating")return node("article","ai-card",badge("AI 판단 중","ai"),node("h3","","아직 처리 중입니다."),node("p","muted",capture?.body||"원문이 보존되었습니다."));
   return node("article","ai-card",sectionHead("AI candidate",text(d.suggested_title)||"검토할 판단 후보","Builder가 제안을 검토하고 공식 Decision으로 확정합니다.",badge("AI Candidate","ai")),
     capture&&node("div","subpanel",node("p","section-kicker","Source Capture"),node("p","note-body",capture.body)),
     formAction("finalizeAiCandidateAction",r,[hidden("draftId",d.id),node("div","form-grid-2",selectField("suggestedType","판단 유형",Object.entries(cardTypeLabels),d.suggested_type||"decision_changed"),field("suggestedTitle","제목",d.suggested_title,{max:500,required:true})),field("structuredSummary","요약",d.structured_summary,{rows:4,max:10000,required:true}),node("div","form-grid-2",field("evidence","근거",d.evidence,{rows:4,max:10000}),field("decision","판단",d.decision,{rows:4,max:10000}),field("changeContent","변경",d.change_content,{rows:4,max:10000}),field("nextCheck","다음 확인",d.next_check,{rows:4,max:10000})),
      node("div","form-grid-3",selectField("problemDefinitionId","문제 정의",[["","연결하지 않음"],...(problem?[ [problem.id,problem.current_text] ]:[])],""),selectField("hypothesisId","가설",[["","연결하지 않음"],...hypotheses.map(h=>[h.id,h.statement])],""),selectField("importance","중요도",[["normal","일반"],["major_turning_point","주요 전환점"]],"normal"))],"수정 후 Decision 확정"));
 };
 return node("div","page-stack",projectHeader(data.project,r,data.activation),rowHead("Review","판단 후보를 확인하세요","AI가 중요하다고 제안한 판단 후보만 검토하고 공식 기록으로 확정합니다.",button(projectPage("workspace",r.projectId),"Capture",true)),optionalStatus(r),
   !manual.length&&!candidates.length&&!pending.length?empty("검토할 판단 후보가 없습니다.","Capture 또는 External Feedback에서 새로운 판단을 남겨보세요.",button(projectPage("workspace",r.projectId),"Capture 남기기")):null,
   retry.length?surface("Retry","AI 처리 다시 시도","원문은 보존되어 있습니다. 필요할 때 다시 AI 판단을 요청하세요.",badge(retry.length,"review"),node("div","page-stack",retry.map(c=>node("article","record-card",node("div","record-card-body",badge("원문 보존됨","review"),node("p","note-body",c.body),miniForm("assessExistingCaptureAction",r,{roughNoteId:c.id},"AI 처리 다시 시도")))))):null,
   manual.length?surface("Manual Decision","직접 판단 기록하기","AI 이용 한도가 끝났거나 보류된 기록도 직접 정리할 수 있습니다. 원문은 보존되고 확정 전에는 비공개 초안입니다.",badge(manual.length),node("div","page-stack",manual.map(c=>node("article","record-card",node("div","record-card-body",badge("직접 작성"),node("p","note-body",c.body),node("details","",node("summary","","직접 Decision 초안 작성"),formAction("createManualDecisionAction",r,[hidden("roughNoteId",c.id),node("div","form-grid-2",selectField("suggestedType","판단 유형",Object.entries(cardTypeLabels),"decision_changed"),field("suggestedTitle","제목","",{max:500,required:true})),field("structuredSummary","요약","",{rows:4,max:10000,required:true}),node("div","form-grid-2",field("evidence","근거","",{rows:3,max:10000}),field("decision","판단","",{rows:3,max:10000}),field("changeContent","무엇이 바뀌었나","",{rows:3,max:10000}),field("nextCheck","다음에 확인할 점","",{rows:3,max:10000})),node("div","form-grid-3",selectField("problemDefinitionId","문제 정의",[["","연결하지 않음"],...(problem?[[problem.id,problem.current_text]]:[])],""),selectField("hypothesisId","가설",[["","연결하지 않음"],...hypotheses.map(h=>[h.id,h.statement])],""),selectField("importance","중요도",[["normal","일반"],["major_turning_point","주요 전환점"]],"normal"))],"비공개 초안 저장"))))))):null,
   candidates.length?surface("Decision candidates","검토할 판단 후보","",badge(candidates.length,"ai"),node("div","page-stack",candidates.map(renderCandidate))):null,
   pending.length?surface("Recovery","기록 마무리 필요","수정 내용을 먼저 저장하고 공식 기록으로 확정할 수 있습니다.",badge(pending.length,"review"),node("div","page-stack",pending.map(c=>node("article","review-card",node("div","row",node("div","",badge(label(cardTypeLabels,c.card_type)),c.rough_note_id&&!c.ai_draft_id?badge("직접 작성 · 확정 대기","review"):null,c.revision_of_change_card_id?badge("수정 초안 · 원본 유지","review"):null,node("h3","",c.title)),miniForm("finalizePendingDecisionAction",r,{changeCardId:c.id},"Decision 확정 마무리",false)),typeof c.structured_summary==="string"?expand("초안 수정",formAction("updateChangeCardDraftAction",r,[hidden("changeCardId",c.id),selectField("cardType","판단 유형",Object.entries(cardTypeLabels),c.card_type),field("title","제목",c.title,{max:500,required:true}),field("structuredSummary","요약",c.structured_summary,{rows:4,max:10000,required:true}),node("div","form-grid-2",field("evidence","근거",c.evidence,{rows:3,max:10000}),field("decision","판단",c.decision,{rows:3,max:10000}),field("changeContent","변경",c.change_content,{rows:3,max:10000}),field("nextCheck","다음 확인",c.next_check,{rows:3,max:10000})),selectField("importance","중요도",[["normal","일반"],["major_turning_point","주요 전환점"]],c.importance)],"초안 저장")):null,confirmArchive("archiveDecisionDraftAction",r,{changeCardId:c.id},"초안 보관","확정 전 초안만 보관합니다. 기존 승인 기록은 유지됩니다."))))):null);
}
function feedback(data,r){
 const requests=list(data.requests),feedbacks=list(data.feedbacks),captures=list(data.captures),cards=list(data.cards);
 const targets=[["project","프로젝트 전체"],...cards.filter(c=>c.work_status==="approved"&&c.visibility_status==="published"&&c.sensitivity_status==="normal").map(c=>["decision:"+c.id,c.title])];
 return node("div","page-stack",projectHeader(data.project,r,data.activation),rowHead("External Feedback","외부 관점을 요청하고 내부에서 검토하세요","Scout 응답은 Builder의 내부 검토를 거쳐 필요할 때만 공식 근거로 남깁니다.",node("div","header-actions",badge(feedbacks.filter(f=>f.review_status==="new").length+" new feedback","review"),data.project.visibility_status==="public"&&slugOk(data.project.public_slug)?button(publicHash("public-feedback",data.project.public_slug),"Scout 화면 열기 ↗",true):null,button(projectPage("outcomes",r.projectId),"Outcomes",true))),optionalStatus(r),
   data.project.visibility_status!=="public"?surface("Public boundary","먼저 Project Map을 공개해야 합니다.","공개 Project Map 안에서만 Scout에게 질문할 수 있습니다.",button(projectPage("decisions",r.projectId),"Public Map 설정",true)):node("section","editor-card",sectionHead("Feedback request","Builder가 확인하고 싶은 질문","공식 Decision이나 프로젝트에 관한 외부 관점을 요청합니다."),
     formAction("createFeedbackRequestAction",r,[field("title","요청 제목","",{max:160,required:true}),field("question","질문","",{rows:4,max:1600,required:true}),field("context","맥락 · 선택","",{rows:3,max:2500}),selectField("target","연결 대상",targets,"project")],"Feedback Request 만들기")),
   surface("Feedback inbox","외부 피드백 검토","제출된 응답의 검토 상태와 공개 여부를 직접 관리합니다.",badge(feedbacks.length,"review"),
     requests.length?node("div","page-stack",requests.map(req=>{
       const responses=feedbacks.filter(f=>f.feedback_request_id===req.id);
       return node("article","record-card",node("div","record-card-body",sectionHead("Feedback Request",req.title,req.question,badge(req.status==="open"?"Open":"Closed",req.status==="open"?"success":"neutral")),req.context&&node("p","muted",req.context),
         node("div","row",meta(date(req.created_at),responses.length+" responses"),miniForm("setFeedbackRequestStatusAction",r,{requestId:req.id,status:req.status==="open"?"closed":"open"},req.status==="open"?"요청 닫기":"요청 다시 열기")),
         responses.length?node("div","page-stack",responses.map(f=>{
           const capture=captures.find(c=>c.source_feedback_id===f.id);
           return node("div","subpanel",node("div","row",badge(label(FEEDBACK,f.review_status),"review"),f.tester_interest&&badge("Tester interest","primary"),badge(f.visibility_status==="public_selected"?"Public selected":"Internal review")),
             node("p","note-body",f.body),meta(date(f.created_at),f.feedback_type),
             formAction("setFeedbackReviewStatusAction",r,[hidden("feedbackId",f.id),selectField("reviewStatus","검토 상태",Object.entries(FEEDBACK),f.review_status)],"상태 저장",{secondary:true}),
             node("div","header-actions",capture?button(projectPage("review",r.projectId),"Review에서 Capture 확인",true):miniForm("captureFeedbackAsEvidenceAction",r,{feedbackId:f.id},"Capture as evidence",false),miniForm("setFeedbackVisibilityAction",r,{feedbackId:f.id,visibility:f.visibility_status==="public_selected"?"internal_review":"public_selected"},f.visibility_status==="public_selected"?"공개에서 내리기":"공개 선택")));
         })):empty("아직 응답이 없습니다.","외부 응답이 제출되면 이곳에 표시됩니다.")));
     })):empty("아직 Feedback Request가 없습니다.","질문을 만들어 Scout 관점을 요청하세요.")));
}
function outcomes(data,r){
 const requests=list(data.requests),feedbacks=list(data.feedbacks),captures=list(data.captures),drafts=list(data.drafts),cards=list(data.cards);
 const open=feedbacks.filter(f=>["new","reviewing"].includes(f.review_status)).length;
 return node("div","page-stack",projectHeader(data.project,r,data.activation),rowHead("Feedback outcomes","외부 피드백이 어떤 결과로 이어졌는가","Feedback → Capture → AI Candidate → 공식 Decision의 연결과 결과를 확인합니다.",button(projectPage("feedback",r.projectId),"Feedback",true)),optionalStatus(r),
  node("div","metric-grid",metric("Unresolved",open,"검토 또는 결정 대기"),metric("Reflected",feedbacks.filter(f=>f.review_status==="reflected").length,"판단에 반영"),metric("Not reflected",feedbacks.filter(f=>f.review_status==="not_reflected").length,"반영하지 않음")),
  surface("Outcome tracking","Feedback 결과 기록","Builder가 직접 결과를 선택합니다. 연결만으로 반영되었다고 판단하지 않습니다.",badge(feedbacks.length,"primary"),
   feedbacks.length?node("div","page-stack",feedbacks.map(f=>{
    const req=requests.find(q=>q.id===f.feedback_request_id),capture=captures.find(c=>c.source_feedback_id===f.id),draft=drafts.find(d=>d.rough_note_id===capture?.id),linked=cards.filter(c=>c.linked_feedback_id===f.id||capture&&c.rough_note_id===capture.id),approved=linked.find(c=>c.work_status==="approved");
    return node("article","record-card",node("div","record-card-body",sectionHead("External feedback",req?.title||"Feedback",f.body,badge(label(FEEDBACK,f.review_status),f.review_status==="reflected"?"success":"review")),meta(date(f.created_at)),
      node("div","timeline",node("div","timeline-item",node("strong","","External Feedback"),node("p","",f.body)),node("div","timeline-item",node("strong","",capture?"Captured":"Not captured"),capture&&meta(date(capture.created_at))),draft&&node("div","timeline-item",node("strong","","AI Candidate"),badge(draft.status,"ai")),linked.map(c=>node("div","timeline-item",node("strong","",c.title),badge(c.work_status,c.work_status==="approved"?"success":"review")))),
      approved&&button(projectPage("decisions",r.projectId),"Approved Decision 보기",true),
      formAction("setFeedbackOutcomeStatusAction",r,[hidden("feedbackId",f.id),selectField("outcomeStatus","결과",[["reviewing","Reviewing"],["reflected","Reflected"],["not_reflected","Not reflected"]],f.review_status==="new"?"reviewing":f.review_status)],"결과 저장",{secondary:true})));
   })):empty("아직 외부 피드백이 없습니다.","외부 응답이 들어오면 결과를 관리할 수 있습니다.")));
}


function evidence(data,r){
 const decisionsRows=list(data.decisions),captures=list(data.captures),sources=list(data.verifiedSources),feedbacks=list(data.feedbacks),requests=list(data.requests);
 const byCapture=new Map(captures.map(c=>[c.id,c])),bySource=new Map(sources.map(c=>[c.rough_note_id,c])),byFeedback=new Map(feedbacks.map(c=>[c.id,c])),byRequest=new Map(requests.map(c=>[c.id,c]));
 const invalid=new Set(Array.isArray(data.invalidSourceCaptureIds)?data.invalidSourceCaptureIds:[]);
 const withCapture=decisionsRows.filter(c=>byCapture.has(c.rough_note_id)).length,withFeedback=decisionsRows.filter(c=>c.linked_feedback_id||byCapture.get(c.rough_note_id)?.source_feedback_id).length,withSource=decisionsRows.filter(c=>bySource.has(c.rough_note_id)).length;
 return node("div","page-stack",projectHeader(data.project,r,data.activation),rowHead("Evidence traceability","이 Decision은 무엇을 근거로 만들어졌는가","공식 Decision에서 원본 Capture, External Feedback, 검증 가능한 provider source까지 역추적합니다.",node("div","header-actions",badge(decisionsRows.length+" decisions","success"),badge(withCapture+" captures","primary"),badge(withFeedback+" external feedback","review"),badge(withSource+" provider sources","primary"))),
  surface("Authority boundary","Builder-only provenance","원본 Capture, Feedback 내부 상태, provider source metadata는 Public Project Map에 추가하지 않습니다.",badge("Private read-side"),node("div","detail-grid",node("div","detail-block",node("span","detail-label","기록된 Evidence"),node("p","detail-value",decisionsRows.filter(c=>text(c.evidence).trim()).length+"개 Decision에 근거 요약이 있습니다.")),node("div","detail-block",node("span","detail-label","Source record"),node("p","detail-value","서버에서 검증된 실제 연결만 provenance로 표시합니다.")))),
  data.sourceIntegrityIssue&&toast("검증되지 않은 provider source가 있습니다. 검증된 출처로 표시하지 않습니다."),data.sourceReadError&&toast("일부 provenance source를 읽지 못했습니다."),
  decisionsRows.length?node("div","page-stack",decisionsRows.map((d,i)=>{
    const capture=byCapture.get(d.rough_note_id),source=bySource.get(d.rough_note_id),feedback=byFeedback.get(d.linked_feedback_id||capture?.source_feedback_id),req=feedback&&byRequest.get(feedback.feedback_request_id),mismatch=d.linked_feedback_id&&capture?.source_feedback_id&&d.linked_feedback_id!==capture.source_feedback_id;
    return surface("Decision "+(i+1),d.title,d.structured_summary,node("div","header-actions",badge(label(cardTypeLabels,d.card_type)),badge([capture,source,feedback].filter(Boolean).length+" source records","primary"),button(projectPage("decisions",r.projectId),"Decision 보기",true)),
      mismatch&&toast("Decision과 Capture의 연결된 Feedback이 일치하지 않습니다. 자동 보정하지 않았습니다."),
      invalid.has(d.rough_note_id)&&toast("이 Capture의 provider source proof를 검증하지 못했습니다."),
      d.evidence&&node("div","subpanel",node("p","section-kicker","Recorded evidence"),node("strong","","Decision에 기록된 근거 요약"),node("p","note-body",d.evidence)),
      node("div","timeline",node("div","timeline-item",node("time","","Decision"),node("strong","",d.title),node("p","muted","Builder가 승인한 공식 Decision Record")),capture&&node("div","timeline-item",node("time","","Source Capture · "+date(capture.created_at)),node("strong","","Builder가 보존한 원본 맥락"),node("p","note-body",capture.body)),source&&node("div","timeline-item",node("time","","Verified provider source · "+date(source.observed_at)),node("strong","",source.source_title||source.title),badge(source.provider,"primary"),node("p","note-body",source.source_context||source.context),safeExternal(source.canonical_url||source.url)&&link("button secondary",safeExternal(source.canonical_url||source.url),"원본 출처 ↗")),feedback&&node("div","timeline-item",node("time","","External feedback · "+date(feedback.created_at)),node("strong","",req?.title||"External Feedback"),node("p","note-body",feedback.body))));
  })):empty("추적할 공식 Decision이 없습니다.","Review에서 Decision을 승인하면 근거 연결을 여기서 확인할 수 있습니다.",button(projectPage("review",r.projectId),"Review 열기")));
}
const providers={
 github:{title:"GitHub",kicker:"Build history",links:"githubLinks",configured:"githubAppConfigured",url:"repositoryUrl",placeholder:"https://github.com/owner/repository",add:"addGitHubRepositoryAction",visibility:"setGitHubRepositoryVisibilityAction",remove:"removeGitHubRepositoryAction",begin:"beginGitHubReadConnectionAction",disconnect:"disconnectGitHubReadConnectionAction",read:"activity",capture:"captureGitHubObservationAction",refresh:"Refresh GitHub activity"},
 notion:{title:"Notion",kicker:"Knowledge context",links:"notionLinks",configured:"notionOAuthConfigured",url:"resourceUrl",placeholder:"https://www.notion.so/Project-knowledge-...",add:"addNotionResourceAction",visibility:"setNotionResourceVisibilityAction",remove:"removeNotionResourceAction",begin:"beginNotionReadConnectionAction",disconnect:"disconnectNotionReadConnectionAction",read:"resource",capture:"captureNotionObservationAction",refresh:"Refresh Notion context"},
 figma:{title:"Figma",kicker:"Design context",links:"figmaLinks",configured:"figmaOAuthConfigured",url:"resourceUrl",placeholder:"https://www.figma.com/design/...",add:"addFigmaResourceAction",visibility:"setFigmaResourceVisibilityAction",remove:"removeFigmaResourceAction",begin:"beginFigmaReadConnectionAction",disconnect:"disconnectFigmaReadConnectionAction",read:"context",capture:"captureFigmaObservationAction",refresh:"Refresh Figma context"}
};
function providerPreview(provider,config,r,resource){
 const result=node("div","stack"),refresh=node("button","button secondary",config.refresh);refresh.type="button";
 refresh.addEventListener("click",async()=>{
  refresh.disabled=true;result.replaceChildren(toast("읽는 중…","success"));
  try{
   const response=await fetch("/api/projects/"+r.projectId+"/integrations/"+provider+"/"+config.read+"?linkId="+encodeURIComponent(resource.id),{method:"GET",credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json"},redirect:"manual"});
   if(response.status===401){if(stillCurrent())requestReauthentication();return;}if(!response.ok)throw new Error("unavailable");
   const payload=await response.json();
   if(provider==="github"){
    const rows=list(payload.observations).sort((a,b)=>Number(Boolean(b.triage?.shouldPromote))-Number(Boolean(a.triage?.shouldPromote)));
    result.replaceChildren(meta(payload.repository,date(payload.observedAt),"preview + AI triage are ephemeral"),payload.triageStatus==="unavailable"?toast("AI 분류를 사용할 수 없습니다. 관찰은 직접 확인할 수 있습니다."):null,
       rows.length?node("div","stack",rows.map(o=>node("div","subpanel",node("div","row",badge(o.sourceType),o.triage&&badge(o.triage.shouldPromote?"Promote":"Hold",o.triage.shouldPromote?"review":"neutral")),node("strong","",o.title),node("p","note-body",o.summary||o.context),meta(date(o.occurredAt),o.triage?.reason),safeExternal(o.url)&&link("button secondary",safeExternal(o.url),"원본 ↗"),miniForm(config.capture,r,{linkId:resource.id,sourceType:o.sourceType,sourceId:o.sourceId},"Capture as evidence",false)))):empty("읽은 기록이 없습니다.","merged PR과 Release가 여기에 표시됩니다."));
   }else{
    const preview=payload.preview||{},items=preview.kind==="database"?list(preview.dataSources):preview.kind==="file"?list(preview.pages):list(preview.node?.children);
    const previewText=preview.kind==="page"?text(preview.text):preview.kind==="node"?[text(preview.node?.name),...(Array.isArray(preview.node?.text)?preview.node.text:[])].join("\n"):"";
    result.replaceChildren(node("div","subpanel",node("div","row",node("strong","",payload.title),badge(payload.objectType||payload.resourceType||provider)),meta(date(payload.observedAt),preview.truncated?"일부만 표시":""),previewText&&node("p","note-body",previewText),items.length?node("ul","compact-list",items.map(i=>node("li","compact-item",node("strong","",i.name),meta(i.type)))):null,
     typeof payload.captureToken==="string"&&miniForm(config.capture,r,{linkId:resource.id,captureToken:payload.captureToken},"Capture as evidence",false)));
   }
  }catch{result.replaceChildren(toast(config.title+" 정보를 불러오지 못했습니다. BuildMap 데이터는 변경되지 않았습니다."));}
  finally{refresh.disabled=false;}
 });
 return node("div","stack",node("div","row",node("div","",node("strong","","Read-only "+config.kicker),node("p","section-help","Refresh는 임시 읽기입니다. Builder가 직접 선택한 근거만 Capture로 보존됩니다.")),refresh),result);
}
function integrations(data,r){
 const migration=data.providerMigrationMode||"legacy",native=data.providerNativeEnabled===true,staged=r.query?.get("updated"),stagedProvider=staged==="figma-v2-staged"?"figma":staged==="notion-v2-staged"?"notion":null;
 const generationId=r.query?.get("generationId"),stagedLink=r.query?.get("linkId");
 return node("div","page-stack",projectHeader(data.project,r,data.activation),rowHead("Integrations","프로젝트와 외부 도구를 연결하세요","저장한 URL과 검증된 읽기 권한은 분리됩니다. 외부 서비스에 쓰기 작업을 하지 않습니다."),optionalStatus(r),
  (migration==="staged"||native)&&stagedProvider&&id(generationId)&&id(stagedLink)&&list(data[providers[stagedProvider].links]).some(x=>x.id===stagedLink)?surface("Authorization staged","Verify and activate separate authorization","The existing authorization is retained. Verify the same resource again before activation.",miniForm(providers[stagedProvider].begin,r,{linkId:stagedLink,generationId},"Verify and activate",false)):null,
  migration!=="legacy"&&toast("New authorization migration. Historical bindings are preserved; reconnect and activation are separate."),
  Object.entries(providers).map(([provider,config])=>{
   const links=list(data[config.links]),configured=data[config.configured]===true,figmaPending=provider==="figma"&&data.figmaPublicOAuthEnabled===false;
   return surface(config.kicker,config.title+" resources","연결된 외부 자료를 읽고 필요한 기록만 근거로 남깁니다.",badge(links.length+" links","primary"),
    formAction(config.add,r,[field(config.url,"Resource URL","",{type:"url",required:true,placeholder:config.placeholder}),field("label","표시 이름 · 선택","",{max:120}),selectField("visibility","공개 범위",[["internal","Internal"],["public","Public"]],"internal")],"연결 추가"),
    figmaPending&&toast("Figma 공개 연결 준비 중입니다. 이미 승인된 자료의 읽기는 유지됩니다."),!configured&&toast(config.title+" 인증이 아직 설정되지 않았습니다."),
    links.length?node("div","page-stack",links.map(resource=>{
      const connected=resource.readConnected===true;
      return node("article","record-card",node("div","record-card-body",node("div","section-head",node("div","",node("h3","",resource.label),safeExternal(resource.url)?link("",""+safeExternal(resource.url),resource.url):node("p","muted",resource.url),meta(date(resource.created_at))),node("div","header-actions",badge(resource.visibility_status==="public"?"Public":"Internal"),badge(connected?"Read connected":resource.invalidBinding?"Verification needed":"Pointer only",connected?"success":"neutral"))),
        resource.resourceLabel&&meta(resource.resourceLabel,resource.resourceType,resource.accountLabel),
        node("div","header-actions",miniForm(config.visibility,r,{linkId:resource.id,visibility:resource.visibility_status==="public"?"internal":"public"},resource.visibility_status==="public"?"내부 전환":"공개 선택"),
          (migration==="staged"||native)&&resource.migrationStage?.status==="staged"&&!resource.migrationStage.expired?miniForm(config.begin,r,{linkId:resource.id,generationId:resource.migrationStage.generationId},"Verify and activate",false):migration==="staged"&&resource.migrationStage?.status==="active"?badge("Activation verified; deployment pending","success"):connected?(migration==="legacy"||native?miniForm(config.disconnect,r,{linkId:resource.id},"Read access 해제"):null):configured&&(migration==="legacy"||native||migration==="staged"&&resource.historicalBinding)&&(!figmaPending||resource.figmaCanReuse)?miniForm(config.begin,r,{linkId:resource.id},figmaPending?"기존 승인 연결 사용":"Read access 연결",false):figmaPending?badge("공개 연결 준비 중"):null,
          !connected&&(migration==="legacy"||!resource.historicalBinding)&&miniForm(config.remove,r,{linkId:resource.id},"연결 제거")),connected&&providerPreview(provider,config,r,resource)));
    })):empty("연결된 자료가 없습니다.","외부 자료 URL을 추가하세요."));
  }));
}
const scout=(cls,...children)=>node("div","fast-scout-"+cls,...children);
const publicCard=(kicker,title,...children)=>scout("sideCard",scout("sectionHead",node("div","",node("p","section-kicker",kicker),node("h2","",title))),children);
function publicFrame(project,feedbackMode,body){
 return node("main","fast-scout-shell",scout("frame",scout("topbar",link("fast-scout-brand",feedbackMode?publicHash("public",project.public_slug):"/",node("span","brand-mark","BM"),"BuildMap"),node("span","fast-scout-scoutLabel",feedbackMode?"External Feedback · Scout view":"Public Project Map · Scout view")),
    scout("projectHeader",scout("projectMeta",badge(label(lifecycleLabels,project.lifecycle_status)||"Public","primary"),node("span","",project.builder_display_name),project.last_activity_at&&node("span","","마지막 변화 "+date(project.last_activity_at))),
    node("h1","",feedbackMode?"Builder가 외부 관점을 요청한 질문":project.title),node("p","fast-scout-projectLead",feedbackMode?project.title+"에 대한 피드백은 Builder의 내부 검토로 전달됩니다.":project.one_line_description)),body,
    node("footer","fast-scout-footer","BuildMap · Builder가 선택해 공개한 기록입니다.",project.builder_bio&&node("span","",project.builder_bio),node("span","","피드백은 작성자가 공개 선택할 수 있습니다. 개인정보와 비밀정보는 입력하지 마세요. 계정 관련 문의는 로그인 후 Dashboard에서 제출할 수 있습니다."))));
}
function publicProject(data,r){
 const p=data.project,rows=list(data.decisions),latest=rows.at(-1),points=rows.filter(c=>c.importance==="major_turning_point"),links=list(data.links),current=direction(latest);
 const details=(name,value)=>value&&scout("detail",node("span","detail-label",name),node("p","",value));
 const card=c=>{const el=node("article","fast-scout-decisionCard",scout("decisionMeta",badge(label(cardTypeLabels,c.card_type)),c.importance==="major_turning_point"&&badge("주요 전환점","review"),meta(date(c.approved_at))),node("h3","",c.title),node("p","fast-scout-summary",c.structured_summary),scout("whyGrid",details("근거",c.evidence),details("판단",c.decision),details("변경",c.change_content),details("다음 확인",c.next_check)));if(id(c.change_card_id))el.id="decision-"+c.change_card_id;return el};
 return publicFrame(p,false,[scout("direction",node("p","section-kicker","Current direction"),node("h2","",current||"아직 공개된 Current Direction이 없습니다.")),
   scout("layout",scout("mapCard",scout("sectionHead",node("div","",node("p","section-kicker","Decision map"),node("h2","","How this project got here"),node("p","section-help","공개된 공식 판단만 오래된 순서부터 이어서 봅니다."))),rows.length?scout("timeline",rows.map(c=>scout("timelineItem"+(c.importance==="major_turning_point"?" fast-scout-turning":""),card(c)))):scout("empty","아직 공개된 Decision이 없습니다.")),
     scout("sideStack",publicCard("Major turning points","큰 방향 전환",points.length?node("ul","fast-scout-compactList",points.map(c=>node("li","fast-scout-compactItem",link("",decisionHash(publicHash("public",r.publicSlug),c.change_card_id),c.title)))):scout("empty","공개된 주요 전환점이 없습니다.")),
       publicCard("Open questions","다음에 확인할 것",rows.filter(c=>c.next_check).length?node("ul","fast-scout-compactList",rows.filter(c=>c.next_check).slice(-4).map(c=>node("li","fast-scout-compactItem",c.next_check))):scout("empty","공개된 다음 확인 항목이 없습니다.")),
       publicCard("Recent changes","최근 변화",rows.length?node("ul","fast-scout-compactList",rows.slice(-4).reverse().map(c=>node("li","fast-scout-compactItem",link("",decisionHash(publicHash("public",r.publicSlug),c.change_card_id),c.title),date(c.approved_at)))):scout("empty","공개된 최근 변화가 없습니다.")),
       ...Object.entries(providers).map(([provider,cfg])=>{const items=links.filter(l=>l.link_type===provider&&providerUrl(provider,l.url));return items.length?publicCard(cfg.kicker,cfg.title+" resources",node("ul","fast-scout-compactList",items.map(l=>node("li","fast-scout-compactItem",link("",providerUrl(provider,l.url),l.label||l.url))))):null;}),
       publicCard("Current need","지금 필요한 것",node("p","",p.current_need_summary||"Builder가 외부 관점을 요청할 수 있습니다."),button(publicHash("public-feedback",r.publicSlug),"External Feedback"))))]);
}
function publicFeedback(data,r){
 const p=data.project,requests=list(data.requests),feedbacks=list(data.feedbacks),decisionTitles=new Map(list(data.decisions).map(d=>[d.change_card_id,d.title]));
 const cards=requests.map(req=>{
   const replies=feedbacks.filter(f=>f.feedback_request_id===req.feedback_request_id);
   const form=data.signedIn?formAction("submitExternalFeedbackAction",r,[hidden("feedbackRequestId",req.feedback_request_id),field("body","Feedback","",{rows:5,max:4000,required:true}),checkbox("testerInterest","테스트 참여에 관심이 있습니다."),node("p","muted","작성자의 이메일·내부 ID는 공개되지 않습니다. 작성 내용은 해당 프로젝트 작성자가 공개 선택할 수 있으므로 개인정보나 비밀정보를 넣지 마세요.")],"내부 검토로 보내기"):scout("empty","로그인하면 피드백을 남길 수 있습니다.",button("#login?next="+encodeURIComponent("/p/"+r.publicSlug+"/feedback"),"로그인"));
   const repliesView=replies.length?node("ul","fast-scout-compactList",replies.map(f=>node("li","fast-scout-compactItem",meta(f.author_display,date(f.created_at),f.tester_interest?"Tester interest":""),node("p","note-body",f.body)))):scout("empty","아직 Builder가 공개 선택한 응답이 없습니다.");
   return scout("mapCard",scout("sectionHead",node("div","",node("p","section-kicker","Feedback request"),node("h2","",req.title),node("p","fast-scout-summary",req.question),req.context&&node("p","section-help",req.context)),node("div","header-actions",badge("Open","success"),meta(req.change_card_id?decisionTitles.get(req.change_card_id)||"Public Decision":"Project 전체",date(req.created_at)),id(req.change_card_id)&&button(decisionHash(publicHash("public",r.publicSlug),req.change_card_id),"Decision 보기",true))),scout("whyGrid",scout("detail",node("strong","","나의 관점 남기기"),form),scout("detail",node("strong","","Builder가 공개 선택한 응답"),repliesView)));
 });
 return publicFrame(p,true,[r.query?.has("submitted")?toast("피드백을 제출했습니다. Builder가 검토하기 전까지 공개되지 않습니다.","success"):optionalStatus(r),cards.length?scout("sideStack",cards):scout("mapCard",scout("empty","현재 열려 있는 Feedback Request가 없습니다.")),button(publicHash("public",r.publicSlug),"Public Project Map으로 돌아가기",true)]);
}
function socialLoginForm(r,safeNext){
 if(!socialLoginProviders.length)return null;
 const buttons=socialLoginProviders.map(provider=>{const b=submit(provider==="google"?"Google로 계속하기":"GitHub로 계속하기",true);b.dataset.provider=provider;return b;});
 return node("section","stack",node("p","eyebrow","간편 로그인"),formAction("signInWithProviderAction",r,[safeNext&&hidden("next",safeNext),checkbox("acceptUseNotice","새 계정 등록 시 개인정보 처리 및 서비스 이용 안내를 확인했습니다."),node("div","row",link("muted","/privacy.html","개인정보 처리 안내"),link("muted","/terms.html","서비스 이용 안내")),...buttons],null),node("p","muted","이메일과 기본 프로필만 사용합니다. GitHub 저장소 연동 권한은 요청하지 않습니다."));
}
function loginPage(r){
 const message=r.query?.get("message"),next=r.query?.get("next"),nextMatch=typeof next==="string"?next.match(/^\/p\/([^/]+)(\/feedback)?$/i):null,safeSlug=nextMatch?decodeSlug(nextMatch[1]):null,safeNext=safeSlug?"/p/"+encodeURIComponent(safeSlug)+(nextMatch[2]||""):"",scoutFlow=Boolean(safeNext);
 return node("main","public-shell",node("section","public-card narrow",link("public-brand","/",node("span","brand-mark","BM"),"BuildMap"),node("div","auth-title",node("p","eyebrow",scoutFlow?"Scout account":"Builder account"),node("h1","",scoutFlow?"피드백을 남기기 위해 로그인":"다시 판단 흐름으로 돌아가기"),node("p","",scoutFlow?"External Feedback은 로그인 사용자만 작성할 수 있으며 제출 내용은 먼저 Builder 내부 검토로 들어갑니다.":"로그인하거나 새 Builder 계정을 만드세요.")),loginStatus(r),returnAfterLogin?toast("로그인하면 이전 화면으로 돌아갑니다.","success"):null,
   message==="password-recovery"?formAction("completePasswordRecoveryAction",r,[field("password","새 비밀번호","",{type:"password",min:8,max:128,required:true,autocomplete:"new-password"}),field("confirmPassword","새 비밀번호 확인","",{type:"password",min:8,max:128,required:true,autocomplete:"new-password"})],"비밀번호 변경"):
   message==="check-email"||message==="recovery-requested"?node("div","stack",node("p","muted",message==="check-email"?"이메일에 받은 8자리 인증번호를 입력하세요.":"이메일에 받은 복구 인증번호를 입력하세요."),formAction("verifyAuthEmailOtpAction",r,[hidden("purpose",message==="check-email"?"signup":"recovery"),field("email","이메일","",{type:"email",required:true,autocomplete:"email"}),field("token","8자리 인증번호","",{max:8,min:8,required:true,autocomplete:"one-time-code"})],"인증하기"),message==="check-email"?expand("인증 메일 다시 보내기",formAction("resendSignupOtpAction",r,[field("email","이메일","",{type:"email",required:true,autocomplete:"email"})],"다시 보내기")):null,button("#login","로그인 화면으로",true)):
   node("div","stack",socialLoginForm(r,safeNext),formAction("signInAction",r,[safeNext&&hidden("next",safeNext),field("email","이메일","",{type:"email",required:true,autocomplete:"email"}),field("password","비밀번호","",{type:"password",min:8,required:true,autocomplete:"current-password"}),checkbox("acceptUseNotice","회원가입 시 개인정보 처리 및 서비스 이용 안내를 확인했습니다."),node("div","row",link("muted","/privacy.html","개인정보 처리 안내"),link("muted","/terms.html","서비스 이용 안내")),node("div","row",submit("로그인",false,"signInAction"),submit("회원가입",true,"signUpAction"))],null),expand("비밀번호를 잊으셨나요?",formAction("requestPasswordRecoveryAction",r,[field("email","이메일","",{type:"email",required:true,autocomplete:"email"})],"복구 메일 요청"))),node("p","muted","공개한 기록은 외부에서 볼 수 있습니다. 개인정보나 비밀정보는 입력하지 마세요. 계정·개인정보 문의는 로그인 후 Dashboard에서 제출할 수 있습니다.")));
}

let currentController;
let sequence=0;
const routeSegments={project:"",decisions:"/decisions",workspace:"/workspace",review:"/workspace/review",evidence:"/evidence",feedback:"/feedback",outcomes:"/feedback/outcomes",integrations:"/integrations",...(discussionReviewEnabled?{discussion:"/discussion"}:{})};
function parseRoute(){
 const [raw,queryRaw]= (location.hash.slice(1)||"dashboard").split("?");
 const query=new URLSearchParams(queryRaw||"");
 if(["dashboard","projects","login"].includes(raw))return {page:raw,query};
 const match=/^([a-z-]+)\/([^/]+)$/i.exec(raw);
 if(!match)return null;
 const page=match[1],key=match[2];
 if(Object.hasOwn(routeSegments,page)&&id(key))return {page,projectId:key,query};
 if(["public","public-feedback"].includes(page)&&decodeSlug(key))return {page,publicSlug:decodeSlug(key),query};
 return null;
}
function statusView(message,detail,action){
  return node("main","public-shell",node("section","public-card narrow stack",link("public-brand","#dashboard",node("span","brand-mark","BM"),"BuildMap"),node("h1","",message),node("p","muted",detail),action));
}
function replaceView(view,busy=false){
 root.replaceChildren(view);root.setAttribute("aria-busy",String(busy));
 if(!busy)requestAnimationFrame(()=>{
  if(!view.isConnected)return;
  const nav=view.querySelector("nav.project-tabs"),active=nav?.querySelector('[aria-current="page"]');
  if(nav&&active&&nav.scrollWidth>nav.clientWidth){const a=active.getBoundingClientRect(),n=nav.getBoundingClientRect();if(a.left<n.left||a.right>n.right)nav.scrollLeft+=a.left-n.left-(nav.clientWidth-a.width)/2;}
  const heading=view.querySelector("h1");if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
 });
}
function safeError(status,route) {
  if(route?.page==="discussion"&&[403,404].includes(status))return statusView("논의에 접근할 수 없습니다.","초대를 수락했는지, 논의 참여가 종료된 것은 아닌지 확인해 주세요.",button("#dashboard","내 작업으로",true));
  const original=route?.projectId?projectHref(route.projectId)+(route.page==="decisions"?"/decisions":""):route?.page==="projects"?"/projects":"/dashboard";
  const actions=node("div","header-actions",button("#dashboard","Dashboard",true),button(original,"기존 화면 열기",true));
  if(status===403||status===404)return statusView("페이지를 열 수 없습니다.","접근 권한이 없거나 프로젝트를 찾을 수 없습니다.",actions);
  const retry=node("button","button","다시 시도");retry.type="button";retry.addEventListener("click",render);
  actions.prepend(retry);
  return statusView("불러오지 못했습니다.","잠시 후 다시 시도하거나 기존 화면을 이용해 주세요.",actions);
}
async function render(){
  const route=parseRoute(), number=++sequence;
  currentController?.abort();
  if(!route){replaceView(safeError(404,null));return;}
  if(route.page==="login"){replaceView(loginPage(route));document.title="Login · BuildMap";return;}
  currentController=new AbortController();
  const controller=currentController;
  replaceView(statusView("불러오는 중…","BuildMap"),true);
  try{
    const response=await fetch("/api/__migration-read/"+route.page+(route.projectId?"/"+route.projectId:route.publicSlug?"/"+encodeURIComponent(route.publicSlug):""),{method:"GET",credentials:"same-origin",cache:"no-store",redirect:"manual",signal:controller.signal,headers:{"Accept":"application/json"}});
    if(number!==sequence)return;
    if(response.status===401){requestReauthentication();return;}
    if(!response.ok){
      if(route.projectId&&[403,404].includes(response.status))for(const map of [formDrafts,pendingRequests])for(const key of map.keys()){if(JSON.parse(key)[1]===route.projectId)map.delete(key);}
      replaceView(safeError(response.status,route));return;
    }
    const data=await response.json();
    if(number!==sequence)return;
    if(!data||typeof data!=="object"||Array.isArray(data))throw new Error("invalid");
    const project=route.projectId?data.project:null;
    if(route.projectId&&(!project||id(project.id)!==route.projectId)){replaceView(safeError(404,route));return;}
    const renderer={dashboard,projects,project:overview,decisions,workspace,review,evidence,feedback,outcomes,integrations,discussion,public:publicProject,"public-feedback":publicFeedback}[route.page];
    if(route.publicSlug){if(!data.project||data.project.public_slug!==route.publicSlug){replaceView(safeError(404,route));return;}replaceView(renderer(data,route));}
    else if(route.page==="dashboard"&&data.needsBuilderSetup===true){replaceView(node("main","public-shell",node("section","public-card narrow stack",node("div","",node("p","eyebrow","Builder setup"),node("h1","","Builder 설정이 필요합니다."),node("p","muted","로그인 계정을 BuildMap의 User Profile과 Builder Profile에 연결합니다.")),miniForm("bootstrapAccountAction",{},{},"Builder 프로필 만들기",false))));}
    else {const content=renderer(data,route);replaceView(route.page==="discussion"&&data.discussion?.role!=="owner"?discussionMemberShell(data,content):shell(route,data.builderName,project,content));}
    document.title=(project?text(project.title):route.publicSlug?text(data.project.title):route.page==="projects"?"Projects":"Dashboard")+" · BuildMap";
    const decisionFocus=id(route.query?.get("decision")),noteFocus=id(route.query?.get("note")),threadFocus=id(route.query?.get("thread"));const target=decisionFocus?document.getElementById("decision-"+decisionFocus):noteFocus?document.getElementById("note-"+noteFocus):threadFocus?document.getElementById("thread-"+threadFocus):null;if(target)target.scrollIntoView({block:"start"});else window.scrollTo(0,0);
  }catch(error){if(number===sequence&&error?.name!=="AbortError")replaceView(safeError(500,route));}
}
window.addEventListener("hashchange",render);
window.addEventListener("pagehide",()=>{currentController?.abort();++sequence;replaceView(statusView("불러오는 중…","BuildMap"),true);});
window.addEventListener("pageshow",event=>{if(event.persisted)render();});
render();
