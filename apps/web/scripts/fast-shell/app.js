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
const lifecycleLabels = Object.freeze({builder_draft:"Builder Draft",active:"Active",paused:"Paused",completed:"Completed"});
const visibilityLabels = Object.freeze({private:"Private",unlisted:"Unlisted",public:"Public"});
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
const readOnly = href => node("div","alert",node("div","row",node("span","",node("strong","","읽기 전용")," · 빠른 화면입니다. 작성 및 변경은 기존 화면에서 진행하세요."),button(href,"기존 화면 열기",true)));

function navLink(icon,title,href,active=false,cls="nav-link") {
  const a=link(cls+(active?" active":""),href,icon&&node("span","nav-icon",icon),title);
  if(active)a.setAttribute("aria-current","page");
  return a;
}
function shell(route,builderName,project,content) {
  const name=text(builderName).trim()||"Builder", projectId=project&&id(project.id);
  const original=projectId?projectHref(projectId)+(route.page==="decisions"?"/decisions":""):route.page==="projects"?"/projects":"/dashboard";
  const globals=node("nav","nav-group",node("span","nav-label","BuildMap"),
    navLink("D","Dashboard",routeHref("dashboard"),route.page==="dashboard"),
    navLink("P","Projects",routeHref("projects"),route.page==="projects"));
  globals.setAttribute("aria-label","Global navigation");
  let current=null;
  if(projectId){
    const p=projectHref(projectId);
    current=node("nav","nav-group",node("span","nav-label","Current project"),
      navLink("O","Overview",routeHref("project",projectId),route.page==="project"),
      navLink("C","Capture",p+"/workspace"),navLink("R","Review",p+"/workspace/review"),
      navLink("✓","Decisions",routeHref("decisions",projectId),route.page==="decisions"));
    current.setAttribute("aria-label","Project navigation");
  }
  const sidebar=node("aside","sidebar",link("brand",routeHref("dashboard"),node("span","brand-mark","BM"),"BuildMap"),
    projectId&&node("div","sidebar-project-name",project.title),
    node("div","sidebar-scroll",globals,current),
    node("div","sidebar-footer",node("div","builder-chip",node("span","builder-avatar",Array.from(name)[0]?.toUpperCase()||"B"),node("div","builder-copy",node("strong","",name),node("small","","Builder"))),
      link("sidebar-signout","/dashboard","계정 / 로그아웃 관리")));
  return node("div","app-shell",sidebar,node("main","app-main",node("div","app-content",node("div","page-stack",readOnly(original),content))));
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

function dashboard(data) {
  const projects=list(data.projects), recent=list(data.recentDecisions);
  const latest=projects.find(p=>id(p.id));
  const projectById=new Map(projects.filter(p=>id(p.id)).map(p=>[p.id,p]));
  const capture=latest?node("section","editor-card",sectionHead("Quick capture","지금 프로젝트에서 무슨 일이 있었나요?","구현 중 발견, 사용자 반응, 고민, 방향 변경을 그대로 적으세요. 원문은 AI 처리 전에 먼저 보존됩니다.",badge("AI triage","ai")),
    node("div","stack",node("div","subpanel",node("p","section-kicker","Project"),node("strong","",latest.title),node("p","muted","작성은 기존 Capture 화면에서 그대로 이어집니다.")),
      node("div","row save-row",button(projectHref(latest.id)+"/workspace","Capture 남기기"),muted("단순 작업은 보관하고, 중요한 판단만 Review로 보냅니다."))))
    :node("section","hero-card",node("p","eyebrow","Start capturing"),node("h2","","첫 프로젝트를 만들고 바로 Capture를 시작하세요."),node("p","","Problem이나 Hypothesis를 먼저 정리할 필요 없이, 만드는 과정에서 생긴 일을 그대로 남기면 됩니다."),button("/projects","프로젝트 만들기"));
  const timeline=recent.length?node("div","timeline",recent.map(decision=>node("div","timeline-item",date(decision.approved_at)&&node("time","",date(decision.approved_at)),id(decision.project_id)?link("",routeHref("decisions",decision.project_id),node("strong","",decision.title)):node("strong","",decision.title),node("p","",projectById.get(decision.project_id)?.title||"Project")))):empty("아직 Decision이 없습니다.","Capture에서 중요한 판단이 생기면 Review를 거쳐 이곳에 쌓입니다.");
  return node("div","page-stack",pageHeader("Builder dashboard","중요한 판단을 놓치지 마세요.","정리하지 말고 먼저 남기세요. BuildMap이 의미 있는 판단 후보만 Review로 올립니다.",button(routeHref("projects"),"프로젝트 관리",true)),
    capture,node("div","metric-grid",metric("Projects",projects.length,"진행 중 프로젝트"),metric("Open Review",count(data.reviewCount),"Builder 확인 필요"),metric("Decisions",count(data.approvedCount),"공식 판단 기록")),
    node("div","dashboard-grid",surface("Projects","최근 프로젝트","",button(routeHref("projects"),"전체 보기",true),projectItems(projects,4)),surface("Decision timeline","최근 공식 판단","",null,timeline)));
}

function projects(data) {
  const rows=list(data.projects);
  return node("div","page-stack",pageHeader("Projects","프로젝트","프로젝트를 만들면 바로 Capture를 시작할 수 있습니다. 문제 정의나 가설을 먼저 작성할 필요는 없습니다.",button(routeHref("dashboard"),"Dashboard",true)),
    node("div","projects-layout",surface("Project index","내 프로젝트","최근 변경 순으로 표시됩니다.",badge(rows.length+" projects","primary"),projectItems(rows)),
      surface("New project","이름만 정하고 시작하세요","생성 직후 Capture로 이동합니다. 프로젝트 설명은 필요할 때만 짧게 남기면 됩니다.",null,node("p","muted","프로젝트 생성은 기존 화면에서 진행합니다."),button("/projects","프로젝트 만들기"))));
}

function projectHeader(project,route) {
  const p=projectHref(project.id);
  const tabs=[["Overview",routeHref("project",project.id),"project"],["Capture",p+"/workspace"],["Review",p+"/workspace/review"],["Decisions",routeHref("decisions",project.id),"decisions"],["Evidence",p+"/evidence"],["Feedback",p+"/feedback"],["Outcomes",p+"/feedback/outcomes"],["Integrations",p+"/integrations"]];
  const nav=node("nav","project-tabs",tabs.map(([title,href,page])=>navLink("",title,href,page===route.page,"project-tab")));
  nav.setAttribute("aria-label","Project sections");
  const publicHref=project.visibility_status==="public"&&typeof project.public_slug==="string"&&/^[a-z0-9][a-z0-9_-]{0,200}$/i.test(project.public_slug)?"/p/"+encodeURIComponent(project.public_slug):null;
  return [node("header","project-header",node("div","",node("p","eyebrow","Project"),node("h1","",project.title),node("p","project-description",text(project.one_line_description)||"설명 없음"),node("div","project-meta",badge(label(lifecycleLabels,project.lifecycle_status),"primary"),badge(label(visibilityLabels,project.visibility_status)))),
    publicHref&&node("div","header-actions",button(publicHref,"Public Map ↗",true))),nav];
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
    empty("아직 공식 Current Direction이 없습니다.","중요한 판단을 Capture하고 Decision으로 확정하면 현재 방향이 자동으로 나타납니다.",button(projectHref(projectId)+"/workspace","첫 Capture 남기기")));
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
  const project=data.project,p=projectHref(project.id),latest=data.latestDecision||null,points=list(data.majorTurningPoints),timeline=list(data.timelineCards),current=direction(latest);
  const latestMetric=link("metric-card project-row-link",routeHref("decisions",project.id),node("span","metric-label","Latest Decision"),
    styled(node("strong","",text(latest?.title)||"아직 Decision 없음"),"fast-latest-value"),
    node("span","metric-note",date(latest?.approved_at)||"첫 공식 판단을 남겨보세요."));
  const timelineView=timeline.length?node("div","timeline",timeline.map(card=>node("div","timeline-item",date(card.approved_at)&&node("time","",date(card.approved_at)),card.importance==="major_turning_point"&&styled(node("div","",badge("주요 전환점","review")),"fast-point-gap"),node("strong","",card.title),node("p","",label(cardTypeLabels,card.card_type)," — ",direction(card)))),current&&node("div","timeline-item",node("time","","현재"),node("strong","","Current direction"),node("p","",current))):
    empty("아직 Decision Timeline이 비어 있습니다.","Capture에서 중요한 판단을 남기면 프로젝트의 변화 흐름이 만들어집니다.");
  return node("div","page-stack",projectHeader(project,route),rowHead("Project overview","프로젝트가 여기까지 온 이유","현재 방향과 그 방향을 만든 주요 Decision을 한눈에 확인합니다.",button(p+"/workspace","Capture 남기기")),
    currentDirection(latest,project.id,true),
    node("div","form-grid-3",latestMetric,metric("Open Review",count(data.reviewCount),data.reviewCount>0?"Builder 확인이 필요한 판단 후보":"검토 대기 항목 없음",p+"/workspace/review"),metric("Major Turning Points",points.length,"프로젝트 방향을 크게 바꾼 공식 판단",routeHref("decisions",project.id))),
    node("div","overview-grid",surface("Project map preview","How this project got here","최근 공식 판단을 오래된 순서부터 현재 방향까지 이어서 봅니다.",button(routeHref("decisions",project.id),"전체 Project Map",true),timelineView),
      styled(node("div","page-stack",surface("Latest decision","최근 공식 판단","",null,latest?decisionCard(latest,true):empty("아직 승인된 판단이 없습니다.","Review에서 AI Candidate를 확인하고 Decision으로 기록하세요.")),
        surface("Major turning points","주요 전환점","",badge(points.length,"review"),pointList(points,4)),
        surface("Project context","현재 문제","",button(p+"/workspace","Context 열기",true),data.problem?node("div","",node("p","detail-value",data.problem.current_text),date(data.problem.updated_at)&&styled(meta("마지막 저장 "+date(data.problem.updated_at)),"fast-context-date")):empty("현재 문제는 선택 입력입니다.","필요할 때 Project Context에서 문제와 가설을 보완할 수 있습니다."))),"fast-side-gap")));
}

function decisions(data,route) {
  const project=data.project,p=projectHref(project.id),rows=list(data.decisions),latest=rows.at(-1)||null,points=rows.filter(card=>card.importance==="major_turning_point"),current=direction(latest);
  const published=rows.filter(card=>card.visibility_status==="published"&&card.sensitivity_status==="normal"),sensitive=rows.filter(card=>card.sensitivity_status==="sensitive"),isPublic=project.visibility_status==="public";
  const publicHref=isPublic&&typeof project.public_slug==="string"&&/^[a-z0-9][a-z0-9_-]{0,200}$/i.test(project.public_slug)?"/p/"+encodeURIComponent(project.public_slug):null;
  const publication=surface("Publication","Public Project Map","프로젝트 공개 여부와 외부에 보여줄 공식 Decision을 Builder가 직접 선택합니다. 공개 화면에는 승인됨 + 공개됨 + 민감 정보 없음 Decision만 나타납니다.",
    node("div","header-actions",badge(isPublic?"Project public":"Project private",isPublic?"success":"neutral"),badge(published.length+" public decisions","primary"),sensitive.length>0&&badge(sensitive.length+" sensitive","danger")),
    node("div","subpanel",node("div","row",node("div","",node("strong","",isPublic?"현재 외부에서 읽을 수 있습니다.":"현재 Builder에게만 보입니다."),node("p","muted","공개 설정은 기존 Decisions 화면에서 관리합니다.")),node("div","header-actions",publicHref&&button(publicHref,"Public Map 열기 ↗",true),button(p+"/decisions","공개 설정 관리",true)))),
    rows.length?styled(node("div","stack",node("div","",node("strong","","Decision 공개 상태"),node("p","section-help","공식 기록의 공개 상태와 민감도를 확인합니다.")),node("ul","compact-list",rows.map(card=>node("li","compact-item",node("p","",card.title),node("div","metadata-row",label(cardTypeLabels,card.card_type),date(card.approved_at),card.sensitivity_status==="sensitive"?badge("Sensitive · hidden","danger"):card.visibility_status==="published"?badge("Public","success"):card.visibility_status==="publishable"?badge("Publishable","primary"):badge("Internal")))))),"fast-publications-gap"):null);
  const cards=rows.length?styled(node("div","timeline",rows.map((card,index)=>{
    const item=node("div","timeline-item",styled(node("div","metadata-row","Decision "+(index+1)+" / "+rows.length,card.visibility_status==="published"&&card.sensitivity_status==="normal"?badge("Public","success"):card.sensitivity_status==="sensitive"?badge("Sensitive","danger"):badge("Internal")),"fast-card-meta"),decisionCard(card));
    if(id(card.id))item.id="decision-"+card.id;
    return item;
  }),current&&node("div","timeline-item",node("time","","현재"),node("strong","","Current direction"),node("p","",current))),"fast-timeline-gap"):null;
  const history=rows.length?[currentDirection(latest,project.id,false),node("div","overview-grid",surface("Decision timeline","How this project got here","첫 공식 판단부터 현재 방향까지 하나의 연속된 변화 흐름으로 읽습니다.",null,cards),
    styled(node("div","page-stack",surface("Major turning points","큰 방향 전환만 빠르게 보기","전체 기록을 읽기 전에 프로젝트의 큰 변곡점부터 훑을 수 있습니다.",badge(points.length,"review"),pointList(points,Infinity,cardId=>document.getElementById("decision-"+cardId)?.scrollIntoView({behavior:"smooth",block:"start"}))),
      surface("Latest decision","현재 방향을 만든 마지막 판단","",null,decisionCard(latest,true))),"fast-side-gap"))]:
    empty("아직 공식 판단이 없습니다.","Review에서 판단 후보를 확인하고 기록하면 프로젝트의 Decision History가 여기서 시작됩니다.",button(p+"/workspace/review","Review 열기"));
  return node("div","page-stack",projectHeader(project,route),rowHead("Project map","왜 지금 이렇게 되었는가","공식 Decision을 오래된 순서부터 현재 방향까지 이어서 읽습니다. 큰 방향 전환은 주요 전환점으로 따로 표시합니다.",node("div","header-actions",badge(rows.length+" decisions","success"),badge(points.length+" turning points","review"),button(p+"/workspace/review","Review",true))),publication,history);
}

let currentController;
let sequence=0;
function parseRoute(){
  const hash=location.hash.slice(1)||"dashboard";
  if(hash==="dashboard"||hash==="projects")return {page:hash};
  const match=/^(project|decisions)\/([0-9a-f-]+)$/i.exec(hash);
  return match&&id(match[2])?{page:match[1].toLowerCase(),projectId:match[2]}:null;
}
function statusView(message,detail,action){
  return node("main","public-shell",node("section","public-card narrow stack",link("public-brand","#dashboard",node("span","brand-mark","BM"),"BuildMap"),node("h1","",message),node("p","muted",detail),action));
}
function replaceView(view,busy=false){root.replaceChildren(view);root.setAttribute("aria-busy",String(busy));}
function safeError(status,route) {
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
  currentController=new AbortController();
  const controller=currentController;
  replaceView(statusView("불러오는 중…","BuildMap · 읽기 전용"),true);
  try{
    const response=await fetch("/api/__migration-read/"+route.page+(route.projectId?"/"+route.projectId:""),{method:"GET",credentials:"same-origin",cache:"no-store",redirect:"manual",signal:controller.signal,headers:{"Accept":"application/json"}});
    if(number!==sequence)return;
    if(response.status===401){location.replace("/login");return;}
    if(!response.ok){replaceView(safeError(response.status,route));return;}
    const data=await response.json();
    if(number!==sequence)return;
    if(!data||typeof data!=="object"||Array.isArray(data))throw new Error("invalid");
    const project=route.projectId?data.project:null;
    if(route.projectId&&(!project||id(project.id)!==route.projectId)){replaceView(safeError(404,route));return;}
    const content=route.page==="dashboard"?dashboard(data):route.page==="projects"?projects(data):route.page==="project"?overview(data,route):decisions(data,route);
    replaceView(shell(route,data.builderName,project,content));
    document.title=(project?text(project.title):route.page==="projects"?"Projects":"Dashboard")+" · BuildMap";
    window.scrollTo(0,0);
  }catch(error){if(number===sequence&&error?.name!=="AbortError")replaceView(safeError(500,route));}
}
window.addEventListener("hashchange",render);
window.addEventListener("pagehide",()=>{currentController?.abort();++sequence;replaceView(statusView("불러오는 중…","BuildMap · 읽기 전용"),true);});
window.addEventListener("pageshow",event=>{if(event.persisted)render();});
render();
