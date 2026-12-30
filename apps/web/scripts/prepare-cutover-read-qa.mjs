import fs from "node:fs";import path from "node:path";import assert from "node:assert/strict";
const output=path.resolve(".cloudflare/cutover-read-qa"),assets=path.join(output,"assets"),edge=path.join(output,"edge");
const orig=path.resolve("..","..","..","BuildMap-Cloudflare-Complete-20261230","apps","web",".cloudflare","output","v1","workers","default","assets");
// Stable previous home assets are reused from the independently verified branch.
// If running elsewhere set the explicit source directory.
const source=process.env.BUILDMAP_QA_HOME_ASSETS??orig;
const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const origin="https://buildmap-connected-preview.gycha0109.workers.dev";
assert.equal(url,"https://fuzwuotlbodlpkwcqygj.supabase.co");assert.ok(key?.startsWith("sb_publishable_"));
fs.mkdirSync(assets,{recursive:true});fs.mkdirSync(edge,{recursive:true});
for(const name of ["index.html","__buildmap-static-home.css"])fs.copyFileSync(path.join(source,name),path.join(assets,name));
fs.copyFileSync("scripts/fast-shell-expanded/index.html",path.join(assets,"fast.html"));
fs.copyFileSync("scripts/fast-shell-expanded/styles.css",path.join(assets,"__buildmap-fast.css"));
let js=fs.readFileSync("scripts/fast-shell-expanded/app.js","utf8");
js=js.replace('if(route.page==="login"){replaceView(loginPage(route));document.title="Login · BuildMap";return;}','if(route.page==="login"){location.replace("/login");return;}');
assert.ok(js.includes('location.replace("/login");return;'));
const old='function replaceView(view,busy=false){root.replaceChildren(view);root.setAttribute("aria-busy",String(busy));}';
assert.ok(js.includes(old));
js=js.replace(old,'function replaceView(view,busy=false){root.replaceChildren(view);root.setAttribute("aria-busy",String(busy));if(!busy){const notice=document.createElement("div");notice.textContent="검수판: 기존 기록 읽기 전용. 저장·승인·외부 연동 기능은 아직 잠겨 있습니다.";notice.setAttribute("role","status");notice.className="alert";root.prepend(notice);for(const f of root.querySelectorAll("form")){for(const x of f.querySelectorAll("input,button,textarea,select"))x.disabled=true;}}}');
js=js.replace('refresh.type="button";','refresh.type="button";refresh.disabled=true;');
fs.writeFileSync(path.join(assets,"__buildmap-fast.js"),js);
fs.writeFileSync(path.join(assets,"_headers"),`/*\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store\n  X-Content-Type-Options: nosniff\n/fast\n  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'\n  Referrer-Policy: same-origin\n/fast.html\n  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'\n  Referrer-Policy: same-origin\n`);
const stage=path.resolve(".cloudflare/edge-action-app");
for(const name of ["read-handler.ts","deno.json","deno.lock"])fs.copyFileSync(path.join(stage,name),path.join(edge,name));
fs.mkdirSync(path.join(edge,"runtime"),{recursive:true});fs.copyFileSync(path.join(stage,"runtime/context.ts"),path.join(edge,"runtime/context.ts"));
fs.cpSync(path.join(stage,"source/lib"),path.join(edge,"source/lib"),{recursive:true});
fs.copyFileSync("../../supabase/functions/buildmap-app-qa/read-only-index.ts",path.join(edge,"index.ts"));
const config={name:"buildmap-connected-preview",main:"../../cloudflare-cutover-read-preview.ts",compatibility_date:"2026-12-29",compatibility_flags:["nodejs_compat"],workers_dev:true,minify:true,assets:{directory:"assets",html_handling:"auto-trailing-slash",not_found_handling:"none",run_worker_first:["/api/*","/auth/*","/dashboard","/projects","/projects/*","/p/*","/login","/__migration-*"]},vars:{NEXT_PUBLIC_SUPABASE_URL:url,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:key,BUILDMAP_APP_ORIGIN:origin}};
fs.writeFileSync(path.join(output,"wrangler.json"),JSON.stringify(config,null,2));console.log("Full read-only QA staged, no provider or write routes.");
