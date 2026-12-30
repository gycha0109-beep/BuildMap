import fs from 'node:fs';import path from 'node:path';
const src=path.resolve('../../supabase/functions/buildmap-migration-read-qa');
const out=path.resolve('.cloudflare/edge-read-function');
fs.mkdirSync(out,{recursive:true});
for(const filename of ['index.ts','handler.ts','handler.test.ts','deno.json','deno.lock'])fs.copyFileSync(path.join(src,filename),path.join(out,filename));
fs.copyFileSync(path.resolve('lib/cloudflare/migration-read.ts'),path.join(out,'migration-read.ts'));
console.log('Prepared separate read-only Edge function with canonical owner-scoped read module. No deployment.');
