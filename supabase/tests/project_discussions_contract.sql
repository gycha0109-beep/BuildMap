-- Isolated synthetic PostgreSQL regression only. All rows are rolled back.
\set ON_ERROR_STOP on
begin;
do $$begin assert current_database() like 'buildmap%' and inet_server_addr()='127.0.0.1'::inet,'isolated localhost fixture required';end$$;
insert into auth.users(id,email) values
 ('aa400000-0000-4000-8000-000000000001','discussion-owner@fixture.invalid'),
 ('aa400000-0000-4000-8000-000000000002','discussion-contributor@fixture.invalid'),
 ('aa400000-0000-4000-8000-000000000003','discussion-reader@fixture.invalid'),
 ('aa400000-0000-4000-8000-000000000004','discussion-outsider@fixture.invalid');
insert into public.user_profiles(id,auth_user_id,display_name,account_status) values
 ('aa400000-0000-4000-8000-000000000011','aa400000-0000-4000-8000-000000000001','PRIVATE OWNER NAME','active'),
 ('aa400000-0000-4000-8000-000000000012','aa400000-0000-4000-8000-000000000002','PRIVATE CONTRIBUTOR NAME','active'),
 ('aa400000-0000-4000-8000-000000000013','aa400000-0000-4000-8000-000000000003','PRIVATE READER NAME','active'),
 ('aa400000-0000-4000-8000-000000000014','aa400000-0000-4000-8000-000000000004','PRIVATE OUTSIDER NAME','active');
insert into public.builder_profiles(id,user_profile_id,public_display_name,is_public) values
 ('aa400000-0000-4000-8000-000000000021','aa400000-0000-4000-8000-000000000011','Core owner',false),
 ('aa400000-0000-4000-8000-000000000022','aa400000-0000-4000-8000-000000000012','Core contributor',false),
 ('aa400000-0000-4000-8000-000000000023','aa400000-0000-4000-8000-000000000013','Core reader',false),
 ('aa400000-0000-4000-8000-000000000024','aa400000-0000-4000-8000-000000000014','Core outsider',false);
insert into public.projects(id,owner_builder_profile_id,title,one_line_description,visibility_status,public_slug) values
 ('aa400000-0000-4000-8000-000000000031','aa400000-0000-4000-8000-000000000021','PRIVATE CORE TITLE','PRIVATE CORE DESCRIPTION','public','fixture-discussions'),
 ('aa400000-0000-4000-8000-000000000032','aa400000-0000-4000-8000-000000000021','Other private project','OTHER PROJECT SECRET','private',null);
insert into public.rough_notes(id,project_id,author_builder_profile_id,body) values
 ('aa400000-0000-4000-8000-000000000041','aa400000-0000-4000-8000-000000000031','aa400000-0000-4000-8000-000000000021','PRIVATE SOURCE NOTE'),
 ('aa400000-0000-4000-8000-000000000042','aa400000-0000-4000-8000-000000000032','aa400000-0000-4000-8000-000000000021','OTHER PRIVATE NOTE');
insert into public.change_cards(id,project_id,author_builder_profile_id,card_type,title,structured_summary) values
 ('aa400000-0000-4000-8000-000000000051','aa400000-0000-4000-8000-000000000031','aa400000-0000-4000-8000-000000000021','decision_changed','PRIVATE DECISION TITLE','PRIVATE DECISION BODY');
set local role anon;
do $$begin
 begin perform public.project_discussion_list();raise exception 'anonymous list allowed';exception when insufficient_privilege then null;end;
 begin perform public.project_discussion_read('aa400000-0000-4000-8000-000000000031');raise exception 'anonymous read allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;set local role authenticated;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';k uuid:=gen_random_uuid();t uuid;r jsonb;
begin
 begin perform 1 from private.project_discussion_threads;raise exception 'private table directly readable';exception when insufficient_privilege then null;end;
 perform public.community_set_profile(true,'QA Owner','Synthetic');
 perform public.community_set_project(p,true,'Safe shared project title','Safe description');
 t:=(public.project_discussion_create(p,'Fixture task','Explicitly shared discussion body','task',null,'aa400000-0000-4000-8000-000000000051','aa400000-0000-4000-8000-000000000041',k)->>'id')::uuid;
 assert (public.project_discussion_create(p,'Fixture task','Explicitly shared discussion body','task',null,'aa400000-0000-4000-8000-000000000051','aa400000-0000-4000-8000-000000000041',k)->>'id')::uuid=t,'retry duplicate';
 perform set_config('discussion_fixture.thread',t::text,true);
 r:=public.project_discussion_read(p);
 assert r->'discussion'->>'role'='owner';
 assert jsonb_array_length(r->'discussion'->'threads')=1;
 assert position('PRIVATE SOURCE NOTE' in r::text)>0,'owner reference missing';
 begin perform public.project_discussion_create(p,'bad','bad','question',null,null,'aa400000-0000-4000-8000-000000000042',gen_random_uuid());raise exception 'cross-project reference accepted';exception when insufficient_privilege then null;end;
 begin perform public.project_discussion_invite(p,'aa400000-0000-4000-8000-000000000024','contributor');raise exception 'outsider invited without accepted collaboration';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000002',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';cid uuid;
begin
 perform public.community_set_profile(true,'QA Contributor','Synthetic');
 cid:=(public.community_collaborate(p,'Can contribute',gen_random_uuid())->>'id')::uuid;
 perform set_config('discussion_fixture.contributor_collab',cid::text,true);
 begin perform public.project_discussion_read(p);raise exception 'community proposal grants private discussion';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000003',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';cid uuid;
begin
 perform public.community_set_profile(true,'QA Reader','Synthetic');
 cid:=(public.community_collaborate(p,'Can read',gen_random_uuid())->>'id')::uuid;
 perform set_config('discussion_fixture.reader_collab',cid::text,true);
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';r jsonb;
begin
 perform public.community_respond_collaboration(current_setting('discussion_fixture.contributor_collab')::uuid,true);
 perform public.community_respond_collaboration(current_setting('discussion_fixture.reader_collab')::uuid,true);
 r:=public.project_discussion_read(p);
 assert jsonb_array_length(r->'discussion'->'inviteCandidates')=2;
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000002',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';
begin
 assert public.project_discussion_list()='[]'::jsonb,'accepted collaboration became discussion member without invite';
 begin perform public.project_discussion_read(p);raise exception 'accepted collaboration became private discussion member';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';
begin
 perform public.project_discussion_invite(p,'aa400000-0000-4000-8000-000000000022','contributor');
 perform public.project_discussion_invite(p,'aa400000-0000-4000-8000-000000000023','reader');
 begin perform public.project_discussion_invite(p,'aa400000-0000-4000-8000-000000000022','reader');raise exception 'pending consent changed';exception when unique_violation then null;end;
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000002',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';r jsonb;t uuid:=current_setting('discussion_fixture.thread')::uuid;
begin
 r:=public.project_discussion_read(p);
 assert r->'discussion'->>'role'='pending' and r->'discussion'->'invitation'->>'role'='contributor';
 assert r->'project'->>'title'='Safe shared project title';
 assert r->'discussion'->'threads'='[]'::jsonb and r->'discussion'->'members'='[]'::jsonb;
 assert position('PRIVATE ' in r::text)=0,'private metadata leaked in pending invitation';
 assert public.project_discussion_list()->0->>'role'='pending';
 begin perform public.project_discussion_comment(p,t,'pending not writable',null,gen_random_uuid());raise exception 'pending write accepted';exception when insufficient_privilege then null;end;
 assert public.project_discussion_respond(p,true)->>'status'='active';
 assert public.project_discussion_list()->0->>'role'='contributor';
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000003',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';r jsonb;
begin
 assert public.project_discussion_respond(p,true)->>'status'='active';
 r:=public.project_discussion_read(p);
 assert r->'discussion'->>'role'='reader' and r->'discussion'->>'canWrite'='false';
 assert jsonb_array_length(r->'discussion'->'threads')=1;
 begin perform public.project_discussion_create(p,'Reader attempt','No','task',null,null,null,gen_random_uuid());raise exception 'reader write accepted';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000002',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';r jsonb;t uuid:=current_setting('discussion_fixture.thread')::uuid;cid uuid;t2 uuid;k uuid:=gen_random_uuid();
begin
 r:=public.project_discussion_read(p);
 assert r->'discussion'->>'role'='contributor' and r->'discussion'->>'canWrite'='true';
 assert position('PRIVATE ' in r::text)=0 and position('aa400000-0000-4000-8000-000000000041' in r::text)=0 and position('aa400000-0000-4000-8000-000000000051' in r::text)=0,'owner private source data or IDs leaked';
 assert r->'discussion'->'references'->'notes'='[]'::jsonb;
 assert (select count(*) from public.rough_notes where project_id=p)=0,'discussion member gained RLS note access';
 assert (select count(*) from public.change_cards where project_id=p)=0,'discussion member gained RLS decision access';
 begin perform public.create_rough_note_once(gen_random_uuid(),p,'attempt');raise exception 'member created private note';exception when insufficient_privilege then null;end;
 cid:=(public.project_discussion_comment(p,t,'Contributor comment',null,k)->>'id')::uuid;
 assert (public.project_discussion_comment(p,t,'Contributor comment',null,k)->>'id')::uuid=cid;
 perform public.project_discussion_comment(p,t,'Reply to comment',cid,gen_random_uuid());
 t2:=(public.project_discussion_create(p,'Contributor question','A question','question','aa400000-0000-4000-8000-000000000022',null,null,gen_random_uuid())->>'id')::uuid;
 perform set_config('discussion_fixture.thread2',t2::text,true);
 begin perform public.project_discussion_comment(p,t2,'Cross-thread reply',cid,gen_random_uuid());raise exception 'cross-thread reply accepted';exception when insufficient_privilege then null;end;
 begin perform public.project_discussion_create(p,'Bad reference','No','feedback',null,null,'aa400000-0000-4000-8000-000000000041',gen_random_uuid());raise exception 'member reference accepted';exception when insufficient_privilege then null;end;
 begin perform public.project_discussion_status(p,t,'resolved',null);raise exception 'unassigned non-author resolved owner thread';exception when insufficient_privilege then null;end;
 begin perform public.project_discussion_status(p,t2,'open','aa400000-0000-4000-8000-000000000023');raise exception 'member reassigned another user';exception when insufficient_privilege then null;end;
 assert public.project_discussion_status(p,t2,'resolved','aa400000-0000-4000-8000-000000000022')->>'status'='resolved';
 begin perform public.project_discussion_comment(p,t2,'Closed write',null,gen_random_uuid());raise exception 'resolved thread writable';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000004',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';t uuid:=current_setting('discussion_fixture.thread')::uuid;
begin
 assert public.project_discussion_list()='[]'::jsonb;
 begin perform public.project_discussion_read(p);raise exception 'outsider read allowed';exception when insufficient_privilege then null;end;
 begin perform public.project_discussion_comment(p,t,'outsider',null,gen_random_uuid());raise exception 'outsider write allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';t uuid:=current_setting('discussion_fixture.thread')::uuid;r jsonb;
begin
 assert public.project_discussion_status(p,t,'open','aa400000-0000-4000-8000-000000000022')->>'status'='open';
 r:=public.project_discussion_read(p);
 assert jsonb_array_length(r->'discussion'->'threads')=2;
 assert jsonb_array_length((select a->'comments' from jsonb_array_elements(r->'discussion'->'threads') a where a->>'id'=t::text))=2;
end$$;
-- Core/public visibility can change without exposing core data or losing existing consent/history.
reset role;
update public.projects set visibility_status='private',public_slug=null,title='NEW PRIVATE CORE TITLE' where id='aa400000-0000-4000-8000-000000000031';
set local role authenticated;select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000002',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';t uuid:=current_setting('discussion_fixture.thread')::uuid;r jsonb;
begin
 assert public.community_project(p) is null,'core privacy changed';
 r:=public.project_discussion_read(p);
 assert r->'project'->>'title'='Safe shared project title' and position('PRIVATE CORE' in r::text)=0;
 assert public.project_discussion_status(p,t,'resolved','aa400000-0000-4000-8000-000000000022')->>'status'='resolved';
end$$;
reset role;
update public.projects set archived_at=now() where id='aa400000-0000-4000-8000-000000000031';
set local role authenticated;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000002',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';r jsonb;
begin
 r:=public.project_discussion_read(p);
 assert r->'discussion'->>'archived'='true' and r->'discussion'->>'canWrite'='false' and jsonb_array_length(r->'discussion'->'threads')=2;
 begin perform public.project_discussion_create(p,'Archive write','No','task',null,null,null,gen_random_uuid());raise exception 'archive write allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';
begin
 assert public.project_discussion_revoke(p,'aa400000-0000-4000-8000-000000000022')->>'status'='revoked';
 assert jsonb_array_length(public.project_discussion_read(p)->'discussion'->'threads')=2,'revocation deleted thread history';
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000002',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';
begin
 assert public.project_discussion_list()='[]'::jsonb;
 begin perform public.project_discussion_read(p);raise exception 'revoked member sees history';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000003',true);
do $$declare p uuid:='aa400000-0000-4000-8000-000000000031';
begin
 assert public.project_discussion_read(p)->'discussion'->>'role'='reader';
 begin perform public.project_discussion_revoke(p,'aa400000-0000-4000-8000-000000000021');raise exception 'reader revoked another person';exception when insufficient_privilege then null;end;
 assert public.project_discussion_revoke(p,'aa400000-0000-4000-8000-000000000023')->>'status'='revoked';
 assert public.project_discussion_list()='[]'::jsonb,'self-withdrawn member remains listed';
 begin perform public.project_discussion_read(p);raise exception 'self-withdrawn member sees history';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','aa400000-0000-4000-8000-000000000001',true);
do $$begin assert jsonb_array_length(public.project_discussion_read('aa400000-0000-4000-8000-000000000031')->'discussion'->'threads')=2,'self-withdrawal deleted history';end$$;
reset role;
rollback;
\echo PROJECT_DISCUSSIONS_CONTRACT_COMPLETE
