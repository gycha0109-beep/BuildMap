// Build the normal release UI, then add only a visible review notice in the isolated preview.
import fs from "node:fs";import path from "node:path";import assert from "node:assert/strict";import {spawnSync} from "node:child_process";
const r=spawnSync(process.execPath,["scripts/prepare-cutover-full-qa.mjs","--release","--community-release"],{stdio:"inherit"});assert.equal(r.status,0);
const src=path.resolve(".cloudflare/cutover-full-qa/assets"),dst=path.resolve(".cloudflare/simple-workspace-public-review/assets");
fs.mkdirSync(dst,{recursive:true});
for(const filename of fs.readdirSync(dst))if(/^__buildmap-fast-[a-f0-9]{12}\.js$/.test(filename))fs.unlinkSync(path.join(dst,filename));
for(const filename of fs.readdirSync(src))fs.copyFileSync(path.join(src,filename),path.join(dst,filename));
for(const filename of fs.readdirSync(dst).filter(x=>/^__buildmap-fast(?:-[a-f0-9]+)?\.js$/.test(x))){
 const f=path.join(dst,filename),s=fs.readFileSync(f,"utf8");
 const marker='node("main","app-main",node("div","app-content",node("div","page-stack",content)))';
 assert.ok(s.includes(marker));fs.writeFileSync(f,s.replace(marker,'node("main","app-main",node("div","app-content",node("div","page-stack",node("div","simple-review-notice","가상 검수판 · 실제 서비스 데이터가 아닙니다. 저장 및 계정 변경은 비활성화되어 있습니다."),content)))'));
}
fs.appendFileSync(path.join(dst,"__buildmap-fast.css"),'\n.simple-review-notice{font-size:12px;background:#fff5d8;color:#725107;padding:10px 13px;border-radius:9px;line-height:1.5}\n');
console.log("Isolated review assets built; no production deployment or database writes.");
