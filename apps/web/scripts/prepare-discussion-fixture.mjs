// Cloud local and independently deployable read-only screenshot review only.
import fs from "node:fs";import path from "node:path";import assert from "node:assert/strict";
const out=path.resolve(".cloudflare/discussion-fixture/assets");fs.mkdirSync(out,{recursive:true});
let app=fs.readFileSync("scripts/fast-shell-expanded/app.js","utf8");
assert.ok(app.includes("const discussionReviewEnabled=false;"));
app=app.replace("const discussionReviewEnabled=false;","const discussionReviewEnabled=true;").replace("const communityReviewEnabled=false;","const communityReviewEnabled=true;");
app=app.replace('formAction("captureAndAssessAction",r,','formAction("createRoughNoteAction",r,').replaceAll('"정리하기"','"기록 저장"');
app=app.replace('retry.length?surface("Retry",','false?surface("Retry",');
app=app.replace('원문은 AI 처리 전에 먼저 보존됩니다.','원문은 먼저 안전하게 보존됩니다.').replaceAll('badge("AI triage","ai")','badge("기록","primary")');
app=app.replace('node("div","fast-fallback",link("muted",original,"기존 화면 열기 ↗"))','node("div","simple-review-notice","가상 검수 · 실제 DB 기능을 별도 합성 환경에서 검증합니다.")');
fs.writeFileSync(path.join(out,"__buildmap-fast.js"),app);
fs.copyFileSync("scripts/fast-shell-expanded/index.html",path.join(out,"fast.html"));
fs.copyFileSync("app/globals.css",path.join(out,"__buildmap-static-home.css"));
fs.copyFileSync("scripts/fast-shell-expanded/styles.css",path.join(out,"__buildmap-fast.css"));
fs.appendFileSync(path.join(out,"__buildmap-fast.css"),"\n.simple-review-notice{padding:10px 12px;background:#fff5d8;color:#725107;border-radius:8px;font-size:12px}\n");
for(const f of fs.readdirSync("public").filter(x=>x.startsWith("__buildmap-brand-")))fs.copyFileSync(path.join("public",f),path.join(out,f));
console.log("Isolated discussion UI prepared; no live API or database included.");
