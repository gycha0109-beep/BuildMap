import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const web=path.join(root,'apps/web');
const output=path.join(root,'supabase/functions/buildmap-api-qa');
const routes=['app/auth/confirm/route.ts','app/api/integrations/figma/callback/route.ts','app/api/integrations/github/callback/route.ts','app/api/integrations/github/setup/route.ts','app/api/integrations/notion/callback/route.ts','app/api/projects/[projectId]/integrations/figma/context/route.ts','app/api/projects/[projectId]/integrations/github/activity/route.ts','app/api/projects/[projectId]/integrations/notion/resource/route.ts'];
const seen=new Set();
const relative=(a,b)=>{const x=path.relative(path.dirname(a),b).split(path.sep).join('/');return x.startsWith('.')?x:'./'+x};
function copy(source){
 if(seen.has(source))return;
 seen.add(source);
 const target=path.join(output,'generated',path.relative(web,source));
 const original=readFileSync(source,'utf8');
 let transformed=original.replace(/\bfrom\s+(['"])([^'"]+)\1/g,(match,quote,spec)=>{
  let destination;
  if(spec==='next/server')destination=path.join(output,'runtime/next-server.ts');
  else if(spec==='@/lib/supabase/server')destination=path.join(output,'runtime/context.ts');
  else if(spec.startsWith('@/')||spec.startsWith('.')){
   let abs=spec.startsWith('@/')?path.join(web,spec.slice(2)):path.resolve(path.dirname(source),spec);
   if(!path.extname(abs))abs+='.ts';
   if(!existsSync(abs)||!abs.startsWith(web+path.sep))throw Error('Invalid source import: '+spec);
   copy(abs);destination=path.join(output,'generated',path.relative(web,abs));
  }else if(!['@supabase/supabase-js','ai','zod'].includes(spec)&&!spec.startsWith('node:'))throw Error('Unsupported graph import: '+spec);
  return destination?'from '+quote+relative(target,destination)+quote:match;
 });
  // The AI SDK has a platform-dependent eager dependency. Delay loading until
 // the original optional classification call, and retain its existing catch/fallback.
 if(path.basename(source)==='decision-triage.ts'){
  transformed=transformed.replace('import { generateText, Output } from "ai";','')
   .replace('const { output } = await generateText({','if (process.env.BUILDMAP_EDGE_AI_TRIAGE_ENABLED !== "1") throw Error("AI triage disabled for migration");\n  const { generateText, Output } = await import("ai");\n  const { output } = await generateText({');
 }
 mkdirSync(path.dirname(target),{recursive:true});writeFileSync(target,transformed);
}
for(const route of routes)copy(path.join(web,route));
console.log('Generated '+seen.size+' source files for '+routes.length+' exact routes');
