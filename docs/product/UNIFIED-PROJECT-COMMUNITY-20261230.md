# BuildMap 공개 커뮤니티 통합 결정 — 2026-12-30

상태: 제품 방향 승인, 별도 설계 브랜치. 운영 및 기존 계정 권한 변경 없음.

## 목적
BuildMap을 별도의 Builder/Scout 계정을 골라야 하는 서비스가 아니라, 하나의 계정으로 직접 프로젝트를 운영하는 동시에 다른 사람의 프로젝트 발전 과정과 검증된 결과를 발견·팔로우·피드백할 수 있는 공개 커뮤니티로 발전시킨다. Threads식 자연스러운 관계 형성을 참고하되 일반 소셜 플랫폼의 모든 기능을 모방하지 않는다.

## 기존 보존
- BuildMap Project/Decision/Capture/Review 및 기존 Scout 외부 피드백·공개 Builder 프로필의 원래 의미와 데이터 보존. 역할을 화면에서 가입 강제로 분리하지 않는다는 뜻이지, 기존 private 접근 제어·프로젝트 소유권·검수 권한을 없앤다는 뜻이 아니다.
- 공개 프로젝트는 소유자가 명시적으로 공개한 정보만 공개 투영. 공개 변화 이력에서도 승인된 Decision 중 공개 허용 데이터와 개별 공개 근거만 노출. 원본 민감정보, GitHub private refs/Notion/Figma 내용·작업 로그·runner secret 및 미공개 초안은 공개하지 않음.
- 기존 소유자/Scout 이용자가 한 계정으로 양쪽 동작 가능하게 additive capability mapping. 계정 탈취/이중 ID/기존 레코드 삭제 방지. 원본 role 값/권한 보존한 migration fixture 검증 후 실제 승인. 기존 Scout의 공개 경로는 호환 alias/redirect로 유지 계획, 영구 삭제 없음.
- 공개 여부를 재검사하는 RLS 또는 public-safe projection, 게시물 상태/차단/삭제 관련 승인된 의미를 그대로. 다른 프로젝트를 팔로우해도 private 내용이나 승인 권한이 생기지 않는다. 공개 종료 시 피드/캐시/검색에 즉시 제외, 원본 데이터는 유지. 사용자 identity 모호한 기존 데이터는 추정 통합 금지.

## MVP
1. 단일 가입·로그인→프로젝트 생성/수정(본인)과 공개 프로필/프로젝트 탐색 모두 사용 가능. 공개 프로필에는 사용자가 직접 공개한 이름/설명/공개 프로젝트만.
2. 공개 피드: 명시적으로 공개된 프로젝트 및 실제로 승인된 발전 기록, 공개 결과; 최신/팔로잉, 프로젝트별 필터와 공개 상세 탐색. 작업 실행량이나 AI 자기보고를 verified progreso로 포장하지 않는다. 0개/빈 상태 안내·모바일.
3. 사람과 프로젝트 별도 팔로우/취소, idempotent unique 관계, private·비공개 공개 여부에 맞춰 접근, 자기 팔로우 거부. 팔로우 공개 여부와 차단을 별도 명확한 정책으로 결정.
4. 로그인 사용자 공개 프로젝트 댓글/피드백, 기존 Feedback request·작성자/소유자 review invariant 보존. 댓글은 사람의 의견, 승인된 Decision 또는 PASS와 동일하지 않음. 신고·차단·삭제/숨김 최소 moderation, 취소/중복 방지, abuse rate controls. 공개 댓글에는 민감정보를 입력하지 않도록 안내. 협업 제안은 후속 단계(직접 DM·공용 runner·공동 소유권은 별도).
5. Free에서 탐색·팔로우·댓글/피드백·프로젝트 만들기와 기본 진척/기록 확인. Pro는 자동 실행 검증/Runner 및 자동화 검수함, Team은 공동 운영 권한 향후. 피드 노출이나 기본 상호작용은 결제 여부에 따라 강제하지 않음.

## 구현 순서 (Community C-track)
C-0 기존 users/profile/role/public-safe RLS 와 Scout/Builder/Feedback 실제 화면·계정·데이터 계약 read audit; 변경 없음.
C-1 격리에서 single-account capability 정책 및 기존 계정 mapping fixture. 기존 프로젝트가 없는 Scout 계정도 만들 수 있고, 기존 Builder가 탐색/피드백할 수 있음. private 경계 그대로, RLS 양방향 검증.
C-2 공개 필드 projection + 프로필/프로젝트 상세·발전 기록 + 신규 팔로우 관계, feed pagination·중복/비공개 전환·정렬 검수.
C-3 댓글/기존 Feedback 연결, moderation/신고/차단/오류 복구. 원래 owner review 권한 및 기존 기록 보존, duplicate/abuse 테스트.
C-4 PC·모바일 실제 synthetic 사용 시나리오(가입→프로젝트 생성→공개 전환→다른 계정 탐색/팔로우/댓글/피드백→비공개 전환→캐시 제거 및 교차 권한 차단), 기존 Core·EM 회귀, migration backup·rollback, 운영 승인.
후속 C-5 협업 제안과 적절한 수락/거절, 실제 팀 권한은 별도 Team 단계. 실시간 DM, 영상·광고·인플루언서 랭킹, 전체 SNS 기능 추가, 사용자정보 자동공개·데이터 삭제/roles 권한 일괄 개방 제외.

기존 Cloudflare 무료 이전 트랙은 계속 분리; 기존 DB·OAuth·과금·main·운영 배포를 변경하지 않는다. 승인된 제품 방향과 실제 구현을 구분.
