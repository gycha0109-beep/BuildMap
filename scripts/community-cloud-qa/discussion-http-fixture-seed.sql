-- Disposable local buildmap_discussion_qa only, never production.
\set ON_ERROR_STOP on
begin;
do $$begin assert current_database()='buildmap_discussion_qa' and inet_server_addr()='127.0.0.1'::inet,'synthetic only';end$$;
insert into auth.users(id,email) values
 ('aa520000-0000-4000-8000-000000000001','discussion-owner@fixture.invalid'),
 ('aa520000-0000-4000-8000-000000000002','discussion-contributor@fixture.invalid'),
 ('aa520000-0000-4000-8000-000000000003','discussion-reader@fixture.invalid'),
 ('aa520000-0000-4000-8000-000000000004','discussion-outsider@fixture.invalid');
insert into public.user_profiles(id,auth_user_id,display_name,account_status) values
 ('aa520000-0000-4000-8000-000000000011','aa520000-0000-4000-8000-000000000001','QA 산책지도 개발자','active'),
 ('aa520000-0000-4000-8000-000000000012','aa520000-0000-4000-8000-000000000002','QA 접근성 디자이너','active'),
 ('aa520000-0000-4000-8000-000000000013','aa520000-0000-4000-8000-000000000003','QA 모바일 테스터','active'),
 ('aa520000-0000-4000-8000-000000000014','aa520000-0000-4000-8000-000000000004','QA 관찰자','active');
insert into public.builder_profiles(id,user_profile_id,public_display_name,is_public) values
 ('aa520000-0000-4000-8000-000000000021','aa520000-0000-4000-8000-000000000011','QA 산책지도 개발자',false),
 ('aa520000-0000-4000-8000-000000000022','aa520000-0000-4000-8000-000000000012','QA 접근성 디자이너',false),
 ('aa520000-0000-4000-8000-000000000023','aa520000-0000-4000-8000-000000000013','QA 모바일 테스터',false),
 ('aa520000-0000-4000-8000-000000000024','aa520000-0000-4000-8000-000000000014','QA 관찰자',false);
insert into public.projects(id,owner_builder_profile_id,title,one_line_description,visibility_status,public_slug,lifecycle_status) values
 ('aa520000-0000-4000-8000-000000000031','aa520000-0000-4000-8000-000000000021','QA · 동네 산책 지도','PRIVATE_ORIGINAL_DESCRIPTION_MARKER','public','qa-thread-walk-map','testing'),
 ('aa520000-0000-4000-8000-000000000032','aa520000-0000-4000-8000-000000000024','QA · 관찰자 개인','PRIVATE_OUTSIDER_MARKER','private',null,'idea');
insert into public.rough_notes(id,project_id,author_builder_profile_id,body)values('aa520000-0000-4000-8000-000000000041','aa520000-0000-4000-8000-000000000031','aa520000-0000-4000-8000-000000000021','PRIVATE_ORIGINAL_NOTE_MARKER: 내부 지도 구현 노트');
set local role authenticated;
select set_config('request.jwt.claim.sub','aa520000-0000-4000-8000-000000000001',true);
do $$declare d uuid;begin
 perform public.community_set_profile(true,'QA 산책지도 개발자','합성 논의 검수');
 perform public.community_set_project('aa520000-0000-4000-8000-000000000031',true,'QA 산책 지도','공개용 소개만 공유');
 d:=public.create_manual_change_card('aa520000-0000-4000-8000-000000000031','aa520000-0000-4000-8000-000000000041','decision_changed','지도 버튼 위치','PRIVATE_ORIGINAL_DECISION_MARKER','근거','판단','변경','다음 확인',null,null,'normal');
 update public.change_cards set work_status='approved',approved_by_builder_profile_id='aa520000-0000-4000-8000-000000000021',approved_at=now() where id=d;
end$$;
select set_config('request.jwt.claim.sub','aa520000-0000-4000-8000-000000000002',true);
do $$begin perform public.community_set_profile(true,'QA 접근성 디자이너','합성');perform public.community_collaborate('aa520000-0000-4000-8000-000000000031','지도 조작과 색 대비 개선에 참여하고 싶습니다.',gen_random_uuid());end$$;
select set_config('request.jwt.claim.sub','aa520000-0000-4000-8000-000000000003',true);
do $$begin perform public.community_set_profile(true,'QA 모바일 테스터','합성');perform public.community_collaborate('aa520000-0000-4000-8000-000000000031','모바일 검수 내용을 읽고 의견을 제공하고 싶습니다.',gen_random_uuid());end$$;
select set_config('request.jwt.claim.sub','aa520000-0000-4000-8000-000000000001',true);
do $$declare c jsonb;begin for c in select * from jsonb_array_elements(public.community_collaborations(20,null,null)) loop perform public.community_respond_collaboration((c->>'id')::uuid,true);end loop;end$$;
reset role;
commit;
