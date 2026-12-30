import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
const source=path.resolve('.cloudflare/cutover-provider-stage');
const out=path.resolve('.cloudflare/cutover-full-qa');const assets=path.join(out,'assets');
const config=JSON.parse(fs.readFileSync(path.join(source,'wrangler.json'),'utf8'));
assert.equal(config.name,'buildmap-connected-preview');assert.equal(config.vars.BUILDMAP_APP_ORIGIN,'https://buildmap-connected-preview.gycha0109.workers.dev');
fs.mkdirSync(assets,{recursive:true});for(const name of ['index.html','fast.html','__buildmap-static-home.css','__buildmap-fast.css','_headers'])fs.copyFileSync(path.join(source,'assets',name),path.join(assets,name));
let js=fs.readFileSync('scripts/fast-shell-expanded/app.js','utf8');
const old='function replaceView(view,busy=false){root.replaceChildren(view);root.setAttribute("aria-busy",String(busy));}';assert.ok(js.includes(old));
js=js.replace(old,'function replaceView(view,busy=false){root.replaceChildren(view);root.setAttribute("aria-busy",String(busy));if(!busy){const notice=document.createElement("div");notice.textContent="운영 전 검수판: 기존 데이터는 그대로 유지되며 AI 자동 분류는 비활성 상태입니다.";notice.setAttribute("role","status");notice.className="alert";root.prepend(notice);}}');
// Initial release is manual-first. Existing already-created AI drafts remain reviewable, no new AI request is exposed.
js=js.replace('formAction("captureAndAssessAction",r,','formAction("createRoughNoteAction",r,').replaceAll('"정리하기"','"기록 저장"');
js=js.replace('retry.length?surface("Retry",','false?surface("Retry",');
js=js.replace('AI 이용 한도가 끝났거나 보류된 기록도 직접 정리할 수 있습니다.','기록한 내용을 직접 정리하고 판단 유형을 선택할 수 있습니다.');
js=js.replace('AI 분류를 사용할 수 없습니다. 관찰은 직접 확인할 수 있습니다.','자동 분류는 준비 중입니다. 관찰은 직접 확인할 수 있습니다.');
fs.writeFileSync(path.join(assets,'__buildmap-fast.js'),js);
config.main='../../cloudflare-full-app-preview.ts';delete config.compatibility_flags;config.compatibility_flags=['nodejs_compat'];
fs.writeFileSync(path.join(out,'wrangler.json'),JSON.stringify(config,null,2));console.log('Prepared full candidate on existing connected QA origin; no deployment or writes enabled.');
