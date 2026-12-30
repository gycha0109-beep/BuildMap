-- Synthetic localhost regression, transaction rollback; never execute against production.
begin;
insert into auth.users(id,email)values('aa380000-0000-4000-8000-000000000001','notification-owner@fixture.invalid'),('aa380000-0000-4000-8000-000000000002','notification-peer@fixture.invalid'),('aa380000-0000-4000-8000-000000000003','notification-other@fixture.invalid');
insert into public.user_profiles(id,auth_user_id,display_name,account_status)values('aa380000-0000-4000-8000-000000000011','aa380000-0000-4000-8000-000000000001','Owner private','active'),('aa380000-0000-4000-8000-000000000012','aa380000-0000-4000-8000-000000000002','Peer private','active'),('aa380000-0000-4000-8000-000000000013','aa380000-0000-4000-8000-000000000003','Other private','active');
insert into public.builder_profiles(id,user_profile_id,public_display_name,is_public)values('aa380000-0000-4000-8000-000000000021','aa380000-0000-4000-8000-000000000011','Owner',false),('aa380000-0000-4000-8000-000000000022','aa380000-0000-4000-8000-000000000012','Peer',false),('aa380000-0000-4000-8000-000000000023','aa380000-0000-4000-8000-000000000013','Other',false);
insert into public.projects(id,owner_builder_profile_id,title,one_line_description,visibility_status,public_slug)values('aa380000-0000-4000-8000-000000000031','aa380000-0000-4000-8000-000000000021','Fixture owner core','PRIVATE CORE SECRET','public','fixture-notification-owner'),('aa380000-0000-4000-8000-000000000032','aa380000-0000-4000-8000-000000000021','Fixture private','PRIVATE SECRET','private',null);
set local role anon;
do $$begin
 begin perform public.community_notifications();raise exception 'guest inbox allowed';exception when insufficient_privilege then null;end;
 begin perform public.community_mark_notifications();raise exception 'guest mark allowed';exception when insufficient_privilege then null;end;
 begin perform public.community_reply_comment(gen_random_uuid(),'reply',gen_random_uuid());raise exception 'guest reply allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;set local role authenticated;
select set_config('request.jwt.claim.sub','aa380000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='aa380000-0000-4000-8000-000000000031';u uuid;begin
 perform public.community_set_profile(true,'Owner public','Synthetic');perform public.community_set_project(p,true,'Pilot public','Synthetic');
 u:=(public.community_write_update(p,null,'progress','building','Synthetic project update',now(),gen_random_uuid())->>'id')::uuid;
 perform set_config('fixture.update_id',u::text,true);
 assert public.community_notifications()->>'unread_count'='0';
end$$;
select set_config('request.jwt.claim.sub','aa380000-0000-4000-8000-000000000002',true);
do $$declare p uuid:='aa380000-0000-4000-8000-000000000031';u uuid:=current_setting('fixture.update_id')::uuid;c uuid;co uuid;k uuid:=gen_random_uuid();begin
 perform public.community_set_profile(true,'Peer public','Synthetic');
 perform public.community_like(u,true);perform public.community_like(u,true);perform public.community_like(u,false);perform public.community_like(u,true);
 c:=(public.community_write_comment(p,u,null,'Peer comment',k)->>'id')::uuid;
 assert (public.community_write_comment(p,u,null,'Peer comment',k)->>'id')::uuid=c;
 co:=(public.community_collaborate(p,'My private request body',gen_random_uuid())->>'id')::uuid;
 perform set_config('fixture.comment_id',c::text,true);perform set_config('fixture.collaboration_id',co::text,true);
 assert public.community_notifications()->>'unread_count'='0';
end$$;
select set_config('request.jwt.claim.sub','aa380000-0000-4000-8000-000000000001',true);
do $$declare r jsonb;n uuid;begin
 r:=public.community_notifications();assert r->>'unread_count'='3' and jsonb_array_length(r->'items')=3,'like toggle / retry dedup';
 assert not (r::text like '%My private request body%' or r::text like '%PRIVATE CORE SECRET%'),'private payload exposed';
 n:=(select (x->>'id')::uuid from jsonb_array_elements(r->'items') x where x->>'kind'='like');
 perform set_config('fixture.like_notification_id',n::text,true);
 assert public.community_mark_notifications(n)->>'marked'='1';assert public.community_mark_notifications(n)->>'marked'='0';
 assert public.community_notifications()->>'unread_count'='2';
 assert jsonb_array_length(public.community_notifications(1,(r->'items'->0->>'created_at')::timestamptz,(r->'items'->0->>'id')::uuid)->'items')=1;
 assert public.community_respond_collaboration(current_setting('fixture.collaboration_id')::uuid,true)->>'status'='accepted';
 assert public.community_respond_collaboration(current_setting('fixture.collaboration_id')::uuid,true)->>'replayed'='true';
end$$;
select set_config('request.jwt.claim.sub','aa380000-0000-4000-8000-000000000003',true);
do $$declare c uuid:=current_setting('fixture.comment_id')::uuid;r uuid;k uuid:=gen_random_uuid();begin
 perform public.community_set_profile(true,'Other public','Synthetic');
 assert jsonb_array_length(public.community_notifications()->'items')=0;
 assert public.community_mark_notifications(current_setting('fixture.like_notification_id')::uuid)->>'marked'='0';
 r:=(public.community_reply_comment(c,'Actual reply',k)->>'id')::uuid;
 assert (public.community_reply_comment(c,'Actual reply',k)->>'id')::uuid=r;
 begin perform public.community_reply_comment(r,'Nested reply',gen_random_uuid());raise exception 'nested reply accepted';exception when insufficient_privilege then null;end;
 assert jsonb_array_length(public.community_notifications()->'items')=0;
 perform set_config('fixture.reply_id',r::text,true);
end$$;
select set_config('request.jwt.claim.sub','aa380000-0000-4000-8000-000000000002',true);
do $$declare r jsonb;u uuid:=current_setting('fixture.update_id')::uuid;begin
 r:=public.community_notifications();
 assert r->>'unread_count'='2','reply and accepted';
 assert exists(select 1 from jsonb_array_elements(r->'items') x where x->>'kind'='reply' and x->>'parent_comment_id'=current_setting('fixture.comment_id'));
 assert exists(select 1 from jsonb_array_elements(r->'items') x where x->>'kind'='collaboration_accepted');
 assert exists(select 1 from jsonb_array_elements(public.community_comments('aa380000-0000-4000-8000-000000000031',u)) x where x->>'id'=current_setting('fixture.reply_id') and x->>'parent_comment_id'=current_setting('fixture.comment_id'));
 perform public.community_like(u,false);
end$$;
select set_config('request.jwt.claim.sub','aa380000-0000-4000-8000-000000000001',true);
do $$declare r jsonb;begin
 r:=public.community_notifications();assert jsonb_array_length(r->'items')=3,'unlike hidden';
 assert public.community_mark_notifications()->>'marked'='3';
 assert public.community_notifications()->>'unread_count'='0';
 perform public.community_moderate_comment(current_setting('fixture.comment_id')::uuid,true);
end$$;
select set_config('request.jwt.claim.sub','aa380000-0000-4000-8000-000000000002',true);
do $$begin assert jsonb_array_length(public.community_notifications()->'items')=1,'hidden parent leaves reply notification visible';end$$;
select set_config('request.jwt.claim.sub','aa380000-0000-4000-8000-000000000001',true);
do $$begin
 perform public.community_moderate_comment(current_setting('fixture.comment_id')::uuid,false);
 perform public.community_block('aa380000-0000-4000-8000-000000000022',true);
 assert jsonb_array_length(public.community_notifications()->'items')=0,'block should hide peer notifications and replies to blocked parent';
 perform public.community_block('aa380000-0000-4000-8000-000000000022',false);
end$$;
reset role;
update private.community_notifications set created_at=now()-interval '91 days' where kind='collaboration_accepted' and recipient_id='aa380000-0000-4000-8000-000000000022';
set local role authenticated;select set_config('request.jwt.claim.sub','aa380000-0000-4000-8000-000000000002',true);
do $$begin assert jsonb_array_length(public.community_notifications()->'items')=1,'expired item leaked';end$$;
reset role;
update public.projects set visibility_status='private',public_slug=null where id='aa380000-0000-4000-8000-000000000031';
set local role authenticated;select set_config('request.jwt.claim.sub','aa380000-0000-4000-8000-000000000002',true);
do $$begin assert jsonb_array_length(public.community_notifications()->'items')=0,'private project leaked';assert public.community_mark_notifications()->>'marked'='0';end$$;
reset role;
do $$begin assert not has_table_privilege('authenticated','private.community_notifications','SELECT');assert not has_table_privilege('authenticated','private.community_notifications','INSERT');end$$;
rollback;
