import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const publicKey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
assert.ok(publicKey?.startsWith('sb_publishable_') && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??''),'Existing publishable client bindings required');
const output=path.resolve('.cloudflare/lean-preview');
fs.mkdirSync(path.join(output,'assets'),{recursive:true});
const generated=path.resolve('.cloudflare/output/v1/workers/default/assets');
for(const filename of ['index.html','fast.html','__buildmap-static-home.css','__buildmap-fast.js','__buildmap-fast.css','_headers']){
  fs.copyFileSync(path.join(generated,filename),path.join(output,'assets',filename));
}
const experimental=process.env.BUILDMAP_COMPONENT_BENCHMARK==='1';
const edgeProxy=process.env.BUILDMAP_EDGE_READ_PROXY==='1';
assert.ok(!(experimental&&edgeProxy),'Choose one preview variant');
const config={name:'buildmap-connected-preview',main:edgeProxy?'../../cloudflare-edge-proxy-preview.ts':experimental?'../../cloudflare-component-preview.ts':'../../cloudflare-lean-preview.ts',compatibility_date:'2026-12-29',workers_dev:true,minify:true,assets:{directory:'assets',html_handling:'auto-trailing-slash',not_found_handling:'none',run_worker_first:['/api/*','/login','/__migration-*']},vars:{NEXT_PUBLIC_SUPABASE_URL:url,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:publicKey}};
fs.writeFileSync(path.join(output,edgeProxy?'edge-proxy-wrangler.json':experimental?'component-wrangler.json':'wrangler.json'),JSON.stringify(config,null,2));
console.log('Standalone preview prepared: six public files; existing auth/data bindings; no framework build.');
