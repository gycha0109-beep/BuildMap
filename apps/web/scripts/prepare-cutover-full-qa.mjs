import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import { minify } from 'terser';
import { transform } from 'lightningcss';
const release=process.argv.includes("--release");
const communityRelease=release&&process.argv.includes("--community-release");
const discussionRelease=release&&process.argv.includes("--discussion-release");
const mediaRelease=communityRelease&&process.argv.includes("--media-release");
const communityReview=process.argv.includes("--community-review")||communityRelease;
if(process.argv.includes("--community-review")&&release)throw new Error("Community review cannot use live release flag");
const providers=(process.argv.find(a=>a.startsWith("--social="))??(release?"--social=google,github":"--social=")).slice(9).split(",").filter(Boolean);assert.ok(providers.every(p=>["google","github"].includes(p))&&new Set(providers).size===providers.length);
const source=path.resolve('.cloudflare/cutover-provider-stage');
const out=path.resolve('.cloudflare/cutover-full-qa');const assets=path.join(out,'assets');
const config=JSON.parse(fs.readFileSync(path.join(source,'wrangler.json'),'utf8'));
assert.equal(config.name,'buildmap-connected-preview');assert.equal(config.vars.BUILDMAP_APP_ORIGIN,'https://buildmap-connected-preview.gycha0109.workers.dev');
fs.mkdirSync(assets,{recursive:true});for(const name of ['index.html','fast.html','__buildmap-static-home.css','__buildmap-fast.css','_headers'])fs.copyFileSync(path.join(source,'assets',name),path.join(assets,name));
fs.copyFileSync("scripts/fast-shell-expanded/index.html",path.join(assets,"fast.html"));
// The editable brand drawing is now retained under docs/branding, never published.
fs.rmSync(path.join(assets,"__buildmap-brand-og-source.svg"),{force:true});
for(const f of fs.readdirSync("public").filter(x=>x.startsWith("__buildmap-brand-")))fs.copyFileSync(path.join("public",f),path.join(assets,f));
fs.copyFileSync(path.resolve('scripts/fast-shell-expanded/styles.css'),path.join(assets,'__buildmap-fast.css'));
let js=fs.readFileSync('scripts/fast-shell-expanded/app.js','utf8').replace('const socialLoginProviders=[];',`const socialLoginProviders=${JSON.stringify(providers)};`);
const old='function replaceView(view,busy=false){root.replaceChildren(view);root.setAttribute("aria-busy",String(busy));}';if(!release&&!communityReview)assert.ok(js.includes(old));
if(!release&&!communityReview)js=js.replace(old,'function replaceView(view,busy=false){root.replaceChildren(view);root.setAttribute("aria-busy",String(busy));if(!busy){const notice=document.createElement("div");notice.textContent="운영 전 검수판: 기존 데이터는 그대로 유지되며 AI 자동 분류는 비활성 상태입니다.";notice.setAttribute("role","status");notice.className="alert";root.prepend(notice);}}');
// Initial release is manual-first. Existing already-created AI drafts remain reviewable, no new AI request is exposed.
js=js.replace('formAction("captureAndAssessAction",r,','formAction("createRoughNoteAction",r,').replaceAll('"정리하기"','"기록 저장"');
js=js.replace('retry.length?surface("Retry",','false?surface("Retry",');
js=js.replace('AI 이용 한도가 끝났거나 보류된 기록도 직접 정리할 수 있습니다.','기록한 내용을 직접 정리하고 판단 유형을 선택할 수 있습니다.');
js=js.replace('AI 분류를 사용할 수 없습니다. 관찰은 직접 확인할 수 있습니다.','자동 분류는 준비 중입니다. 관찰은 직접 확인할 수 있습니다.');
// Public copy and current-entry actions must not promise AI at zero-cost launch.
for(const [before,after] of [
 ['원문은 AI 처리 전에 먼저 보존됩니다.','원문은 먼저 안전하게 보존됩니다.'],
 ['badge("AI triage","ai")','badge("기록","primary")'],
 ['직접 판단 기록 또는 AI 판단 후보를 Review에서 확인할 수 있습니다.','Review에서 직접 판단 기록을 작성할 수 있습니다.'],
 ['Review에서 AI Candidate를 확인하고 Decision으로 기록하세요.','Review에서 직접 판단을 기록하고 Decision으로 확정하세요.'],
 ['AI가 중요하다고 제안한 판단 후보만 검토하고 공식 기록으로 확정합니다.','직접 입력하거나 기존에 준비된 판단 후보를 검토하고 공식 기록으로 확정합니다.'],
 ['Feedback → Capture → AI Candidate → 공식 Decision','Feedback → Capture → Review → 공식 Decision'],
 ['preview + AI triage are ephemeral','read-only preview'],
 ['AI 분류를 사용할 수 없습니다. 관찰은 직접 확인할 수 있습니다.','관찰 내용을 확인하고 필요한 근거를 직접 기록하세요.']
])js=js.replaceAll(before,after);
for(const page of ["privacy.html","terms.html"])fs.copyFileSync(path.resolve("scripts/fast-shell-expanded",page),path.join(assets,page));
const homePath=path.join(assets,'index.html');
let home=fs.readFileSync(homePath,'utf8').replace('AI Review','Review').replace('프로젝트에서 있었던 일을 편하게 남기면 BuildMap이 의미 있는 판단 후보만 골라 구조화하고, Builder가 공식 Decision으로 확정합니다.','프로젝트에서 있었던 일을 편하게 남기고, 중요한 판단을 직접 정리해 공식 Decision으로 확정합니다.');
if(!home.includes('href="/privacy.html"')) home=home.replace("</div></section></main>","<p><a href=\"/privacy.html\">개인정보 처리 안내</a> · <a href=\"/terms.html\">서비스 이용 안내</a></p></div></section></main>");
if(communityRelease&&!home.includes('href="/community"'))home=home.replace('첫 Capture 남기기</a>','첫 Capture 남기기</a> <a class="button secondary" href="/community">개발 커뮤니티 둘러보기</a>');
const brandMeta='<link rel="icon" type="image/svg+xml" href="/__buildmap-brand-icon.svg"><link rel="icon" type="image/png" sizes="32x32" href="/__buildmap-brand-favicon-32.png"><meta property="og:title" content="BuildMap"><meta property="og:image" content="'+config.vars.BUILDMAP_APP_ORIGIN+'/__buildmap-brand-og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">';
home=home.replace('<span class="brand-mark">BM</span>','<span class="brand-mark" aria-hidden="true"></span>').replace('</head>',brandMeta+'</head>');
fs.appendFileSync(path.join(assets,"__buildmap-static-home.css"),'\n.brand-mark{background:url("/__buildmap-brand-mark.svg") center/contain no-repeat!important;color:transparent!important}\n');
fs.writeFileSync(homePath,home);
if(release){
 const fastPath=path.join(assets,'fast.html');
 fs.writeFileSync(fastPath,fs.readFileSync(fastPath,'utf8').replace('BuildMap · 독립 검수','BuildMap').replace('빠른 읽기 화면에는 JavaScript가 필요합니다.','BuildMap을 사용하려면 JavaScript가 필요합니다.'));
 js=js.replaceAll('BuildMap · 읽기 전용','BuildMap').replace('node("div","fast-fallback",link("muted",original,"기존 화면 열기 ↗")),','').replace(',button(original,"기존 화면 열기",true)','').replace('잠시 후 다시 시도하거나 기존 화면을 이용해 주세요.','잠시 후 다시 시도해 주세요.');
}

if(communityReview){
 js=js.replace('const communityReviewEnabled=false;', 'const communityReviewEnabled=true;');
 const community=path.resolve('scripts/community-preview');
 for(const [src,dest] of [['index.html','community.html'],['app.js','__buildmap-community.js'],['styles.css','__buildmap-community.css']])fs.copyFileSync(path.join(community,src),path.join(assets,dest));
 config.vars.BUILDMAP_COMMUNITY_ENABLED='1';
}else{delete config.vars.BUILDMAP_COMMUNITY_ENABLED;for(const filename of ['community.html','__buildmap-community.js','__buildmap-community.css']){const p=path.join(assets,filename);if(fs.existsSync(p))fs.unlinkSync(p);}}
if(communityRelease){const headersPath=path.join(assets,"_headers");const old=fs.readFileSync(headersPath,"utf8");fs.writeFileSync(headersPath,old+"\n/community\n  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data: blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'\n  Referrer-Policy: no-referrer\n/community.html\n  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data: blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'\n  Referrer-Policy: no-referrer\n");}
if(discussionRelease){assert.ok(js.includes('const discussionReviewEnabled=false;'));js=js.replace('const discussionReviewEnabled=false;','const discussionReviewEnabled=true;');config.vars.BUILDMAP_DISCUSSION_ENABLED='1';}
if(mediaRelease){config.vars.BUILDMAP_COMMUNITY_MEDIA_ENABLED='1';}
for(const page of ['fast.html','community.html','privacy.html','terms.html']){
 const p=path.join(assets,page);if(fs.existsSync(p))fs.writeFileSync(p,fs.readFileSync(p,'utf8').replaceAll('content="/__buildmap-brand-og.png"','content="'+config.vars.BUILDMAP_APP_ORIGIN+'/__buildmap-brand-og.png"'));
}
if(release){
 // These are authored plain scripts, not modules; keep top-level names for existing inline diagnostic fixtures.
 const compact=async source=>(await minify(source,{compress:{passes:1},mangle:{toplevel:false},format:{comments:false}})).code;
 js=await compact(js);
 if(communityRelease){
  const file=path.join(assets,'__buildmap-community.js');
  fs.writeFileSync(file,await compact(fs.readFileSync(file,'utf8')));
 }
 for(const name of ['__buildmap-static-home.css','__buildmap-fast.css',...(communityRelease?['__buildmap-community.css']:[])]){
  const file=path.join(assets,name);
  fs.writeFileSync(file,transform({filename:name,code:fs.readFileSync(file),minify:true}).code);
 }
}
if(communityRelease){
 const crypto=await import('node:crypto');
 const communityPath=path.join(assets,'community.html');
 const communityJs=fs.readFileSync(path.join(assets,'__buildmap-community.js'));
 const fingerprint=crypto.createHash('sha256').update(communityJs).digest('hex').slice(0,12);
 const file='__buildmap-community-'+fingerprint+'.js';
 for(const name of fs.readdirSync(assets))if(/^__buildmap-community-[a-f0-9]{12}\.js$/.test(name)&&name!==file)fs.unlinkSync(path.join(assets,name));
 fs.writeFileSync(path.join(assets,file),communityJs);
 fs.writeFileSync(communityPath,fs.readFileSync(communityPath,'utf8').replace('/__buildmap-community.js','/'+file));
}
fs.writeFileSync(path.join(assets,'__buildmap-fast.js'),js);
if(release){
 const fingerprint=(await import('node:crypto')).createHash('sha256').update(js).digest('hex').slice(0,12);
 const assetName=`__buildmap-fast-${fingerprint}.js`;
 for(const name of fs.readdirSync(assets))if(/^__buildmap-fast-[a-f0-9]{12}\.js$/.test(name)&&name!==assetName)fs.unlinkSync(path.join(assets,name));
 fs.writeFileSync(path.join(assets,assetName),js);
 const fastPath=path.join(assets,'fast.html');
 fs.writeFileSync(fastPath,fs.readFileSync(fastPath,'utf8').replace('/__buildmap-fast.js',`/${assetName}`));
}
config.main='../../cloudflare-full-app-preview.ts';delete config.compatibility_flags;config.compatibility_flags=['nodejs_compat'];
fs.writeFileSync(path.join(out,'wrangler.json'),JSON.stringify(config,null,2));console.log(release?'Prepared release assets; no deployment or writes enabled.':'Prepared full candidate on existing connected QA origin; no deployment or writes enabled.');
