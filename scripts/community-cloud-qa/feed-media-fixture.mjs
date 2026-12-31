// Loopback only, explicit synthetic DB; actual community request contract and PostgreSQL RPCs.
import http from 'node:http';import path from 'node:path';import fs from 'node:fs';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';
import {readCall,mutation,readBody,MEDIA_BODY_LIMIT,mediaResponse} from '../../supabase/functions/buildmap-app-qa/community-contract.ts';
const pg=process.argv[2],root=path.resolve(process.argv[3]),db=process.env.BUILDMAP_MEDIA_FIXTURE_DB||'buildmap_feed_media_qa',origin='http://127.0.0.1:55477';
assert.equal(process.env.BUILDMAP_SYNTHETIC_MEDIA,'1');assert.match(db,/^buildmap_feed_media_qa(?:_r[0-9]+)?$/);
const roles={owner:'aa520000-0000-4000-8000-000000000001',viewer:'aa520000-0000-4000-8000-000000000002',outsider:'aa520000-0000-4000-8000-000000000004'};
const literal=v=>v==null?'NULL':typeof v==='number'?String(v):typeof v==='boolean'?(v?'true':'false'):"'"+(typeof v==='object'?JSON.stringify(v):String(v)).replaceAll("'","''")+"'";
function rpc(actor,rpc,args){assert.match(rpc,/^community_[a-z_]+$/);assert.ok(Object.keys(args).every(k=>/^p_[a-z_]+$/.test(k)));const sql='begin; set local role '+(actor?'authenticated':'anon')+'; '+(actor?'set local request.jwt.claim.sub='+literal(roles[actor])+'; ':'')+'select public.'+rpc+'('+Object.entries(args).map(([k,v])=>k+'=>'+literal(v)).join(',')+');commit;';
 return new Promise(resolve=>{const child=spawn(pg,['-X','-q','-A','-t','-h','127.0.0.1','-p','55489','-U','agent','-d',db,'-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose']);let out='',err='';child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>err+=x);child.on('close',code=>{if(code){resolve({error:{code:err.match(/ERROR:\s+([0-9A-Z]{5}):/)?.[1],message:err.match(/ERROR:\s+[0-9A-Z]{5}:\s*([^\n]+)/)?.[1]}});}else try{resolve({data:out.trim()?JSON.parse(out.trim()):null});}catch{resolve({error:{code:'FIXTURE_PARSE'}})}});child.stdin.end(sql);});
}
const hdr={'Cache-Control':'private,no-store','X-Robots-Tag':'noindex,nofollow','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
function json(res,status,value){res.writeHead(status,{...hdr,'Content-Type':'application/json'});res.end(JSON.stringify(value))}
const files={'/community':['scripts/community-preview/index.html','text/html'],'/__buildmap-community.js':['scripts/community-preview/app.js','text/javascript'],'/__buildmap-community.css':['scripts/community-preview/styles.css','text/css']};
http.createServer(async(req,res)=>{const u=new URL(req.url,origin),p=u.pathname,actor=(req.headers.cookie||'').match(/(?:^|;\s*)fixture_actor=(owner|viewer|outsider)(?:;|$)/)?.[1];
try{
 if(p.startsWith('/__fixture/actor/')){const a=p.split('/').at(-1);if(!Object.hasOwn(roles,a))return json(res,404,{});res.writeHead(303,{'Set-Cookie':'fixture_actor='+a+'; Path=/; HttpOnly; SameSite=Strict','Location':'/community'});return res.end();}
 if(p.startsWith('/api/community/')){if(!['GET','POST'].includes(req.method))return json(res,403,{});if(req.method==='POST'&&(!actor||req.headers.origin!==origin))return json(res,actor?403:401,{error:'FORBIDDEN'});
 const route=p.slice('/api/community/'.length);let call;try{if(req.method==='POST'){const buffers=[];let size=0;for await(const b of req){size+=b.length;if(size>MEDIA_BODY_LIMIT)return json(res,400,{error:'INVALID_INPUT'});buffers.push(b)}const r=new Request(u,{method:'POST',headers:req.headers,body:Buffer.concat(buffers)});call=mutation(route,await readBody(r,['publish-update','edit-update'].includes(route)?MEDIA_BODY_LIMIT:16384),true);}else call=readCall(route,u.searchParams,true);}catch(e){return json(res,e.message==='NOT_FOUND'?404:400,{error:e.message});}
 const r=await rpc(actor,call.rpc,call.args);if(r.error){console.log('DB',call.rpc,r.error.code,r.error.message);return json(res,({42501:403,P0002:404,23505:409,22023:400,23514:400,P0001:400})[r.error.code]||502,{error:r.error.code})}
 if(r.data==null)return json(res,404,{error:'NOT_FOUND'});
 if(call.rpc==='community_get_me')r.data.mediaEnabled=true;
 if(call.rpc==='community_update_image_read'){const response=mediaResponse(r.data,new Headers(hdr));if(!response)return json(res,404,{});res.writeHead(200,Object.fromEntries(response.headers));return res.end(Buffer.from(await response.arrayBuffer()))}
 return json(res,200,r.data);
 }
 let f=files[p];if(/^\/__buildmap-brand-[a-z0-9.-]+\.(svg|png)$/.test(p))f=['public/'+p.slice(1),p.endsWith('svg')?'image/svg+xml':'image/png'];if(!f)return json(res,404,{error:'NOT_FOUND'});
 let body=fs.readFileSync(path.join(root,f[0]));if(p==='/community')body=Buffer.from(body.toString().replace('<body>','<body><div style="text-align:center">검수용 가상 개발 피드</div>'));res.writeHead(200,{...hdr,'Content-Type':f[1]});res.end(body);
}catch(e){console.log('fixture',e.message);json(res,502,{error:'FIXTURE_FAILED'})}
}).listen(55477,'127.0.0.1',()=>console.log('Media fixture ready',origin));
