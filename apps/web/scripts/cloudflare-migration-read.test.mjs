import assert from 'node:assert/strict';
import test from 'node:test';
import { readMigrationData } from '../lib/cloudflare/migration-read.ts';
const existing='12345678-1111-4111-8111-123456789abc';
const other='12345678-2222-4222-8222-123456789abc';
function fixture({signed=true,owner=true}={}){
 const trace=[];
 const results={user_profiles:{data:{id:'profile',display_name:'Fixture'}},builder_profiles:{data:{id:'builder',public_display_name:'Fixture Builder'}},projects:{data:[{id:existing,title:'Fixture project',visibility_status:'private'}]},change_cards:{data:[{id:'card',title:'Fixture decision',work_status:'approved'}],count:1},ai_structured_drafts:{data:[],count:0},problem_definitions:{data:null},rough_notes:{data:[],count:1}};
 function query(table){
  const call={table,filters:[]};trace.push(call);let single=false,head=false,limit=0;
  const api={select:(_fields,opts)=>{head=!!opts?.head;return api},eq:(k,v)=>{call.filters.push([k,v]);return api},is:(k,v)=>{call.filters.push([k,v]);return api},in:(k,v)=>{call.filters.push([k,v]);return api},order:()=>api,limit:n=>{limit=n;return api},maybeSingle:()=>{single=true;return api},then:(resolve)=>{let result={error:null,...results[table]}; if(table==='projects'&&single){const id=call.filters.find(f=>f[0]==='id')?.[1];result={error:null,data:owner&&id===existing?results.projects.data[0]:null};} if(head)result={...result,data:null};if(limit&&Array.isArray(result.data))result.data=result.data.slice(0,limit);return Promise.resolve(result).then(resolve)}};return api;
 }
 return {sb:{auth:{getUser:async()=>({data:{user:signed?{id:'owner'}:null},error:signed?null:new Error('no session')})},from:query},trace};
}
test('authenticated existing profile and owner filter precede project data',async()=>{
 const {sb,trace}=fixture(); const r=await readMigrationData(sb,`/decisions/${existing}`);assert.equal(r.status,200);assert.equal(r.data.decisions.length,1);assert.deepEqual(trace.find(x=>x.table==='projects').filters,[['id',existing],['owner_builder_profile_id','builder'],['archived_at',null]]);assert.ok(trace.some(x=>x.table==='change_cards'&&x.filters.some(f=>f[0]==='work_status'&&f[1]==='approved')));
});
test('unauthenticated or non-owner cannot read any downstream data',async()=>{
 let f=fixture({signed:false});let r=await readMigrationData(f.sb,`/decisions/${existing}`);assert.equal(r.status,401);assert.equal(f.trace.length,0);
 f=fixture();r=await readMigrationData(f.sb,`/decisions/${other}`);assert.equal(r.status,404);assert.ok(!f.trace.some(x=>x.table==='change_cards'));
 f=fixture();r=await readMigrationData(f.sb,'/unknown');assert.equal(r.status,404);assert.equal(f.trace.length,0);
});
test('dashboard and project counts use only authenticated owned IDs',async()=>{
 const f=fixture();const d=await readMigrationData(f.sb,'/dashboard');assert.equal(d.status,200);assert.equal(d.data.projects.length,1);assert.equal(d.data.approvedCount,1);assert.ok(f.trace.filter(x=>x.table==='change_cards'||x.table==='ai_structured_drafts').every(x=>x.filters.some(f=>f[0]==='project_id'&&Array.isArray(f[1])&&f[1][0]===existing)));
 const p=await readMigrationData(f.sb,`/project/${existing}`);assert.equal(p.status,200);assert.equal(p.data.project.id,existing);assert.equal(p.data.latestDecision.id,'card');assert.equal(p.data.majorTurningPointCards[0].id,"card");
});
