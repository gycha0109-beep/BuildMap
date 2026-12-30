-- Disposable database only. All inserts and assertions roll back.
begin;
create temp table em_test_ids(k text primary key,v uuid not null);
grant select,insert,update on em_test_ids to authenticated;
insert into em_test_ids values('p1',(select p.id from public.projects p join public.builder_profiles b on b.id=p.owner_builder_profile_id join public.user_profiles u on u.id=b.user_profile_id where u.auth_user_id='11111111-1111-4111-8111-111111111111' and p.archived_at is null limit 1)),('p2',(select p.id from public.projects p join public.builder_profiles b on b.id=p.owner_builder_profile_id join public.user_profiles u on u.id=b.user_profile_id where u.auth_user_id='22222222-2222-4222-8222-222222222222' and p.archived_at is null limit 1));
create temp table em_core_snapshot as select (select md5(coalesce(string_agg(to_jsonb(x)::text,'' order by id),'')) from public.change_cards x) as decision_hash,(select md5(coalesce(string_agg(to_jsonb(x)::text,'' order by id),'')) from public.projects x) as project_hash;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
insert into em_test_ids values('r1',public.em_approve_roadmap((select v from em_test_ids where k='p1'),'Roadmap 1','[{"title":"Manual","weight":1,"criteria":[{"title":"User confirmation","required":true,"source":"manual"},{"title":"Optional","required":false,"source":"manual"}]},{"title":"CI","weight":3,"criteria":[{"title":"Independent CI","required":true,"source":"github"}]}]'));
insert into em_test_ids select 'manual',id from public.em_criteria where revision_id=(select v from em_test_ids where k='r1') and title='User confirmation';
insert into em_test_ids select 'github',id from public.em_criteria where revision_id=(select v from em_test_ids where k='r1') and title='Independent CI';
do $$begin
 assert (select percent=0 and unknown_count=2 from public.em_progress where revision_id=(select v from em_test_ids where k='r1'));
 begin perform public.em_record_manual_evidence((select v from em_test_ids where k='github'),'PASS','false CI'); raise exception 'CI spoof succeeded'; exception when insufficient_privilege then null; end;
 begin insert into public.em_evidence(criterion_id,revision_id,project_id,source,outcome,reason,recorded_by) values((select v from em_test_ids where k='github'),(select v from em_test_ids where k='r1'),(select v from em_test_ids where k='p1'),'manual','PASS','spoof',auth.uid()); raise exception 'direct evidence succeeded'; exception when insufficient_privilege then null; end;
 begin perform public.em_approve_roadmap((select v from em_test_ids where k='p2'),'other','[]'); raise exception 'foreign approval succeeded'; exception when insufficient_privilege then null; end;
end$$;
insert into em_test_ids values('e1',public.em_record_manual_evidence((select v from em_test_ids where k='manual'),'FAIL','Owner reports failure'));
insert into em_test_ids values('ack',public.em_acknowledge_finding((select v from em_test_ids where k='manual'),(select v from em_test_ids where k='e1')));
do $$begin
 assert public.em_acknowledge_finding((select v from em_test_ids where k='manual'),(select v from em_test_ids where k='e1'))=(select v from em_test_ids where k='ack');
 assert (select state='FAIL' and acknowledged_at is not null from public.em_review_inbox where criterion_id=(select v from em_test_ids where k='manual'));
 assert (select percent=0 and unknown_count=1 from public.em_progress where revision_id=(select v from em_test_ids where k='r1'));
end$$;
insert into em_test_ids values('e2',public.em_record_manual_evidence((select v from em_test_ids where k='manual'),'PASS','Owner explicitly confirms completion'));
do $$begin
 assert (select percent=25 and unknown_count=1 and passed_count=1 from public.em_progress where revision_id=(select v from em_test_ids where k='r1'));
 assert (select count(*)=2 from public.em_evidence where criterion_id=(select v from em_test_ids where k='manual'));
 begin perform public.em_acknowledge_finding((select v from em_test_ids where k='manual'),(select v from em_test_ids where k='e1')); raise exception 'stale receipt succeeded'; exception when raise_exception then if sqlerrm<>'finding changed' then raise; end if; end;
end$$;
insert into em_test_ids values('r2',public.em_approve_roadmap((select v from em_test_ids where k='p1'),'Roadmap 2','[{"title":"New scope","weight":1,"criteria":[{"title":"Another task","required":true,"source":"manual"}]}]'));
do $$begin
 assert (select percent=25 and revision_no+1=(select revision_no from public.em_progress where revision_id=(select v from em_test_ids where k='r2')) from public.em_progress where revision_id=(select v from em_test_ids where k='r1'));
 assert (select unknown_count=1 and percent=0 from public.em_progress where revision_id=(select v from em_test_ids where k='r2'));
 begin perform public.em_record_manual_evidence((select v from em_test_ids where k='manual'),'FAIL','history mutation'); raise exception 'history write succeeded'; exception when raise_exception then if sqlerrm<>'historical revision immutable' then raise; end if; end;
 begin update public.em_roadmap_revisions set title='changed' where id=(select v from em_test_ids where k='r1'); raise exception 'direct edit succeeded'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$begin
 assert not exists(select 1 from public.em_progress where project_id=(select v from em_test_ids where k='p1'));
 assert not exists(select 1 from public.em_review_inbox where project_id=(select v from em_test_ids where k='p1'));
 begin perform public.em_acknowledge_finding((select v from em_test_ids where k='github'),null); raise exception 'foreign ack succeeded'; exception when insufficient_privilege then null; end;
 begin perform public.em_record_manual_evidence((select v from em_test_ids where k='manual'),'PASS','foreign'); raise exception 'foreign evidence succeeded'; exception when insufficient_privilege then null; end;
end$$;
reset role;
do $$begin
 assert (select decision_hash from em_core_snapshot)=(select md5(coalesce(string_agg(to_jsonb(x)::text,'' order by id),'')) from public.change_cards x);
 assert (select project_hash from em_core_snapshot)=(select md5(coalesce(string_agg(to_jsonb(x)::text,'' order by id),'')) from public.projects x);
end$$;
set local role anon;
do $$begin
 begin perform count(*) from public.em_progress; raise exception 'anonymous read succeeded'; exception when insufficient_privilege then null; end;
end$$;
reset role;
rollback;
select 'EXECUTION_MAP_DB_TESTS_PASS' as result;
