const fs=require("node:fs"),path=require("node:path"),http=require("node:http"),assert=require("node:assert/strict"),{performance}=require("node:perf_hooks"),zlib=require("node:zlib");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"C:/Users/hun/AppData/Roaming/npm/node_modules/playwright");
const BASE=process.argv[2],OPT=process.argv[3];assert.ok(BASE&&OPT,"pass baseline and candidate asset directories");
const dirs={base:path.resolve(BASE),opt:path.resolve(OPT)},projectId="11111111-1111-4111-8111-111111111111",actorId="22222222-2222-4222-8222-222222222222";
const project={project_id:projectId,builder_id:actorId,title:"Fixture project",display_name:"Fixture author",summary:"A private QA fixture only"};
const rows=Array.from({length:20},(_,i)=>({id:"33333333-3333-4333-8333-"+String(i+1).padStart(12,"0"),project_id:projectId,builder_id:actorId,project_title:project.title,display_name:project.display_name,body:"Fixture progress "+i,update_type:"progress",event_at:"2026-12-30T10:00:00Z",published_at:"2026-12-30T10:00:00Z",images:[]}));
const mime={".html":"text/html;charset=utf-8",".js":"text/javascript;charset=utf-8",".css":"text/css;charset=utf-8",".svg":"image/svg+xml",".png":"image/png"};
function asset(name,folder,res){const file=path.resolve(folder,name);if(!file.startsWith(folder+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();res.setHeader("Content-Type",mime[path.extname(file)]||"application/octet-stream");res.end(fs.readFileSync(file));}
async function main(){
 const servers={};for(const [key,folder] of Object.entries(dirs)){const s=http.createServer((req,res)=>{const target=new URL(req.url,"http://localhost").pathname;asset(target==="/community"?"community.html":target==="/fast"?"fast.html":target==="/"?"index.html":target.slice(1),folder,res)});await new Promise(r=>s.listen(0,"127.0.0.1",r));servers[key]=s}
 const browser=await chromium.launch({headless:true,executablePath:process.env.QA_CHROME||"C:/Program Files/Google/Chrome/Application/chrome.exe"});
 try{
 const results=[];
 for(const [key,server] of Object.entries(servers))for(const width of [390,1440])for(const target of ["latest","notifications"])for(let pass=0;pass<3;pass++){
  const page=await browser.newPage({viewport:{width,height:900}}),calls=[],errors=[];page.on("pageerror",e=>errors.push(e.message));
  const delays=150;await page.route("**/api/community/**",async route=>{const u=new URL(route.request().url()),name=u.pathname.replace("/api/community/","");calls.push(name+u.search);await new Promise(r=>setTimeout(r,delays));const payload=name==="context"?{authenticated:target==="notifications",projects:[],mediaEnabled:true}:name==="feed"?rows:name==="projects"?[project]:name.startsWith("updates/")?rows.slice(0,4):name==="notifications"?{unread_count:2,items:[]}:name==="saved-ids"?{projects:[],updates:[]}:[];try{await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(payload)})}catch{}});
  const start=performance.now();await page.goto("http://127.0.0.1:"+server.address().port+"/community#"+target);await page.locator('#community-root[aria-busy="false"]').waitFor();const ready=Math.round(performance.now()-start);
  if(target==="latest")assert.equal(await page.locator("article.update").count(),20);else assert.ok(await page.locator("h1").count());
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if(width===1440){await page.locator(".right .project-peek").waitFor();await page.waitForTimeout(180);}
  else {await page.waitForTimeout(300);if(key==="opt")assert.equal(calls.filter(x=>x.startsWith("projects?")).length,0);if(key==="opt"&&pass===0){await page.setViewportSize({width:1440,height:900});await page.locator(".right .project-peek").waitFor();assert.equal(calls.filter(x=>x.startsWith("projects?")).length,1);await page.setViewportSize({width:390,height:900});}}
  if(key==="opt"&&target==="notifications")assert.equal(calls.filter(x=>x.startsWith("notifications?")).length,1);
  assert.deepEqual(errors,[]);if(pass===0){fs.mkdirSync(".cloudflare/optimization-evidence",{recursive:true});await page.screenshot({path:".cloudflare/optimization-evidence/"+key+"-"+width+"-"+target+".png",fullPage:false})}
  results.push({key,width,target,pass,ready,calls});await page.close();
 }
 const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
 const summarized=[];for(const key of Object.keys(servers))for(const width of [390,1440])for(const target of ["latest","notifications"]){const r=results.filter(x=>x.key===key&&x.target===target&&x.width===width);summarized.push({key,width,target,medianReadyMs:median(r.map(x=>x.ready)),calls:r[1].calls});}
 const assets=Object.fromEntries(Object.entries(dirs).map(([key,folder])=>{const names=["__buildmap-community.js","__buildmap-community.css","__buildmap-fast.js","__buildmap-fast.css","__buildmap-static-home.css"];return [key,Object.fromEntries(names.map(n=>{const b=fs.readFileSync(path.join(folder,n));return [n,{raw:b.length,gzip:zlib.gzipSync(b,{level:9}).length}]}))]}));
 const result={summarized,assets,results};fs.writeFileSync(".cloudflare/optimization-evidence/results.json",JSON.stringify(result,null,2));console.log(JSON.stringify({summarized,assets},null,2));
 }finally{await browser.close();await Promise.all(Object.values(servers).map(s=>new Promise(r=>s.close(r))))}
}
main().catch(e=>{console.error(e);process.exit(1)})
