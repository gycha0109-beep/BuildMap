import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const base='https://fixture.supabase.co',host='https://fixture.worker.test',env={NEXT_PUBLIC_SUPABASE_URL:base,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture_only'};
const user={id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',role:'authenticated',email:'fixture@example.invalid',app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
const builder='22222222-2222-4222-8222-222222222222';
const tok=(expires)=>['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',Buffer.from(JSON.stringify({sub:user.id,role:'authenticated',exp:expires})).toString('base64url'),'fixture_signature'].join('.');
let expires=Math.floor(Date.now()/1000)+600,token=tok(expires),trace=[],revoked=false;
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
globalThis.fetch=async(input,init)=>{const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url),headers=new Headers(init?.headers);assert.equal(url.origin,base);trace.push(url.pathname+url.search);if(url.pathname==='/auth/v1/token'){
 if(url.searchParams.get('grant_type')==='refresh_token'){expires=Math.floor(Date.now()/1000)+600;token=tok(expires);}
 return response({access_token:token,refresh_token:'fixture_refresh',expires_in:600,expires_at:expires,token_type:'bearer',user});}
 if(url.pathname==='/auth/v1/user'){if(revoked)return response({message:'Session removed',code:'session_not_found'},401);assert.equal(headers.get('Authorization'),`Bearer ${token}`);return response(user);}
 assert.ok(url.pathname.startsWith('/rest/v1/'));assert.equal(headers.get('Authorization'),`Bearer ${token}`);
 if(url.pathname.endsWith('/user_profiles'))return response(url.searchParams.get('select')?.includes('builder:')?[{display_name:'Fixture',builder:{id:builder,public_display_name:'Fixture',projects:[]}}]:[{id:'profile'}]);
 if(url.pathname.endsWith('/builder_profiles'))return response([{id:builder}]);throw Error('Unexpected fixture request');};
const worker=(await import(pathToFileURL(path.resolve(process.argv[2])).href)).default;
const login=()=>worker.fetch(new Request(host+'/__migration-login',{method:'POST',headers:{Origin:host,'Content-Type':'application/x-www-form-urlencoded'},body:'email=fixture%40example.invalid&password=synthetic'}),env,{});
let r=await login();assert.equal(r.status,303);const cookies=r.headers.getSetCookie();assert.ok(cookies.length);for(const x of cookies)assert.match(x,/HttpOnly; Secure; SameSite=Lax/i);const cookie=cookies.map(x=>x.split(';')[0]).join('; ');
trace=[];r=await worker.fetch(new Request(host+'/api/__migration-read/projects',{headers:{Cookie:cookie}}),env,{});assert.equal(r.status,200);assert.equal(r.headers.get('X-BuildMap-Read-Plan'),'joined');assert.ok(trace[0].startsWith('/auth/v1/user'));assert.ok(trace[1].startsWith('/rest/v1/user_profiles'));assert.equal((await r.json()).projects.length,0);
const previous=Date.now;Date.now=()=>previous()+700000;trace=[];r=await worker.fetch(new Request(host+'/api/__migration-read/projects',{headers:{Cookie:cookie}}),env,{});Date.now=previous;assert.equal(r.status,200);assert.ok(trace.some(x=>x.includes('grant_type=refresh_token')));assert.ok(r.headers.getSetCookie().length>0);const refreshed=r.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');
revoked=true;trace=[];r=await worker.fetch(new Request(host+'/api/__migration-read/projects',{headers:{Cookie:refreshed}}),env,{});assert.equal(r.status,401);assert.ok(!trace.some(x=>x.startsWith('/rest/v1/')));
for(const req of [new Request(host+'/api/__migration-read/projects',{method:'POST'}),new Request(host+'/api/__migration-read/projects',{headers:{Origin:'https://foreign.invalid'}}),new Request(host+'/__migration-login',{method:'POST',headers:{Origin:'https://foreign.invalid'}})]){trace=[];r=await worker.fetch(req,env,{});assert.equal(r.status,403);assert.equal(trace.length,0);}
console.log('PASS: official cookie login, live user check before RLS request, SDK refresh+cookie, revoked session blocked, CSRF and writes blocked. Synthetic only.');
