
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict"),crypto=require("node:crypto"),fs=require("node:fs"),path=require("node:path");
const BASE="http://127.0.0.1:55466",out=process.env.COMMUNITY_QA_OUT||path.join(process.cwd(),".cloudflare","community-qa");
fs.mkdirSync(out,{recursive:true});
async function ready(p,selector="#community-root"){await p.locator(selector+'[aria-busy="false"]').waitFor({timeout:15000});}
async function visit(p,hash="latest"){await p.goto(BASE+"/community#"+hash);await ready(p);}
async function call(ctx,route,fields,method=fields===undefined?"GET":"POST"){return ctx.pages()[0].evaluate(async ({route,fields,method})=>{const r=await fetch(route,{method,credentials:"same-origin",headers:{"Content-Type":"application/json"},...(fields===undefined?{}:{body:JSON.stringify(fields)})});return {status:r.status,data:await r.json().catch(()=>null)}},{route,fields,method})}
const ok=r=>{assert.equal(r.status,200,JSON.stringify(r));assert.ok(r.data?.ok!==false,JSON.stringify(r));return r.data};
async function login(page,email){
 await page.goto(BASE+"/fast#login");await ready(page,"#fast-shell");
 const f=page.locator('form[action="/api/__migration-action/signInAction"]');
 await f.locator('[name=email]').fill(email);await f.locator('[name=password]').fill('synthetic-password');
 const [r]=await Promise.all([page.waitForResponse(x=>x.url().includes('/api/__migration-action/signInAction')&&x.request().method()==='POST'),f.locator('button[data-action=signInAction]').click()]);
 assert.equal(r.status(),200);assert.ok(!(await r.json()).redirect.includes("error="));
 await page.waitForURL(/#dashboard/);await ready(page,"#fast-shell");assert.ok(await page.getByRole('link',{name:/Community/}).count());
}
async function submit(page,form,action,fields={},waitText){
 for(const [name,value] of Object.entries(fields)){const el=form.locator('[name="'+name+'"]').first(),tag=await el.evaluate(e=>({tag:e.tagName,type:e.type}));if(tag.tag==="SELECT")await el.selectOption(value);else if(tag.type==="checkbox")await el.setChecked(value);else await el.fill(value);}
 const [r]=await Promise.all([page.waitForResponse(x=>x.url().endsWith('/api/community/'+action)&&x.request().method()==="POST"),form.locator('button[type=submit]').click()]);
 assert.equal(r.status(),200,action+" "+await r.text());const data=await r.json();assert.ok(data.ok!==false,JSON.stringify(data));if(waitText)await page.getByText(waitText,{exact:true}).first().waitFor({timeout:15000});return data;
}
async function fit(page){assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,"horizontal overflow");}
async function shot(page,name){await fit(page);await page.screenshot({path:path.join(out,name+".png"),fullPage:true});}
(async()=>{const browser=await chromium.launch({headless:true});try{
 const errors=[], make=async(w,h)=>{const ctx=await browser.newContext({viewport:{width:w,height:h}});await ctx.route("**/*",route=>new URL(route.request().url()).origin===BASE?route.continue():route.abort());const page=await ctx.newPage();page.on("pageerror",e=>errors.push(e.message));return {ctx,page}};
 const a=await make(1280,900),b=await make(390,844),c=await make(1280,900),guest=await make(390,844);
 await visit(guest.page);assert.equal((await call(guest.ctx,"/api/community/context")).data.authenticated,false);assert.equal((await call(guest.ctx,"/api/community/follow",{kind:"project",targetId:crypto.randomUUID(),follow:true})).status,401);
 await login(a.page,"developera@fixture.invalid");await login(b.page,"developerb@fixture.invalid");await login(c.page,"developerc@fixture.invalid");
 const create=async(ctx,title)=>{const d=ok(await call(ctx,"/api/__migration-action/createProjectAction",{fields:{title,description:"Synthetic QA, private raw project explanation",requestId:crypto.randomUUID()}}));return d.redirect.split("/")[2]};
 const publish=async(ctx,id,enabled=true)=>{const d=ok(await call(ctx,"/api/__migration-action/"+(enabled?"publishProjectAction":"unpublishProjectAction"),{projectId:id,fields:{}}));assert.ok(!d.redirect.includes("error="));};
 const first=await create(a.ctx,"QA Atlas — private original"),second=await create(b.ctx,"QA Bloom — private original"),third=await create(c.ctx,"QA Hidden — private original");await publish(a.ctx,first);await publish(b.ctx,second);
 await visit(a.page,"settings");let f=a.page.locator("form").filter({has:a.page.locator('[name=displayName]')});
 await submit(a.page,f,"profile-settings",{enabled:true,displayName:"Atlas Studio",bio:"가상 개발자 · 제품 탐색 실험"});await ready(a.page);
 f=a.page.locator("form").filter({has:a.page.locator('[name=projectId][value="'+first+'"]')});
 await f.locator('[name=title]').fill("Atlas · 지도 탐색 도구");await f.locator('[name=summary]').fill("공개용 설명: 현장 탐색 흐름을 개선합니다.");await f.locator('[name=enabled]').check();assert.ok(await f.getByText("다른 사람에게 보이는 내용 미리보기").count());
 await submit(a.page,f,"project-settings",{});await ready(a.page);
 for(const [ctx,displayName] of [[b.ctx,"Bloom Lab"],[c.ctx,"Cedar Works"]])ok(await call(ctx,"/api/community/profile-settings",{enabled:true,displayName,bio:"가상 검수 프로필"}));
 ok(await call(b.ctx,"/api/community/project-settings",{projectId:second,enabled:true,title:"Bloom · 독립 일정 도구",summary:"공개 일정 실험"}));
 assert.equal((await call(c.ctx,"/api/community/project-settings",{projectId:third,enabled:true,title:"Should stay hidden",summary:"no"})).status,400);
 assert.equal((await call(b.ctx,"/api/community/project-settings",{projectId:first,enabled:true,title:"stolen",summary:"no"})).status,403);
 await visit(a.page,"latest");const composer=a.page.locator(".composer-detail");await composer.locator("summary").click();
 const post=await submit(a.page,composer.locator("form"),"publish-update",{projectId:first,updateType:"milestone",stage:"testing",body:"지도 검색 첫 번째 검증 완료",eventAt:"2026-12-29"},"지도 검색 첫 번째 검증 완료");
 const secondPost=ok(await call(a.ctx,"/api/community/publish-update",{projectId:first,updateType:"decision",stage:"building",body:"검색 결과를 거리 대신 실제 이동 흐름으로 정렬합니다.",eventAt:"2026-12-28",requestId:crypto.randomUUID()}));
 const bPost=ok(await call(b.ctx,"/api/community/publish-update",{projectId:second,updateType:"progress",stage:"building",body:"일정 바꾸기 동작을 정리했습니다.",requestId:crypto.randomUUID()}));
 await visit(b.page,"latest");await b.page.getByText("지도 검색 첫 번째 검증 완료",{exact:true}).waitFor();await fit(b.page);
 const meA=ok(await call(a.ctx,"/api/community/context")),meB=ok(await call(b.ctx,"/api/community/context")),meC=ok(await call(c.ctx,"/api/community/context"));
 assert.ok(meA.builder_id&&meB.builder_id&&meC.builder_id&&new Set([meA.builder_id,meB.builder_id,meC.builder_id]).size===3);
 await visit(b.page,"profile/"+meA.builder_id);await Promise.all([b.page.waitForResponse(x=>x.url().endsWith("/api/community/follow")&&x.request().method()==="POST"),b.page.getByRole("button",{name:"개발자 팔로우",exact:true}).click()]);await ready(b.page);
 assert.ok(ok(await call(b.ctx,"/api/community/context")).person_follows.includes(meA.builder_id));
 await visit(b.page,"project/"+first);await Promise.all([b.page.waitForResponse(x=>x.url().endsWith("/api/community/follow")&&x.request().method()==="POST"),b.page.getByRole("button",{name:"프로젝트 팔로우",exact:true}).click()]);await ready(b.page);
 assert.ok(ok(await call(b.ctx,"/api/community/context")).project_follows.includes(first));
 await visit(b.page,"following");assert.ok(await b.page.getByText("지도 검색 첫 번째 검증 완료",{exact:true}).count());
 const card=b.page.locator("article.update").filter({hasText:"지도 검색 첫 번째 검증 완료"});await card.getByRole("button",{name:/댓글/}).click();
 const commentForm=card.locator(".comments form");const comment=await submit(b.page,commentForm,"comment",{body:"지도 검색 화면을 모바일에서 먼저 확인하면 좋겠어요."},"지도 검색 화면을 모바일에서 먼저 확인하면 좋겠어요.");
 assert.equal((await call(c.ctx,"/api/community/edit-update",{projectId:first,updateId:post.id,updateType:"change",stage:"testing",body:"unauthorized",requestId:crypto.randomUUID()})).status,403);
 assert.equal((await call(c.ctx,"/api/community/delete-comment",{id:comment.id})).status,403);
 ok(await call(c.ctx,"/api/community/report",{kind:"comment",id:comment.id,reason:"합성 QA 검수 신고"}));
 assert.equal((await call(b.ctx,"/api/community/reports/"+first)).status,403);
 let reports=ok(await call(a.ctx,"/api/community/reports/"+first));assert.equal(reports.length,1);assert.ok(!("reporter_id" in reports[0]));
 await visit(a.page,"project/"+first);await a.page.getByText("합성 QA 검수 신고",{exact:true}).waitFor();
 await shot(a.page,"project-owner-desktop");await shot(b.page,"following-mobile");
 await a.page.getByRole("button",{name:"댓글 숨기기",exact:true}).click();const [moderation]=await Promise.all([a.page.waitForResponse(x=>x.url().endsWith("/api/community/moderate-comment")&&x.request().method()==="POST"),a.page.locator("dialog").getByRole("button",{name:"확인",exact:true}).click()]);assert.equal(moderation.status(),200);assert.equal((await moderation.json()).ok,true);await ready(a.page);
 assert.equal(ok(await call(b.ctx,"/api/community/comments/"+first+"?updateId="+post.id)).length,0);
 ok(await call(a.ctx,"/api/community/resolve-report",{reportId:reports[0].id}));
 const retryId=crypto.randomUUID(),fields={projectId:first,updateType:"change",stage:"testing",body:"중복 방지 검수",requestId:retryId};
 const retry=await Promise.all([call(a.ctx,"/api/community/publish-update",fields),call(a.ctx,"/api/community/publish-update",fields)]);assert.equal(ok(retry[0]).id,ok(retry[1]).id);
 await visit(a.page,"latest");await shot(a.page,"feed-desktop");await visit(b.page,"latest");await shot(b.page,"feed-mobile");await visit(b.page,"discover");await shot(b.page,"discover-mobile");await visit(a.page,"profile/"+meA.builder_id);await shot(a.page,"profile-desktop");
 const profileTimeline=ok(await call(guest.ctx,"/api/community/profile-updates/"+meA.builder_id));assert.ok(profileTimeline.some(x=>x.id===post.id)&&profileTimeline.some(x=>x.id===secondPost.id));
 assert.ok(!JSON.stringify(profileTimeline).includes("private original"));
 ok(await call(a.ctx,"/api/community/block",{builderId:meC.builder_id,block:true}));assert.equal((await call(c.ctx,"/api/community/profile/"+meA.builder_id)).status,404);
 assert.equal(ok(await call(c.ctx,"/api/community/feed?mode=latest")).some(x=>x.builder_id===meA.builder_id),false);
 await publish(a.ctx,first,false);assert.equal((await call(guest.ctx,"/api/community/project/"+first)).status,404);
 assert.equal(ok(await call(b.ctx,"/api/community/feed?mode=latest")).some(x=>x.project_id===first),false);
 assert.equal((await call(b.ctx,"/api/community/comment",{projectId:first,updateId:post.id,body:"not allowed",requestId:crypto.randomUUID()})).status,403);
 await publish(a.ctx,first,true);assert.equal((await call(guest.ctx,"/api/community/project/"+first)).status,404);
 // Re-enable only this synthetic project so the local review remains useful.
 ok(await call(a.ctx,"/api/community/project-settings",{projectId:first,enabled:true,title:"Atlas · 지도 탐색 도구",summary:"공개용 설명: 현장 탐색 흐름을 개선합니다."}));
 await visit(a.page,"settings");await shot(a.page,"settings-desktop");
 assert.equal(errors.length,0,JSON.stringify(errors));console.log(JSON.stringify({pass:true,actors:3,guest:true,desktop:true,mobile:true,tests:"login,explicit public preview,publish,profile timeline,following,comments,report owner moderation,block,cross-owner rejection,duplicate replay,private transition,re-publish opt-in",artifacts:out}));
 }finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});

