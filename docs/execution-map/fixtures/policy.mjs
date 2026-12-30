// Fixture-only: proposed domain policy, not wired to production.
export function decideCapability({actorId, projectOwnerId, action, entitlement, now}) {
  const own = typeof actorId === "string" && actorId.length > 0 && actorId === projectOwnerId;
  if (!own) return false;
  if (["core.read","core.write","roadmap.manual","history.read","job.cancel"].includes(action)) return true;
  if (!["job.request","job.claim","job.heartbeat","job.retry","report.auto","inbox.review"].includes(action)) return false;
  return entitlement?.source === "fixture-trusted-server" &&
    entitlement?.accountId === actorId && entitlement?.plan === "pro" &&
    Number.isSafeInteger(now) && Number.isSafeInteger(entitlement.expiresAt) && entitlement.expiresAt > now;
}
export function evaluateCriterion({criterion, evidence, now}) {
  if (!criterion || !evidence || !Number.isFinite(now) || !Number.isFinite(evidence.observedAt) ||
      evidence.observedAt > now || !Number.isFinite(criterion.maxAgeMs) || criterion.maxAgeMs < 0 ||
      now-evidence.observedAt > criterion.maxAgeMs ||
      evidence.projectId !== criterion.projectId || evidence.revisionId !== criterion.revisionId ||
      evidence.criterionId !== criterion.id || evidence.source !== criterion.source ||
      evidence.conflict !== false || evidence.completeCoverage !== true) return "UNKNOWN";
  if (criterion.source === "manual") {
    return evidence.ownerVerified === true && evidence.actorId === criterion.ownerId &&
      evidence.approvalFingerprint === criterion.fingerprint ? "PASS" : "UNKNOWN";
  }
  if (criterion.source !== "github" || evidence.independent !== true ||
      !/^[a-f0-9]{40}$/.test(criterion.sha ?? "") || evidence.sha !== criterion.sha ||
      evidence.repositoryId !== criterion.repositoryId ||
      !Number.isSafeInteger(evidence.attempt) || evidence.attempt < 1 ||
      evidence.attempt !== evidence.latestAttempt) return "UNKNOWN";
  return ["PASS","FAIL","PENDING"].includes(evidence.outcome) ? evidence.outcome : "UNKNOWN";
}
export function computeProgress({approved, milestones}) {
  if (approved !== true || !Array.isArray(milestones) || milestones.length === 0 ||
      new Set(milestones.map(x=>x.id)).size !== milestones.length ||
      milestones.some(m=>!Number.isFinite(m.weight)||m.weight<=0||
      !Array.isArray(m.criteria)||!m.criteria.some(c=>c.required===true)||
      new Set(m.criteria.map(c=>c.id)).size!==m.criteria.length)) return {state:"NOT_CALCULABLE"};
  const required = milestones.flatMap(m=>m.criteria.filter(c=>c.required===true));
  const complete = milestones.filter(m=>m.criteria.filter(c=>c.required===true).every(c=>c.state==="PASS"));
  const totalWeight = milestones.reduce((a,m)=>a+m.weight,0);
  if (!Number.isFinite(totalWeight)) return {state:"NOT_CALCULABLE"};
  return {state:"CALCULABLE", percent:100*complete.reduce((a,m)=>a+m.weight,0)/totalWeight,
    required:required.length, passed:required.filter(c=>c.state==="PASS").length,
    unknown:required.filter(c=>!["PASS","FAIL","PENDING"].includes(c.state)).length};
}
export function reviewOutcome({item, actorId, projectOwnerId, currentFingerprint, disposition}) {
  if (typeof actorId !== "string" || !actorId || actorId !== projectOwnerId || item?.ownerId !== actorId ||
      item.status !== "needs_review" || item.fingerprint !== currentFingerprint ||
      !["acknowledged","rejected"].includes(disposition)) return null;
  // Acknowledging a finding is not criterion PASS or Decision approval.
  return {...item, status:disposition, acknowledgedBy:actorId};
}

