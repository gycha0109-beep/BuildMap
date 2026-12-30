begin;
insert into auth.users(id,email) values('11110000-0000-4000-8000-000000000011','owner-write@fixture.invalid'),('11110000-0000-4000-8000-000000000012','other-write@fixture.invalid');
insert into public.user_profiles(id,auth_user_id,display_name,account_status) values('11110000-0000-4000-8000-000000000021','11110000-0000-4000-8000-000000000011','Fixture owner','active'),('11110000-0000-4000-8000-000000000022','11110000-0000-4000-8000-000000000012','Fixture other','active');
insert into public.builder_profiles(id,user_profile_id,public_display_name)values('11110000-0000-4000-8000-000000000031','11110000-0000-4000-8000-000000000021','Owner'),('11110000-0000-4000-8000-000000000032','11110000-0000-4000-8000-000000000022','Other');
insert into public.projects(id,owner_builder_profile_id,title,visibility_status,public_slug)values('11110000-0000-4000-8000-000000000041','11110000-0000-4000-8000-000000000031','Feedback fixture','public','feedback-idempotency-fixture');
insert into public.feedback_requests(id,project_id,created_by_builder_profile_id,title,question,visibility_status,status)values('11110000-0000-4000-8000-000000000051','11110000-0000-4000-8000-000000000041','11110000-0000-4000-8000-000000000031','Fixture question','Feedback?','public','open');
set local role anon;
do $$begin
 begin perform public.create_project_once(gen_random_uuid(),'No','');raise exception 'anon insert allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','11110000-0000-4000-8000-000000000011',true);
do $$declare k uuid:='11110000-0000-4000-8000-000000000061';k2 uuid:='11110000-0000-4000-8000-000000000062';p uuid:='11110000-0000-4000-8000-000000000041';a jsonb;b jsonb;
begin
 a:=public.create_project_once(k,'Retry project','Description');b:=public.create_project_once(k,'Retry project','Description');
 assert a->>'id'=b->>'id' and b->>'replayed'='true','project retry created duplicate';
 assert (select count(*) from public.projects where title='Retry project' and owner_builder_profile_id='11110000-0000-4000-8000-000000000031')=1,'project persisted twice';
 begin perform public.create_project_once(k,'Changed','Description');raise exception 'changed request allowed';exception when invalid_parameter_value then null;end;
 -- A new submission key is intentional and may contain the same text.
 perform public.create_project_once(gen_random_uuid(),'Retry project','Description');
 assert (select count(*) from public.projects where title='Retry project' and owner_builder_profile_id='11110000-0000-4000-8000-000000000031')=2,'distinct submission not accepted';
 a:=public.create_rough_note_once(k2,p,'Original');b:=public.create_rough_note_once(k2,p,'Original');
 assert a->>'id'=b->>'id' and b->>'replayed'='true','note retry created duplicate';
 assert (select count(*) from public.rough_notes where project_id=p and body='Original')=1,'note persisted twice';
 begin perform public.create_rough_note_once(k2,p,'Changed');raise exception 'changed note request allowed';exception when invalid_parameter_value then null;end;
end$$;
select set_config('request.jwt.claim.sub','11110000-0000-4000-8000-000000000012',true);
do $$declare k uuid:='11110000-0000-4000-8000-000000000063';fr uuid:='11110000-0000-4000-8000-000000000051';a jsonb;b jsonb;maker uuid:='11110000-0000-4000-8000-000000000022';i integer;
begin
 begin perform public.create_rough_note_once(gen_random_uuid(),'11110000-0000-4000-8000-000000000041','Bad');raise exception 'cross owner note allowed';exception when insufficient_privilege then null;end;
 begin perform public.submit_public_feedback_once(k,'wrong-slug',fr,'Feedback',false);raise exception 'wrong slug allowed';exception when insufficient_privilege then null;end;
 begin insert into public.feedbacks(feedback_request_id,author_user_profile_id,body,review_status,visibility_status)values(fr,maker,'Caller cannot publish own feedback','reflected','public_selected');raise exception 'self-publication allowed';exception when insufficient_privilege then null;end;
 a:=public.submit_public_feedback_once(k,'feedback-idempotency-fixture',fr,'Feedback',false);
 b:=public.submit_public_feedback_once(k,'feedback-idempotency-fixture',fr,'Feedback',false);
 assert a->>'id'=b->>'id' and b->>'replayed'='true','feedback retry duplicated';
 b:=public.submit_public_feedback_once(gen_random_uuid(),'feedback-idempotency-fixture',fr,'Feedback',false);
 assert a->>'id'=b->>'id' and b->>'replayed'='true','fresh-key identical feedback duplicated';
 assert (select count(*) from public.feedbacks where feedback_request_id=fr and body='Feedback')=1,'feedback persisted twice';
 assert (select visibility_status='internal_review' and review_status='new' from public.feedbacks where id=(a->>'id')::uuid),'feedback review default changed';
 begin insert into public.feedbacks(feedback_request_id,author_user_profile_id,body)values(fr,maker,'Feedback');raise exception 'direct duplicate accepted';exception when unique_violation then null;end;
 for i in 1..5 loop perform public.submit_public_feedback_once(gen_random_uuid(),'feedback-idempotency-fixture',fr,'Feedback '||i,false);end loop;
 begin perform public.submit_public_feedback_once(gen_random_uuid(),'feedback-idempotency-fixture',fr,'Excess feedback',false);raise exception 'rate limit failed';exception when raise_exception then if sqlerrm<>'feedback_rate_limited' then raise;end if;end;
 begin insert into public.feedbacks(feedback_request_id,author_user_profile_id,body,created_at)values(fr,maker,'Direct excess',now()-interval '1 year');raise exception 'direct quota bypass';exception when raise_exception then if sqlerrm<>'feedback_rate_limited' then raise;end if;end;
end$$;
select set_config('request.jwt.claim.sub','11110000-0000-4000-8000-000000000011',true);
do $$declare fr uuid:='11110000-0000-4000-8000-000000000051';begin
 -- Another user has a separate allowance and may use the same request UUID.
 perform public.submit_public_feedback_once('11110000-0000-4000-8000-000000000063','feedback-idempotency-fixture',fr,'Owner independent',false);
 update public.feedbacks set visibility_status='public_selected' where feedback_request_id=fr and body='Feedback';
 assert (select count(*) from public.public_feedbacks where feedback_request_id=fr and body='Feedback')=1,'owner publication blocked';
end$$;
reset role;
-- Simulate historical admission times without flooding the service.
update private.buildmap_feedback_admissions set admitted_at=now()-interval '11 minutes' where actor_user_profile_id='11110000-0000-4000-8000-000000000022';
insert into private.buildmap_feedback_admissions(feedback_id,actor_user_profile_id,payload_hash,admitted_at)
select gen_random_uuid(),'11110000-0000-4000-8000-000000000022',encode(sha256(convert_to('synthetic daily '||g::text,'UTF8')),'hex'),now()-interval '2 hours' from generate_series(1,34) g;
set local role authenticated;
select set_config('request.jwt.claim.sub','11110000-0000-4000-8000-000000000012',true);
do $$begin
 begin perform public.submit_public_feedback_once(gen_random_uuid(),'feedback-idempotency-fixture','11110000-0000-4000-8000-000000000051','Daily excess',false);raise exception 'daily quota failed';exception when raise_exception then if sqlerrm<>'feedback_rate_limited' then raise;end if;end;
end$$;
reset role;
update public.user_profiles set account_status='disabled' where id='11110000-0000-4000-8000-000000000022';
set local role authenticated;
do $$begin
 begin perform public.create_project_once(gen_random_uuid(),'Disabled account','');raise exception 'disabled actor accepted';exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$begin
 assert not has_table_privilege('authenticated','private.buildmap_write_receipts','SELECT'),'receipt exposure';
 assert not has_table_privilege('authenticated','private.buildmap_feedback_admissions','SELECT'),'admission exposure';
end$$;
rollback;
