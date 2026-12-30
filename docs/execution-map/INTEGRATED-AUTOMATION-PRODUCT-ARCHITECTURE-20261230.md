# BuildMap 통합 제품·기술 정본 — 2026-12-30

상태: 사용자 동의 방향의 개발 설계 / 구현·출시·가격 확정 아님. 기존 운영 main 3ebf1d1 및 이전 검증 브랜치 d16c140은 별도로 보존한다. 근거 이미지: BuildMap-Technical-Architecture.png, BuildMap-Execution-Flow.png (사용자 승인 디자인 참조).

## 1. 상품 경계

|기능|Free|Pro (개인)|Team (향후)|
|---|---|---|---|
|프로젝트 / Capture → Review → 승인 Decision / 기존 기록|유지|동일|동일|
|로드맵·기본 진척·수동 근거와 검수|사용 가능|동일|동일|
|수동 GitHub 근거 확인 / 기존 연동|기존 의미 유지|동일|동일|
|자동 작업 실행 / 독립 CI 확인 / PIE 보고서 자동 분석|없음|등록 개인 Runner|공용 Runner 및 팀 권한(향후)|
|자동화 검수함/작업 인수인계/재시도/충돌 예방|자동화 없음, 기존 수동 Review 유지|사용 가능|공동 검수·역할·감사(향후)|

구독은 BuildMap 자동화 기능의 권한이다. AI 도구 라이선스·사용량/요금·할당량은 고객 제공 및 별도. 사용자 승인 없는 API 비용, 결제 구축, 가격, 체험기간, 팀 요금 및 제공량은 확정하지 않는다. Free를 다운그레이드해도 기존 프로젝트·결정·기록·수동 기능·기본 진척도가 보존되고, 기존 자동 실행 이력은 소유자 열람 가능; 새 실행/재시도/자동 갱신만 거부한다. 취소·중지·보안 조치는 언제나 허용. Team은 아직 부여/판매 불가, 개인 역할·소유권만 MVP.

## 2. 실제 재사용 감사

- BuildMap 운영 main 3ebf1d1: Project, Capture, Review, Decision, GitHub/Figma/Notion 연결, 외부 피드백 구현. 기존 독립 EM-0 감사와 EM-1~7 정의는 docs/execution-map/TECHNICAL_ROADMAP.md, EM0_BOUNDARY_AUDIT.md. EM-1 구현 전; 진행률·실행 큐·구독 권한은 미구현. Core Project/Decision IDs, GitHub 직접 확인 패턴, RLS만 재사용. 제품 Decision 기록과 기술 작업 검증을 분리. 기존 project_links 및 change_cards.evidence를 실행 저장소로 남용하지 않는다. PIE 경계 문서는 계속 유효.
- Development-Autopilot GitHub main 27a7684는 설계 문서만. 실제 홈 PC의 별도 브랜치 home/autopilot-v0.4.46 @ 27a5df9에는 local/scheduler.js, store.js, decision-gate.js, github-verifier.js, watchtower-client.js, execution-loop.js, execution-adapter.js, CI archive 및 Chrome UI가 존재. execution-adapter는 deterministic mock (수신≠완료, 독립 inspect), CI archive는 Watchtower DB 쓰지 않는 자체 저장. 상태·계획 fingerprint·승인 만료·정확한 workstream 증거를 재사용할 후보로 삼되 라이브러리 호환 시험 필요. Chrome 소비자 UI 입력/대화 탭 자동화는 새 BuildMap에 넣지 않는다. 공식 CLI Runner 어댑터는 신규 구현이며 기존 프로그램이 CLI 실행을 제공한다고 주장하지 않는다. 로컬 브랜치와 main 차이를 원본 그대로 보존, 무단 브랜치 병합 금지.
- CI-Watchtower main a3dc012, Windows v0.3.40: src-tauri/src/autopilot_bridge.rs 및 docs/integrations/development-autopilot.md에 읽기 전용 버전 1 loopback bridge와 Windows Credential Manager 인증 구현. GET 건강과 runs 등 직접 읽기, 정확한 repository/SHA/run ID/attempt, evidence freshness·attribution conflict 구분. safeToAdvance=false 고정, completeCoverage=false. 독립 GitHub 원본에서 현재 PR head 및 필수 checks를 별도 확인. 동일 PC에 앱이 설치·정상 실행 및 동일 OS 사용자 인증이면 사용 가능. 실제 운영 사용자 기기에서 새 bridge 연결/실행 검증은 아직 안 함. 앱의 프로젝트 registry/SQLite 쓰기, 포트 공개, PAT 공유 금지.
- Project_Intelligence_Engine main 7368fc0: Python pie CLI, git/gh 기반 change impact, protected path, deterministic evidence, defect/recheck, trust report 및 buildmap metadata export (src/review_system/buildmap_cli.py, buildmap_export.py, schemas/buildmap-export.schema.json; tests/test_buildmap_export*). README mode=REPORT_ONLY, automation_authorized=false, pilot_authorized=false. PIE 원본 증거/리포트는 로컬, BuildMap에 허용된 메타데이터/해시/버전/소스 참조만. 선택적 adapter로 새 연결, PIE core 변경/Trust 자체 승인/자동 리뷰 승격 금지. 설치·형식 버전·실제 라이브 report 검증 전 자동 연결 완료 아님.
- CLI 후보 공식 지원: Codex exec JSON ([OpenAI 공식 예제](https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex), [공식 플랫폼 설명](https://developers.openai.com/blog/codex-as-a-platform)); Claude Code noninteractive print/stream-json ([공식 CLI 문서](https://code.claude.com/docs/en/cli-reference), [sandboxing](https://code.claude.com/docs/en/sandboxing)). 런타임 설치 버전/지원 플래그/사용권/비용을 실제 연결 때 확인. 우선 Codex 하나, 향후 Claude Code 등 별도 adapter. 가격이나 무제한 실행 약속 아님. 웹 화면 매크로, 보호 우회, 무권한 접근 제외.

## 3. 목표 구조와 권한

Cloudflare 정적 웹/모바일 + 가벼운 제한적 요청 전달 → Supabase Edge Functions의 인증·프로젝트 소유·권한·승인 범위와 요청검증 → PostgreSQL RLS 및 atomic mutation. 작업 수행과 GitHub/PIE 장시간 작업은 등록된 고객 PC Runner로 이동해 Edge의 실행 제한과 서버 비용을 피한다. 서버와 Runner는 고정 HTTPS endpoint outbound 접속만(수신 포트 불필요); 서버에서 임의 원격 shell 명령 전송 API 금지. 클라이언트 UI/Runner의 plan 주장 불신.

서버가 인증된 사용자와 project 범위를 먼저 확인 후, 서버가 관리하는 entitlement 및 유효기간을 확인한다. 프로젝트 열람·수동 처리에는 구독 없음. 실행 요청, claim/heartbeat 및 새 결과/자동 분석/자동 재시도 등은 Pro 유효·기기 등록·승인 scope 결합. 이미 취소/만료된 grant는 새 실행 금지; 진행 중 실행은 더 이상 작업/새 변경을 시작하지 않고 종료/격리, 이전 이력·취소·안전한 정리만 허용. UI 숨김과 별개로 Edge에서 검증 및 DB RPC에서 소유/권한/lease/idempotency를 원자 확인. 향후 결제 상태는 서버 검증 공급자 이벤트, 유료 grant 기록은 관리자 전용, 서비스 역할 키와 결제 키 클라이언트/Runners 전달 금지. 결제 없는 fixture에만 synthetic grant 사용. 팀 entitlement/초대/공용 runner의 정책은 후속 별도 설계.

등록: 승인된 사용자 세션에서 일회성 짧은 TTL pairing challenge(재사용 불가) → 로컬 기기가 keypair 생성, 서명 검증 후 기기 identity·소유자·scope 등록; 개인키 OS 보안 저장. TLS, 요청 nonce/재생 방지, revocation 및 만료; 원시 토큰을 프로젝트/작업 이력에 저장하지 않는다. 허용 repo/branch/local root를 기기에서 직접 확인한 뒤 immutable 작업 scope로 binding. Runner는 구독과 승인된 fingerprint 검증 후 로컬 temp/worktree에서만 실행. 원본 repo, main, 다른 프로젝트 경로, OS·credential directories 접근 차단. symlink/junction/realpath 및 repo ID 재확인, 별도 저권한 OS sandbox, 네트워크 기본 제한/필요한 공식 provider endpoint만, environment allowlist. shell 문자열·사용자 제공 실행 파일이 아니라 고정 adapter/argument schema; 출력 size limit/secret redaction, prompt injection은 외부 근거로 처리하고 작업 범위를 넓히지 않는다. 자동 설치, 권한 확대, 외부 결제/배포/merge, 무제한 비용, destructive 작업은 금지; repo를 쓰는 작업은 별도 scope 승인 필요. 실제 CLI 인증/요금/샌드박스/권한 승인 없이 실행하지 않는다.

## 4. 실행 순환과 저장 계약 (구체화 대상)

로드맵 revision에 이미 승인된 목표, 가중치, 필수 criterion → 서버 job 요청 승인 및 scope hash → 등록 Runner가 job claim → 작업 결과/증거 참조 → 독립 verify → PASS 또는 FAIL / UNKNOWN → 필요한 경우 사람 판단 → 다음 승인된 작업. Capture/Review/Decision은 별도이며 AI/Runner/Watchtower/PIE는 사람 결정 승인권이 없다.

Additive tables: execution_tracks, roadmap_revisions, milestones, completion_criteria, execution_evidence, criterion_evidence_links, criterion_evaluations. 승인 revision immutable·중복 금지/역사 denominator 보존. 보조 automation_jobs, job_attempts, registered_runners, scope_grants, evidence_receipts, review_items, handoff_snapshots, append-only status_events, server_entitlements. FK와 RLS project-owner scope, 중복·버전 uniqueness, private evidence와 public view 분리. raw source/secret/log/session transcript 저장 최소화. 외부 reference는 provider, stable repo identity/PR/run/attempt/exact SHA, source timestamp, verified status, freshness deadline, digest, rule/version, sanitized summary, optional ACL-protected URL. private URL은 소유/권한 재검증 후 표시; public portfolio/Scout 응답·logs에 숨김. evidence reference만으로 접근권이나 실제 승인 증명 불가.

Job id + owner + project + revision + scope + criterion/task + base SHA + adapter version + request fingerprint를 immutable. 동일 idempotency key 동일 payload만 기존 job 반환, 동일 key 다른 payload 409. 한 repo/worktree writer lease, 서로 충돌 가능 경로는 fail closed. claim atomically compare-and-set/row lock, expiring lease + monotonically increasing fencing token, heartbeat with actual runner identity. 결과/outcome duplicate receipt de-dupe, stale token·다른 기기·revision/head 변경은 거부/증거 격리. Lease timeout에서 기존 실행이 끝났다고 단정 금지; 로컬 process/PR/작업공간 상태 독립 reconciliation→재시도 승인 판단. 정확한 결과가 없는 경우 UNKNOWN. 제한된 backoff/max attempts/시간·비용 한도, offline pause/429 retry-after, global stop 및 cancel idempotent, 안전 정리. 새로운 다음 단계 자동 진행은 검증·scope 모두 충족 시에만 허용. Runner process receipt=accepted/running이지 complete 아님. 사람이 승인을 보류/거부하면 stop.

통합 자동화 검수함: 각 카드에 프로젝트/작업, 정확한 revision/SHA, 요청한 scope, 독립 관찰 결과·근거·실패와 누락, 다음에 할 수 있는 일, 승인 필요 여부; 항목 상태 needs_review/acknowledged/rejected/superseded, 확인 행위 actor/time/승인 scope/version fingerprint. CI 녹색, PIE 보고서, AI 자기보고만으로 완료/Decision 승인 금지. 오래된 결과는 superseded; 사람이 승인해도 실제 FAIL/UNKNOWN을 PASS로 바꾸지 않고, 별도 manual criterion만 승인 가능. 기존 수동 Review와 신규 automation inbox는 접근·의미 독립.

인수인계: 프로젝트·track·현재 revision/criterion·작업 base bind, 마지막 verified checkpoint 및 결과 references, unresolved blockers, pending human decision, 다음 허용된 작업·남은 시도/예산. 새 Runner/세션은 최신 head/lease/승인 유효성 재평가; 로컬 CLI session id is opaque provider-local reference, API keys/raw chat 금지. 충돌 시 양 작업 pause하고 source diff 및 독립 검사로 검수함 제공. 임의 merge/rebase/overwrite는 하지 않는다.

## 5. 진척도와 검증

기존 EM roadmap rule를 기준: required criteria ALL PASS인 milestone의 승인 weight / 승인 revision의 전체 적용 milestone weight × 100. 누락·오래됨·권한 없음·HEAD 불일치·중복/충돌→UNKNOWN, actual failed→FAIL, 진행 중→PENDING, 모든 required PASS→완료. required 없는 milestone/누락 weight·revision 미승인→NOT_CALCULABLE, unknown을 denominator에서 삭제 금지. Optional 조건은 별도 표시. Source CI는 exact SHA 및 required checks 최신 attempt 독립 확인, criterion별 type (manual acceptance, check, merged PR, artifact, deployed environment). 변화한 scope와 실제 progress 변화 분리. 자동화 report-only는 어떠한 승격 권한도 아님. UI는 0%와 모름 구분, 분모/근거/시간/블로커를 보이는 방식.

## 6. 단계와 MVP (기존 번호 절대 변경 금지)

|단계|실행|검증|
|---|---|---|
|EM-0 재확인|본 감사/기존 EM0/현 migration branch, provider 계약 확인|근거 및 재사용/미구현 분리. 운영 변경 없음|
|EM-1|revisioned roadmap + manual criteria + owner RLS / storage|두 revision 보존, 교차 사용자 거부, 수동 근거/기존 Free 기능 독립|
|EM-2|기존 GitHub 연결 통한 사용자 요청 검증 adapter, exact ref/중복 방지|fixture mismatch/current head/누락/권한 오류, 실제 연결은 이전 승인 후|
|EM-3|deterministic evaluator + evidence coverage|무근거·오래된 결과·0분모·optional-only·AI 자기보고 거부|
|EM-4|기존 프로젝트 안 별도 Execution Map UI|모바일/PC, 승인 revision과 계산 이유, 수동 근거, 기존 Decision 그대로|
|EM-5|MVP QA 및 승인 검수|한 synthetic repo·한 프로젝트로 Free 지도/수동 검증 전 과정, auth/RLS 및 기존 core 회귀. 실 repo 운영 승인 전 격리|
|AU-1 (독립 후속)|서버 entitlement/automation inbox/수동 handoff 초안 + synthetic Pro|Free의 기본 기능과 downgrade 보존, 소유 확인, client 권한 위조/가짜 승인 거부. 결제/Team 미구현|
|AU-2|outbound Runner registration + leased queue, mock adapter, conflict/cancel/retry|offline/timeout/resume/nonce replay/두 runner 경쟁/expired grant 및 stale fencing, sandbox isolation|
|AU-3|공식 Codex CLI one-device minimum; optional Claude later|실 CLI 인증/비용/권한 승인 후 테스트; 동일 repo temp worktree, machine-readable result/independent verify, no auto merge|
|AU-4|Watchtower read bridge 및 선택 PIE report adapter|read-only + current head/required checks 독립 검수, stale/incomplete/absence UNKNOWN, 실패는 core에 영향 없음|
|AU-5|Pro MVP end-to-end 승인, entitlement service 결제 연동 설계 별도|사람 승인→claim→실행→검수→인수인계; 실제 과금/권한 변경은 별도 승인|
|EM-6/EM-7·Team|기존 후속 milestone links/AI suggestions, 이후 팀 역할/공동 검수/감사|별도 제품 승인; Free/Pro 개인 기능 출시의 전제 아님|

초기 MVP는 EM-1~5 Free + AU-1~3 단일 사용자 단일 기기 단일 provider, AU-4 CI/PIE 선택 연결로 충분. 설계 후 첫 독립 코드는 순수 엔진과 권한·검수함 정책 fixture만(실제 UI/API/DB/Runner/과금 이전 단계), 기존 앱 wiring 없음. 이후 격리 PG migration/RLS, read/write Edge route, UI 순서. 관련 source는 docs/execution-map/TECHNICAL_ROADMAP.md 기존 EM-0~7 번호와 의미 유지. 실제 설치·기능·승인 검증 없이 단계 DONE 표기 금지.

## 7. 무료 Cloudflare 이전 별도 선행 경로

기존 d16c140 이전 브랜치에서 Cloudflare 정적+Supabase Edge 전체 50 action, 8 API에 대한 격리 검증 완료. 13 화면 isolated browser; 실제 읽기 검수판 50 요청 성공, Cloudflare P99 3.036ms, 그러나 전체 신규 앱 live write·CPU는 미검증. 원본 Vercel, production DB와 기존 user 데이터 유지. 기존 피드백 owner review SQL 변경 승인, provider 암호화 v2 wiring 및 Figma/Notion/GitHub 재연결 후 실제 검증, AI Gateway 인증 및 허용된 모델 호출, 전체 운영 전환/최종 승인 남음. 본 제품 통합과 별도의 선행 트랙이며 신규 provider 키나 기존 OAuth 수정, DB migration, 과금 추가, main 병합 / 운영 배포를 이 문서로 승인하지 않는다. Vercel 이전 blocker를 신규 Pro 기능으로 덮거나 앞선 이전 검증을 다시 수행할 필요 없음.

운영 적용 전 현재 공식 무료 할도/실측, DB backup/reversible migration, feature flag 기본 off, core regression, 실제 사용자 검수 및 별도 승인을 확인한다.

## 8. 단일 계정 공개 커뮤니티 (별도 C-track)

[승인된 제품 방향](../product/UNIFIED-PROJECT-COMMUNITY-20261230.md): 별도 Scout 역할 강제하지 않고 하나의 계정으로 프로젝트 운영·공개 발전 기록 탐색·팔로우·댓글·피드백. Free 커뮤니티/Pro 자동화 구분. 실제 권한, 공개 투영과 기존 기록 보존; 별도 구현 및 운영 승인 필요.
