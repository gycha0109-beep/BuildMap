import assert from "node:assert/strict";
import {test} from "node:test";
import {parseDiscussionRequest,isDiscussionRoute,discussionResultStatus} from "../../../supabase/functions/buildmap-app-qa/discussion-contract.ts";
import {fullAppProxy} from "../lib/cloudflare/full-app-proxy.ts";
const p="aa520000-0000-4000-8000-000000000031",u="aa520000-0000-4000-8000-000000000022",r="aa520000-0000-4000-8000-000000000040",origin="https://buildmap-preview.example";
const request=(name,fields,override={})=>new Request(origin+"/api/__migration-action/"+name,{method:"POST",headers:{"Content-Type":"application/json",Origin:origin,...override},body:JSON.stringify({projectId:p,fields})});
test("discussion contract maps real project IDs, strict field allowlists and explicit roles",async()=>{
 const get=await parseDiscussionRequest(new Request(origin+"/api/__migration-read/discussion/"+p),origin);assert.equal(get.rpc,"project_discussion_read");
 const create=await parseDiscussionRequest(request("discussionCreateAction",{title:"질문",body:"목표 확인",kind:"question",assigneeId:"",requestId:r}),origin);
 assert.deepEqual(create.args,{p_project_id:p,p_title:"질문",p_body:"목표 확인",p_kind:"question",p_assignee_id:null,p_decision_id:null,p_note_id:null,p_request_id:r});
 const reply=await parseDiscussionRequest(request("discussionCommentAction",{threadId:r,body:"답글",parentId:u,requestId:r}),origin);assert.equal(reply.args.p_parent_id,u);
 const status=await parseDiscussionRequest(request("discussionStatusAction",{threadId:r,status:"resolved",assigneeId:""}),origin);assert.equal(status.args.p_status,"resolved");
 const invite=await parseDiscussionRequest(request("discussionInviteAction",{builderId:u,role:"contributor"}),origin);assert.equal(invite.args.p_role,"contributor");
 for(const accept of ["true","false"])assert.equal((await parseDiscussionRequest(request("discussionRespondAction",{accept}),origin)).args.p_accept,accept==="true");
 assert.equal((await parseDiscussionRequest(request("discussionRevokeAction",{builderId:u}),origin)).rpc,"project_discussion_revoke");
 assert.equal(isDiscussionRoute("/api/__migration-action/createProjectAction"),false);
});
test("reject cross-origin, unauth transport input, extra privilege, missing idempotency and oversized body",async()=>{
 for(const [name,fields] of [
 ["discussionInviteAction",{builderId:u,role:"admin"}],["discussionInviteAction",{builderId:u,role:"reader",grantCoreAccess:true}],
 ["discussionCreateAction",{title:"제목",body:"본문",kind:"question"}],["discussionCommentAction",{threadId:r,body:"a".repeat(2001),requestId:u}],
 ["discussionStatusAction",{threadId:"bad",status:"resolved"}],["discussionRespondAction",{accept:"yes"}]
 ])await assert.rejects(()=>parseDiscussionRequest(request(name,fields),origin),e=>e.status===400);
 await assert.rejects(()=>parseDiscussionRequest(request("discussionRespondAction",{accept:"true"},{Origin:"https://other.invalid"}),origin),e=>e.status===403);
 await assert.rejects(()=>parseDiscussionRequest(new Request(origin+"/api/__migration-read/discussion/"+p+"?role=admin"),origin),e=>e.status===400);
 for(const [code,expected] of [["42501",403],["P0002",404],["23505",409],["22023",400]])assert.equal(discussionResultStatus({code}),expected);
 assert.equal(discussionResultStatus({code:"P0001",message:"discussion_rate_limit"}),429);
});
test("proxy denies new feature when disabled, preserves same-origin and forwards enabled routes",async()=>{
 const base={NEXT_PUBLIC_SUPABASE_URL:"https://fuzwuotlbodlpkwcqygj.supabase.co",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_fixture",BUILDMAP_APP_ORIGIN:origin};
 let forwarded=0;const transport=async()=>{forwarded++;return new Response("{}",{headers:{"Content-Type":"application/json","X-BuildMap-Backend":"supabase-edge-app-qa"}})};
 const get=()=>new Request(origin+"/api/__migration-read/discussion/"+p);
 assert.equal((await fullAppProxy(get(),base,transport)).status,404);assert.equal((await fullAppProxy(request("discussionInviteAction",{builderId:u,role:"reader"}),base,transport)).status,404);assert.equal(forwarded,0);
 const env={...base,BUILDMAP_DISCUSSION_ENABLED:"1"};
 assert.equal((await fullAppProxy(get(),env,transport)).status,200);
 assert.equal((await fullAppProxy(request("discussionInviteAction",{builderId:u,role:"reader"}),env,transport)).status,200);
 assert.equal((await fullAppProxy(request("discussionInviteAction",{builderId:u,role:"reader"},{Origin:"https://other.invalid"}),env,transport)).status,403);assert.equal(forwarded,2);
});
