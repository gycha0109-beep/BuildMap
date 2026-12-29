import test from 'node:test';
import assert from 'node:assert/strict';
import { anonymousPublicFastPath } from '../lib/cloudflare/public-fast-path.ts';
const base='https://example.test';
const req=(p,headers={},method='GET')=>new Request(base+p,{method,headers:{accept:'text/html',...headers}});
const assets={fetch:async(r)=>new Response(r.url.endsWith('/__buildmap-static/login')?'<html>login</html>':null,{status:200,headers:{'content-type':'text/html'}})};
test('anonymous document login and project guard',async()=>{
 const html=await anonymousPublicFastPath(req('/login'),assets);assert.equal(html.status,200);assert.equal(html.headers.get('cache-control'),'no-store');
 const redirect=await anonymousPublicFastPath(req('/projects/example'),assets);assert.equal(redirect.status,307);assert.equal(redirect.headers.get('location'),'/login');
 for(const path of ['/login?next=%2Fp%2Fexample','/login?error=invalid-credentials','/api/integrations/figma/callback','/p/example'])assert.equal(await anonymousPublicFastPath(req(path),assets),null);
});
test('never fast-path session, actions, RSC or unavailable assets',async()=>{
 for(const header of [{cookie:'unrelated=1'},{authorization:'Bearer fixture'},{rsc:'1'},{'next-action':'fixture'},{'next-router-state-tree':'fixture'},{accept:'application/json'}])assert.equal(await anonymousPublicFastPath(req('/dashboard',header),assets),null);
 assert.equal(await anonymousPublicFastPath(req('/login',{},'POST'),assets),null);
 assert.equal(await anonymousPublicFastPath(req('/login'),{fetch:async()=>new Response(null,{status:404})}),null);
});
