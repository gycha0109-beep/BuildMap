const { chromium }=require("playwright");
const assert=require("node:assert/strict");
const http=require("node:http"),path=require("node:path"),fs=require("node:fs");
const dir=path.resolve(".cloudflare/cutover-full-qa/assets"),out=path.resolve(process.env.SIMPLE_QA_OUT||".cloudflare/simple-workspace-qa");
fs.mkdirSync(out,{recursive:true});
const a="00000000-0000-4000-8000-000000000001",b="00000000-0000-4000-8000-000000000002",d="00000000-0000-4000-8000-000000000003";
const project={id:a,title:"동네 산책 지도",one_line_description:"쉽게 찾는 동네 산책 코스와 쉼터",lifecycle_status:"testing",visibility_status:"private",updated_at:"2026-12-30T09:00:00Z"};
const second={id:b,title:"작은 독서 기록 앱",one_line_description:"책을 읽고 생각을 저장하는 앱",lifecycle_status:"building",visibility_status:"private",updated_at:"2026-12-29T09:00:00Z"};
const decision={id:d,project_id:a,title:"지도에서 먼저 장소를 선택하기",card_type:"decision_changed",structured_summary:"지도에서 장소를 찾아 바로 상세 정보를 볼 수 있도록 합니다.",change_content:"목록보다 지도를 먼저 보여주는 방향으로 변경했습니다.",next_check:"모바일에서 장소 선택과 지도 이동이 자연스러운지 확인하기",approved_at:"2026-12-30T09:00:00Z",visibility_status:"internal",sensitivity_status:"normal"};
let pending=2,empty=false,forbidden=false;const sent=[];
const response=(r,status,value)=>{r.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"});r.end(JSON.stringify(value));};
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,"http://localhost"),p=url.pathname;
 if(p.startsWith("/api/__migration-read/")){
  const key=p.slice("/api/__migration-read/".length);
  if(forbidden)return response(res,401,{error:"AUTH_REQUIRED"});
  if(key==="dashboard")return response(res,200,{builderName:"가상 검수 사용자",projects:empty?[]:[project,second],recentDecisions:empty?[]:[decision],reviewCount:empty?0:pending,approvedCount:empty?0:1,accountRequests:[]});
  if(key==="projects")return response(res,200,{builderName:"가상 검수 사용자",projects:empty?[]:[project,second],archivedProjects:[]});
  if(key.endsWith(a))return response(res,200,{builderName:"가상 검수 사용자",project,latestDecision:decision,timelineCards:[decision],majorTurningPoints:0,majorTurningPointCards:[],reviewCount:pending,decisions:[decision],captures:[],hypotheses:[],cards:[],drafts:[],problem:{current_text:"동네 산책 장소를 쉽게 찾고 싶습니다."}});
  return response(res,404,{error:"NOT_FOUND"});
 }
 if(p.startsWith("/api/__migration-action/")){let body="";for await(const chunk of req)body+=chunk;sent.push({path:p,body:JSON.parse(body)});return response(res,200,{redirect:"/dashboard?updated=1"});}
 const file=path.join(dir,p==="/fast"||p==="/dashboard"?"fast.html":p==="/"?"index.html":p.slice(1));
 if(!file.startsWith(dir)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
 const ext=path.extname(file);res.writeHead(200,{"Content-Type":ext===".js"?"text/javascript":ext===".css"?"text/css":"text/html; charset=utf-8","Cache-Control":"no-store"});res.end(fs.readFileSync(file));
});
if(process.argv.includes("--serve")){server.listen(41732,"0.0.0.0",()=>console.log("Synthetic UI preview http://127.0.0.1:41732/fast#dashboard"));}else (async()=>{
 await new Promise(r=>server.listen(0,"127.0.0.1",r));const base="http://127.0.0.1:"+server.address().port;
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const errs=[],results=[];const ready=p=>p.locator("#fast-shell[aria-busy=false]").waitFor();
 const shot=async(p,n)=>{await ready(p);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"overflow "+n);await p.screenshot({path:path.join(out,n+".png"),fullPage:true});};
 try{for(const [width,height,name] of [[1440,1000,"desktop"],[390,844,"mobile"]]){
  const page=await browser.newPage({viewport:{width,height}});page.on("pageerror",e=>errs.push(e.message));page.on("request",r=>{assert.ok(r.url().startsWith(base),"external request unexpected")});
  pending=2;empty=false;forbidden=false;
  await page.goto(base+"/fast#dashboard");await ready(page);await page.getByRole("heading",{name:"내 작업",exact:true}).waitFor();
  assert.equal(await page.getByText("2개의 기록을 정리할 차례입니다.",{exact:true}).count(),1);
  assert.equal(await page.getByText("동네 산책 지도",{exact:true}).count()>0,true);
  assert.equal(await page.locator(".simple-workspace>details[open]").count(),0);
  await shot(page,"dashboard-"+name);
  await page.getByText("＋ 지금 있었던 일 빠르게 기록",{exact:true}).click();
  await page.locator('[name=body]').fill("가상 검수 기록");
  const form=page.locator('form[action="/api/__migration-action/captureFromDashboardAction"]');
  await form.getByRole("button",{name:"기록 저장"}).click();
  await page.waitForFunction(()=>location.hash.includes("dashboard")||location.pathname==="/dashboard");
  await ready(page);assert.equal(sent.at(-1).body.fields.body,"가상 검수 기록");
  assert.equal(sent.at(-1).body.fields.projectId,a);
  await page.locator(".simple-project-row").first().click();await ready(page);await page.getByRole("heading",{name:project.title,exact:true}).waitFor();
  assert.equal(await page.getByText("2개의 기록 정리하기",{exact:true}).count(),1);
  await shot(page,"project-"+name);
  const extra=page.locator(".simple-more-tabs");
  assert.equal(await extra.getAttribute("open"),null);
  await extra.locator("summary").click();assert.equal(await extra.getByRole("link",{name:"외부 연결"}).isVisible(),true);
  await extra.getByRole("link",{name:"근거 자료"}).click();await ready(page);assert.ok(page.url().includes("#evidence/"));
  pending=0;await page.goto(base+"/fast#project/"+a);await ready(page);
  await page.getByText(decision.next_check,{exact:true}).waitFor();
  await shot(page,"project-next-"+name);
  await page.getByText("프로젝트 설정",{exact:true}).click();assert.ok(await page.getByRole("button",{name:"저장",exact:true}).isVisible());assert.ok(await page.getByRole("link",{name:"공개 범위 설정"}).isVisible());
  empty=true;await page.goto(base+"/fast#dashboard");await ready(page);await page.getByText("아직 프로젝트가 없습니다.",{exact:true}).waitFor();await shot(page,"empty-"+name);
  forbidden=true;await page.goto(base+"/fast#dashboard");await page.getByRole("heading",{name:/다시 판단 흐름/}).waitFor();
  await page.close();results.push({name,width,height,result:"passed",fixture:true});
 }
 assert.equal(errs.length,0,JSON.stringify(errs));console.log(JSON.stringify({results,sentCaptureForms:sent.length,errors:errs,artifacts:out}));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
