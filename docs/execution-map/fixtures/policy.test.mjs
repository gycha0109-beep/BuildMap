import test from "node:test";
import assert from "node:assert/strict";
import {decideCapability,evaluateCriterion,computeProgress,reviewOutcome} from "./policy.mjs";
const owner={actorId:"a",projectOwnerId:"a",now:100};
const grant={source:"fixture-trusted-server",accountId:"a",plan:"pro",expiresAt:101};
test("Free core and history remain after downgrade; cancel allowed",()=>{
  for(const action of ["core.read","core.write","roadmap.manual","history.read","job.cancel"])
    assert.equal(decideCapability({...owner,action}),true);
  assert.equal(decideCapability({...owner,action:"job.request",entitlement:{...grant,expiresAt:100}}),false);
});
test("owner, server fixture entitlement, scope and expiry required",()=>{
  assert.equal(decideCapability({...owner,action:"job.request",entitlement:grant}),true);
  for(const e of [null,{...grant,source:"client"},{...grant,accountId:"b"},{...grant,plan:"team"},{...grant,expiresAt:100}])
    assert.equal(decideCapability({...owner,action:"job.claim",entitlement:e}),false);
  assert.equal(decideCapability({...owner,projectOwnerId:"b",action:"core.read",entitlement:grant}),false);
  assert.equal(decideCapability({...owner,action:"unknown",entitlement:grant}),false);
});
const criterion={id:"c",projectId:"p",revisionId:"r",source:"github",maxAgeMs:10,sha:"a".repeat(40),repositoryId:"repo"};
const evidence={criterionId:"c",projectId:"p",revisionId:"r",source:"github",observedAt:95,conflict:false,completeCoverage:true,independent:true,sha:criterion.sha,repositoryId:"repo",attempt:2,latestAttempt:2,outcome:"PASS"};
const evaluate=(e,c=criterion)=>evaluateCriterion({criterion:c,evidence:e,now:100});
test("exact independent fresh CI passes, actual failure distinct",()=>{
  assert.equal(evaluate(evidence),"PASS");
  assert.equal(evaluate({...evidence,outcome:"FAIL"}),"FAIL");
  assert.equal(evaluate({...evidence,outcome:"PENDING"}),"PENDING");
});
test("stale head/current attempt and incomplete/foreign/conflict/self-report never pass",()=>{
 for(const e of [null,{...evidence,observedAt:89},{...evidence,observedAt:101},{...evidence,sha:"b".repeat(40)},{...evidence,attempt:1},{...evidence,completeCoverage:false},{...evidence,conflict:true},{...evidence,independent:false},{...evidence,repositoryId:"other"},{...evidence,revisionId:"other"},{...evidence,source:"pie"}])
   assert.equal(evaluate(e),"UNKNOWN");
});
test("manual acceptance is separate and requires matching owner/fingerprint",()=>{
 const c={...criterion,source:"manual",ownerId:"a",fingerprint:"f"};
 const e={...evidence,source:"manual",actorId:"a",ownerVerified:true,approvalFingerprint:"f"};
 assert.equal(evaluate(e,c),"PASS"); assert.equal(evaluate({...e,actorId:"b"},c),"UNKNOWN");
 assert.equal(evaluate({...e,approvalFingerprint:"old"},c),"UNKNOWN");
});
test("weighted denominator includes unknown; optional result not mandatory",()=>{
 const milestones=[{id:"m1",weight:1,criteria:[{id:"c1",required:true,state:"PASS"},{id:"c0",required:false,state:"FAIL"}]},{id:"m2",weight:3,criteria:[{id:"c2",required:true,state:"UNKNOWN"}]}];
 assert.deepEqual(computeProgress({approved:true,milestones}),{state:"CALCULABLE",percent:25,required:2,passed:1,unknown:1});
 assert.deepEqual(computeProgress({approved:false,milestones}),{state:"NOT_CALCULABLE"});
 assert.deepEqual(computeProgress({approved:true,milestones:[{id:"m",weight:1,criteria:[]}]}),{state:"NOT_CALCULABLE"});
});
test("review acknowledgment preserves FAIL; stale or unauthorized reject",()=>{
 const item={ownerId:"a",status:"needs_review",fingerprint:"f",result:"FAIL"};
 const request={item,actorId:"a",projectOwnerId:"a",currentFingerprint:"f",disposition:"acknowledged"};
 assert.equal(reviewOutcome(request).result,"FAIL");
 assert.equal(reviewOutcome({...request,actorId:"b"}),null);
 assert.equal(reviewOutcome({...request,currentFingerprint:"old"}),null);
});

