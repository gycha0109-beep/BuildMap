import fs from "node:fs";import path from "node:path";import assert from "node:assert/strict";import {spawnSync} from "node:child_process";
const snapshotPath=process.argv[2];assert.ok(snapshotPath,"Provide exact rolled-back annual synthetic snapshot");
const d=JSON.parse(fs.readFileSync(snapshotPath,"utf8"));assert.equal(d.fixture,true);assert.equal(d.context.profile.builder_id,"aa510000-0000-4000-8000-000000000021");assert.equal(d.projects.length,2);assert.equal(d.profiles.length,4);assert.equal(d.decisions.length,11);assert.equal(d.updates.length,11);assert.equal(d.collaborations.length,2);
assert.ok(d.profiles.every(x=>x.builder_id.startsWith("aa510000-")));assert.ok(d.updates.every(x=>x.builder_id.startsWith("aa510000-")&&!x.body.includes("PRIVATE_QA")));
const {id,title,one_line_description,lifecycle_status,visibility_status,updated_at,public_slug}=d.coreProject;d.coreProject={id,title,one_line_description,lifecycle_status,visibility_status,updated_at,public_slug};
for(const n of d.notes)n.body=n.body.replace(/ PRIVATE_QA_(DETAIL|MARKER)/g," (합성 비공개 기록)");
const output=path.resolve(".cloudflare/year-journey-preview"),assets=path.join(output,"assets");fs.mkdirSync(assets,{recursive:true});
const p=spawnSync(process.execPath,["scripts/prepare-simple-workspace-review.mjs"],{stdio:"inherit"});assert.equal(p.status,0);
const src=path.resolve(".cloudflare/simple-workspace-public-review/assets");for(const x of fs.readdirSync(src))fs.copyFileSync(path.join(src,x),path.join(assets,x));
for(const filename of fs.readdirSync(assets).filter(x=>/^__buildmap-fast(?:-[a-f0-9]+)?\.js$/.test(x))){const f=path.join(assets,filename);fs.writeFileSync(f,fs.readFileSync(f,"utf8").replace("가상 검수판 · 실제 서비스 데이터가 아닙니다. 저장 및 계정 변경은 비활성화되어 있습니다.","1년 합성 시뮬레이션 실제 결과 · 저장/변경은 비활성화되어 있습니다."));}
const c=path.join(assets,"__buildmap-community.js");let js=fs.readFileSync(c,"utf8");const marker='n("main","main",body)';assert.ok(js.includes(marker));js=js.replace(marker,'n("main","main",n("div","notice","1년 합성 시뮬레이션 실제 결과 · 읽기 전용"),body)');fs.writeFileSync(c,js);
fs.writeFileSync(path.join(output,"year-snapshot.mjs"),"export default "+JSON.stringify(d)+";\n");
fs.copyFileSync("scripts/year-journey-preview-worker.mjs",path.join(output,"worker.mjs"));
for(const x of fs.readdirSync("scripts/year-journey-preview"))fs.copyFileSync(path.join("scripts/year-journey-preview",x),path.join(assets,x));
console.log("Built read-only review from verified rolled-back SQL snapshot. No production source/data changed.");
