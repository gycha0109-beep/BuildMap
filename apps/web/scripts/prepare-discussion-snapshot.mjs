import fs from "node:fs";import path from "node:path";import assert from "node:assert/strict";import {spawnSync} from "node:child_process";
const snapshot=JSON.parse(fs.readFileSync(process.argv[2],"utf8")),core=JSON.parse(fs.readFileSync(process.argv[3],"utf8"));
assert.equal(snapshot.owner.discussion.role,"owner");assert.equal(snapshot.contributor.discussion.role,"contributor");assert.equal(snapshot.reader.discussion.role,"reader");assert.equal(snapshot.owner.discussion.threads.length,3);
for(const role of ["contributor","reader"]){assert.ok(!JSON.stringify(snapshot[role]).includes("PRIVATE_ORIGINAL"));assert.ok(snapshot[role].discussion.threads.every(t=>t.note_id===null&&t.decision_id===null));}
assert.equal(snapshot.owner.project.id,"aa520000-0000-4000-8000-000000000031");
const clean=s=>typeof s==="string"?s.replace(/PRIVATE_ORIGINAL_DESCRIPTION_MARKER/g,"산책 경로와 쉼터 접근성을 개선하는 가상 프로젝트").replace(/PRIVATE_ORIGINAL_NOTE_MARKER:?\s*/g,"개인 비공개 기록 · ").replace(/PRIVATE_ORIGINAL_DECISION_MARKER/g,"개인 비공개 판단 근거"):s;
const sanitize=x=>JSON.parse(JSON.stringify(x,(k,v)=>clean(v)));
const S=sanitize({...snapshot,core});
const root=path.resolve(".cloudflare/discussion-snapshot"),assets=path.join(root,"assets"),src=path.resolve(".cloudflare/discussion-fixture/assets");
const b=spawnSync(process.execPath,["scripts/prepare-discussion-fixture.mjs"],{stdio:"inherit"});assert.equal(b.status,0);fs.mkdirSync(assets,{recursive:true});for(const x of fs.readdirSync(src))fs.copyFileSync(path.join(src,x),path.join(assets,x));
const a=path.join(assets,"__buildmap-fast.js");let app=fs.readFileSync(a,"utf8");
const notice='node("div","simple-review-notice","가상 검수 · 실제 DB 기능을 별도 합성 환경에서 검증합니다.")';if(app.includes(notice))app=app.replace(notice,'node("div","simple-review-notice","가상 DB 실제 검수 결과 · 읽기 전용. ",link("","/discussion-review.html","참여자 화면 선택"))');
app=app.replace('node("div","app-content",content))','node("div","app-content",node("div","simple-review-notice","가상 DB 실제 검수 결과 · 읽기 전용. ",link("","/discussion-review.html","참여자 화면 선택")),content))');
fs.writeFileSync(a,app);fs.writeFileSync(path.join(root,"discussion-snapshot.mjs"),"export default "+JSON.stringify(S)+";\n");fs.copyFileSync("scripts/discussion-snapshot-worker.mjs",path.join(root,"worker.mjs"));
fs.writeFileSync(path.join(assets,"discussion-review.html"),'<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>빌드맵 논의 검수</title><link rel="stylesheet" href="/__buildmap-static-home.css"><main class="public-shell"><section class="public-card narrow stack"><h1>프로젝트 논의 검수</h1><p>PC 및 모바일 실제 가상 DB 검수 결과를 읽기 전용 화면으로 확인합니다. 실제 사용자, 운영 서버, 저장 기능은 연결되지 않습니다.</p><a class="button" href="/review/owner">프로젝트 소유자 보기</a><a class="button secondary" href="/review/contributor">작성·참여자 보기</a><a class="button secondary" href="/review/reader">열람 참여자 보기</a></section></main></html>');
console.log("Snapshot review created; no DB credentials, actual writes or new account access.");
