-- Local synthetic database only. Actual deployed-schema RPC and role boundaries.
-- A 12-month narrative replay, not elapsed wall-clock time; all changes rollback.
\set ON_ERROR_STOP on
begin;
do $$begin assert current_database()='buildmap_year_qa' and inet_server_addr()='127.0.0.1'::inet,'local synthetic DB only';end$$;
insert into auth.users(id,email) values
 ('aa510000-0000-4000-8000-000000000001','year-owner@fixture.invalid'),
 ('aa510000-0000-4000-8000-000000000002','year-designer@fixture.invalid'),
 ('aa510000-0000-4000-8000-000000000003','year-tester@fixture.invalid'),
 ('aa510000-0000-4000-8000-000000000004','year-observer@fixture.invalid');
insert into public.user_profiles(id,auth_user_id,display_name,account_status) values
 ('aa510000-0000-4000-8000-000000000011','aa510000-0000-4000-8000-000000000001','QA 혼자 시작한 개발자','active'),
 ('aa510000-0000-4000-8000-000000000012','aa510000-0000-4000-8000-000000000002','QA 접근성 디자이너','active'),
 ('aa510000-0000-4000-8000-000000000013','aa510000-0000-4000-8000-000000000003','QA 모바일 테스터','active'),
 ('aa510000-0000-4000-8000-000000000014','aa510000-0000-4000-8000-000000000004','QA 독립 관찰자','active');
insert into public.builder_profiles(id,user_profile_id,public_display_name,is_public) values
 ('aa510000-0000-4000-8000-000000000021','aa510000-0000-4000-8000-000000000011','QA 개인 개발자',false),
 ('aa510000-0000-4000-8000-000000000022','aa510000-0000-4000-8000-000000000012','QA 디자이너',false),
 ('aa510000-0000-4000-8000-000000000023','aa510000-0000-4000-8000-000000000013','QA 테스터',false),
 ('aa510000-0000-4000-8000-000000000024','aa510000-0000-4000-8000-000000000014','QA 관찰자',false);
set local role authenticated;
select set_config('request.jwt.claim.sub','aa510000-0000-4000-8000-000000000001',true);
select public.create_project_once(gen_random_uuid(),'QA · 동네 산책 지도','개인용 산책 기록, 비공개 원문과 공개 진행 기록을 분리')->>'id' as pid \gset
select set_config('buildmap.year_pid',:'pid',true);
do $$declare p uuid:=current_setting('buildmap.year_pid')::uuid; n uuid; d uuid;begin
 assert public.community_project(p) is null,'new private project exposed';
 n:=(public.create_rough_note_once(gen_random_uuid(),p,'M01 개인 기록: 기존 지도에서 쉬운 길을 찾기 어렵다. PRIVATE_QA_MARKER')->>'id')::uuid;
 d:=public.create_manual_change_card(p,n,'decision_changed','M01 목표를 산책 경로 찾기로 좁힘','초기 이용 범위 정의','가상 사용자 인터뷰','간단한 지도','산책 경로부터 구현','M02 지도와 목록 비교',null,null,'normal');
 update public.change_cards set work_status='approved',approved_by_builder_profile_id='aa510000-0000-4000-8000-000000000021',approved_at=now()-interval '11 months' where id=d;
 assert exists(select 1 from public.change_cards where id=d and work_status='approved');
 perform public.community_set_profile(true,'QA 산책지도 개발자','합성 연간 여정');
 raise notice 'M01 create private project, capture and approve decision';
end$$;
select set_config('request.jwt.claim.sub','aa510000-0000-4000-8000-000000000002',true);
do $$declare r jsonb;begin
 perform public.community_set_profile(true,'QA 접근성 디자이너','가상 디자인 활동');
 r:=public.create_project_once(gen_random_uuid(),'QA · 휴식 공간 관찰','동네의 쉼터 접근성을 관찰하는 합성 독립 프로젝트');
 perform set_config('buildmap.year_peer',r->>'id',true);
end$$;
-- Existing app publish action uses owner-scoped update; then explicit separate community opt-in.
update public.projects set visibility_status='public',public_slug='qa-year-design-observation' where id=current_setting('buildmap.year_peer')::uuid;
do $$declare p uuid:=current_setting('buildmap.year_peer')::uuid;begin
 perform public.community_set_project(p,true,'QA 쉼터 접근성 관찰','보도와 쉼터 사용성 관찰');
 perform public.community_set_project_technologies(p,ARRAY['디자인','지도']);
 perform public.community_write_update(p,null,'progress','testing','M02 쉼터 위치 표시의 접근성 검토',now()-interval '10 months',gen_random_uuid());
end$$;
select set_config('request.jwt.claim.sub','aa510000-0000-4000-8000-000000000001',true);
do $$declare p uuid:=current_setting('buildmap.year_peer')::uuid;u uuid;begin
 assert public.community_project(p) is not null;
 u:=(public.community_project_updates(p,null,null,1)->0->>'id')::uuid;
 perform public.community_follow('project',p,true);
 perform public.community_follow('person','aa510000-0000-4000-8000-000000000022',true);
 perform public.community_like(u,true);
 perform public.community_save('project',p,true);
 perform public.community_write_comment(p,u,null,'M02 지도 대비와 색 구분을 참고하겠습니다.',gen_random_uuid());
 assert jsonb_array_length(public.community_get_me()->'project_follows')=1;
 raise notice 'M02 discovery, follow, like, comment, save existing builder';
end$$;
update public.projects set visibility_status='public',public_slug='qa-year-walk-map' where id=current_setting('buildmap.year_pid')::uuid;
do $$declare p uuid:=current_setting('buildmap.year_pid')::uuid;begin
 perform public.community_set_project(p,true,'QA 동네 산책 지도','동네 산책길, 쉼터, 접근성 개발 과정 공개');
 perform public.community_set_project_technologies(p,ARRAY['지도','웹','접근성']);
 assert public.community_project(p) is not null;
 raise notice 'M03 explicit public share, private original excluded';
end$$;
-- Each month's action occurs in order. Dates are explicit simulated development event dates.
do $$declare p uuid:=current_setting('buildmap.year_pid')::uuid;m integer;body text;n uuid;d uuid;stage text;u uuid;design_request uuid;test_request uuid;r jsonb;blocked boolean;
 titles text[]:=ARRAY['M03 지도 탐색 첫 구현','M04 모바일 지도 조작 단순화','M05 쉼터 필터 추가','M06 접근성 체크리스트 검증','M07 테스트 참여자 확보','M08 잘못된 위치 신고 개선','M09 오프라인 저장 실험','M10 베타 출시','M11 재방문 불편 개선','M12 인수인계 및 회고'];
 changes text[]:=ARRAY['목록 대신 지도에서 장소를 먼저 선택','한 손 조작 위해 확대 버튼 이동','쉼터 필터를 바로 찾기','색 대비에만 의존하지 않는 표시','가상 3명에게 테스트 요청','위치 신고 처리 및 확인 상태','오프라인에서는 최근 경로 유지','베타 피드백부터 확인','최근 본 산책길 재접근 개선','남은 다음 확인과 이유 기록'];
begin
 for m in 3..12 loop
  perform set_config('request.jwt.claim.sub','aa510000-0000-4000-8000-000000000001',true);
  body:=titles[m-2]||': '||changes[m-2];
  n:=(public.create_rough_note_once(gen_random_uuid(),p,body||' PRIVATE_QA_DETAIL')->>'id')::uuid;
  d:=public.create_manual_change_card(p,n,'decision_changed',titles[m-2],changes[m-2],'합성 검수 근거','선택한 방향',changes[m-2],case when m<12 then titles[m-1] else '다음 해 팀 인수인계 확인' end,null,null,'normal');
  update public.change_cards set work_status='approved',approved_by_builder_profile_id='aa510000-0000-4000-8000-000000000021',approved_at=now()-make_interval(months=>12-m) where id=d;
  stage:=case when m<6 then 'building' when m<10 then 'testing' when m=10 then 'beta' else 'operating' end;
  u:=(public.community_write_update(p,null,case when m=10 then 'milestone' else 'progress' end,stage,body,now()-make_interval(months=>12-m),gen_random_uuid())->>'id')::uuid;
  assert u is not null;
  -- Fixture time passage only: the genuine rate check has already run. Shift just
  -- this synthetic month's publication timestamp, never disable rate policy.
  execute 'reset role';
  update private.community_updates set published_at=event_at where id=u and project_id=p;
  execute 'set local role authenticated';
  if m=5 then
   perform set_config('request.jwt.claim.sub','aa510000-0000-4000-8000-000000000002',true);
   perform public.community_follow('project',p,true);perform public.community_follow('person','aa510000-0000-4000-8000-000000000021',true);
   perform public.community_like(u,true);
   perform public.community_write_comment(p,u,null,'M05 접근성 표시를 실제 체크리스트로 보완하겠습니다.',gen_random_uuid());
   raise notice 'M05 designer joins discussion; public update liked and commented';
  elsif m=6 then
   perform set_config('request.jwt.claim.sub','aa510000-0000-4000-8000-000000000002',true);
   r:=public.community_collaborate(p,'M06 접근성 테스트와 디자인 검토 협업 제안',gen_random_uuid());design_request:=(r->>'id')::uuid;
   raise notice 'M06 designer proposes collaboration';
  elsif m=7 then
   perform set_config('request.jwt.claim.sub','aa510000-0000-4000-8000-000000000003',true);
   perform public.community_set_profile(true,'QA 모바일 테스터','가상 검수 활동');perform public.community_follow('project',p,true);
   perform public.community_like(u,true);perform public.community_write_comment(p,u,null,'M07 저사양 휴대전화와 오프라인 테스트를 함께 하겠습니다.',gen_random_uuid());
   r:=public.community_collaborate(p,'M07 모바일 검수와 베타 운영을 돕고 싶습니다.',gen_random_uuid());test_request:=(r->>'id')::uuid;
   raise notice 'M07 tester proposes collaboration';
  elsif m=8 then
   assert public.community_respond_collaboration(design_request,true)->>'status'='accepted';
   assert public.community_respond_collaboration(test_request,true)->>'status'='accepted';
   assert jsonb_array_length(public.community_collaborations(30,null,null))=2;
   raise notice 'M08 both collaboration requests accepted';
  elsif m=9 then
   perform set_config('request.jwt.claim.sub','aa510000-0000-4000-8000-000000000002',true);
   assert public.community_collaborations(30,null,null)->0->>'status'='accepted';
   assert (select count(*) from public.rough_notes where project_id=p)=0,'private notes leaked to accepted teammate';
   blocked:=false;begin perform public.create_rough_note_once(gen_random_uuid(),p,'M09 accepted teammate attempt');exception when insufficient_privilege then blocked:=true;end;
   assert blocked,'accepted person unexpectedly received private edit access';
   raise notice 'M09 confirmed product gap: collaboration accepted, private team work still forbidden';
  elsif m=10 then
   perform set_config('request.jwt.claim.sub','aa510000-0000-4000-8000-000000000004',true);
   perform public.community_set_profile(true,'QA 관찰자','가상 관찰 활동');
   assert jsonb_array_length(public.community_collaborations(30,null,null))=0,'collaboration inbox leaks';
   assert public.community_project(p) is not null;
   perform public.community_save('project',p,true);
   raise notice 'M10 observer discovers public beta and saves project, no collaboration details';
  elsif m=11 then
   assert jsonb_array_length(public.community_notifications(30,null,null)->'items')>=4,'collaboration and interaction notifications missing';
   assert jsonb_array_length(public.community_saved_ids()->'projects')=1,'saved peer project missing';
   raise notice 'M11 returning owner checks notifications and saved projects';
  end if;
  raise notice 'M% recorded %',m,titles[m-2];
 end loop;
 assert (select count(*) from public.change_cards where project_id=p and work_status='approved')=11;
 assert jsonb_array_length(public.community_project_updates(p,null,null,20))=10;
 assert position('PRIVATE_QA' in public.community_project_updates(p,null,null,20)::text)=0;
 raise notice 'M03–M12 chronological records, ten public updates and eleven private decisions';
end$$;
select set_config('request.jwt.claim.sub','aa510000-0000-4000-8000-000000000001',true);
\if :{?snapshot}
\pset format unaligned
\pset tuples_only on
\o :snapshot
select jsonb_build_object(
 'fixture',true,'context',public.community_get_me(),
 'projects',jsonb_build_array(public.community_project(current_setting('buildmap.year_pid')::uuid),public.community_project(current_setting('buildmap.year_peer')::uuid)),
 'profiles',jsonb_build_array(public.community_profile('aa510000-0000-4000-8000-000000000021'),public.community_profile('aa510000-0000-4000-8000-000000000022'),public.community_profile('aa510000-0000-4000-8000-000000000023'),public.community_profile('aa510000-0000-4000-8000-000000000024')),
 'updates', public.community_project_updates(current_setting('buildmap.year_pid')::uuid,null,null,30) || public.community_project_updates(current_setting('buildmap.year_peer')::uuid,null,null,30),
 'comments',(select coalesce(jsonb_object_agg(x->>'id',public.community_comments((x->>'project_id')::uuid,(x->>'id')::uuid,null,null,20)),'{}'::jsonb) from jsonb_array_elements(public.community_project_updates(current_setting('buildmap.year_pid')::uuid,null,null,30) || public.community_project_updates(current_setting('buildmap.year_peer')::uuid,null,null,30)) x),
 'collaborations',public.community_collaborations(30,null,null),
 'notifications',public.community_notifications(30,null,null),'savedIds',public.community_saved_ids(),'saved',public.community_saved('',null,null,30),
 'technologies',jsonb_build_object(current_setting('buildmap.year_pid'),public.community_project_technologies(current_setting('buildmap.year_pid')::uuid),current_setting('buildmap.year_peer'),public.community_project_technologies(current_setting('buildmap.year_peer')::uuid)),
 'coreProject',(select to_jsonb(p) from public.projects p where id=current_setting('buildmap.year_pid')::uuid),
 'decisions',(select jsonb_agg(to_jsonb(c) order by c.approved_at) from public.change_cards c where project_id=current_setting('buildmap.year_pid')::uuid),
 'notes',(select jsonb_agg(to_jsonb(n) order by n.created_at) from public.rough_notes n where project_id=current_setting('buildmap.year_pid')::uuid)
);
\o
\pset tuples_only off
\endif
do $$declare p uuid:=current_setting('buildmap.year_pid')::uuid;begin
 assert (select count(*) from public.rough_notes where project_id=p)=11;
 assert (select count(*) from public.change_cards where project_id=p and work_status='approved')=11;
 assert jsonb_array_length(public.community_collaborations(30,null,null))=2;
 perform public.community_set_project(p,false,'QA 동네 산책 지도','비공개 전환');
 assert public.community_project(p) is null;
 raise notice 'M12 project review: 11 private records/decisions, 10 public updates, two accepted collaborators, private transition tested';
end$$;
select set_config('request.jwt.claim.sub','aa510000-0000-4000-8000-000000000002',true);
do $$begin assert jsonb_array_length(public.community_collaborations(30,null,null))=0,'private project collaboration still visible';raise notice 'M12 confirmed history gap: accepted collaboration disappears after community private transition';end$$;
reset role;
rollback;
\echo YEAR_JOURNEY_COMPLETE
