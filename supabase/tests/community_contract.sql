-- Actual local-only three-actor community regression. All changes rollback.
begin;
insert into auth.users(id,email)values
('ab000000-0000-4000-8000-000000000001','community-owner@fixture.invalid'),
('ab000000-0000-4000-8000-000000000002','community-scout@fixture.invalid'),
('ab000000-0000-4000-8000-000000000003','community-other@fixture.invalid');
insert into public.user_profiles(id,auth_user_id,display_name,account_status)values
('ab000000-0000-4000-8000-000000000011','ab000000-0000-4000-8000-000000000001','Private Owner Name','active'),
('ab000000-0000-4000-8000-000000000012','ab000000-0000-4000-8000-000000000002','Private Scout Name','active'),
('ab000000-0000-4000-8000-000000000013','ab000000-0000-4000-8000-000000000003','Private Other Name','active');
insert into public.builder_profiles(id,user_profile_id,public_display_name,is_public)values
('ab000000-0000-4000-8000-000000000021','ab000000-0000-4000-8000-000000000011','Legacy private owner',false),
('ab000000-0000-4000-8000-000000000023','ab000000-0000-4000-8000-000000000013','Legacy private other',false);
insert into public.projects(id,owner_builder_profile_id,title,one_line_description,visibility_status,public_slug)values
('ab000000-0000-4000-8000-000000000031','ab000000-0000-4000-8000-000000000021','Private core title','CORE SECRET','public','community-owner-fixture'),
('ab000000-0000-4000-8000-000000000032','ab000000-0000-4000-8000-000000000021','Private project','PRIVATE SECRET','private',null),
('ab000000-0000-4000-8000-000000000033','ab000000-0000-4000-8000-000000000021','Legacy public only','LEGACY SECRET','public','community-legacy-fixture'),
('ab000000-0000-4000-8000-000000000034','ab000000-0000-4000-8000-000000000023','Other core','OTHER SECRET','public','community-other-fixture');
insert into public.rough_notes(project_id,author_builder_profile_id,body)values('ab000000-0000-4000-8000-000000000031','ab000000-0000-4000-8000-000000000021','RAW CAPTURE SECRET');
set local role anon;
do $$begin
 assert public.community_get_me()->>'authenticated'='false','anon auth state';
 assert public.community_project('ab000000-0000-4000-8000-000000000031') is null,'legacy project auto-published';
 assert public.community_profile('ab000000-0000-4000-8000-000000000021') is null,'legacy profile auto-published';
 begin perform public.community_set_profile(true,'Anon','');raise exception 'anonymous write allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','ab000000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='ab000000-0000-4000-8000-000000000031';k uuid:='ab000000-0000-4000-8000-000000000041';r jsonb;a uuid;b uuid;
begin
 perform public.community_set_profile(true,'Public Owner','Public owner bio');
 assert public.community_get_me()->'profile'->>'display_name'='Public Owner','profile opt-in failed';
 assert jsonb_array_length(public.community_get_me()->'owned_projects')=3,'owner context lost projects';
 begin perform public.community_set_project('ab000000-0000-4000-8000-000000000032',true,'No','');raise exception 'private core published';exception when invalid_parameter_value then null;end;
 perform public.community_set_project(p,true,'Public Project','Public summary');
 assert public.community_project(p)->>'title'='Public Project','public project failed';
 assert public.community_project('ab000000-0000-4000-8000-000000000033') is null,'legacy public opt-in leak';
 r:=public.community_write_update(p,null,'progress','building','First event',now()-interval '2 days',k);a:=(r->>'id')::uuid;
 assert (public.community_write_update(p,null,'progress','building','First event',now()-interval '2 days',k)->>'id')::uuid=a,'update replay duplicate';
 begin perform public.community_write_update(p,null,'decision',null,'Wrong reuse',null,k);raise exception 'edited replay accepted';exception when invalid_parameter_value then null;end;
 r:=public.community_write_update(p,null,'milestone','testing','Second event',now()-interval '1 day',gen_random_uuid());b:=(r->>'id')::uuid;
 assert public.community_project_updates(p,null,null,1)->0->>'id'=b::text,'event timeline sort invalid';
 assert public.community_profile_updates('ab000000-0000-4000-8000-000000000021',null,null,1)->0->>'id'=b::text,'profile timeline sort invalid';
 assert jsonb_array_length(public.community_profile_projects('ab000000-0000-4000-8000-000000000021',null,null,20))=1,'profile project projection invalid';
 assert public.community_project_updates(p,(public.community_project_updates(p,null,null,1)->0->>'event_at')::timestamptz,b,1)->0->>'id'=a::text,'timeline cursor duplicate';
 perform public.community_write_update(p,a,'change','building','First event edited',null,gen_random_uuid());
 assert public.community_project_updates(p,null,null,20)::text not like '%RAW CAPTURE SECRET%','private capture leaked';
 begin perform public.community_follow('person','ab000000-0000-4000-8000-000000000021',true);raise exception 'self follow accepted';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','ab000000-0000-4000-8000-000000000002',true);
do $$declare p uuid:='ab000000-0000-4000-8000-000000000031';u uuid;cid uuid;k uuid:='ab000000-0000-4000-8000-000000000042';r jsonb;
begin
 assert public.community_get_me()->>'authenticated'='true' and public.community_get_me()->>'builder_id' is null,'Scout account unavailable';
 perform public.community_set_profile(true,'Public Scout','Scout opt-in');
 assert public.community_get_me()->'profile'->>'display_name'='Public Scout','Scout opt-in failed';
 perform public.community_follow('person','ab000000-0000-4000-8000-000000000021',true);
 perform public.community_follow('person','ab000000-0000-4000-8000-000000000021',true);
 perform public.community_follow('project',p,true);
 assert jsonb_array_length(public.community_get_me()->'person_follows')=1,'duplicate follow';
 assert jsonb_array_length(public.community_feed('following',null,null,20))=2,'following feed duplicate or missing';
 assert jsonb_array_length(public.community_get_me()->'owned_projects')=0,'other projects leaked';
 u:=(public.community_project_updates(p,null,null,1)->0->>'id')::uuid;
 begin perform public.community_write_update(p,u,'progress',null,'Unauthorized edit',null,gen_random_uuid());raise exception 'cross-owner update allowed';exception when insufficient_privilege then null;end;
 r:=public.community_write_comment(p,u,null,'Scout comment',k);cid:=(r->>'id')::uuid;
 assert (public.community_write_comment(p,u,null,'Scout comment',k)->>'id')::uuid=cid,'comment duplicate';
 assert (public.community_write_comment(p,u,null,'Scout comment',gen_random_uuid())->>'id')::uuid=cid,'recent comment duplicate';
 perform public.community_write_comment(p,u,cid,'Scout comment edited',gen_random_uuid());
 assert jsonb_array_length(public.community_comments(p,u,null,null,20))=1,'edit created comment';
 begin perform public.community_moderate_comment(cid,true);raise exception 'non-owner moderation allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','ab000000-0000-4000-8000-000000000003',true);
do $$declare p uuid:='ab000000-0000-4000-8000-000000000031';u uuid;cid uuid;scout uuid;
begin
 perform public.community_set_profile(true,'Public Other','Other opt-in');
 u:=(public.community_project_updates(p,null,null,1)->0->>'id')::uuid;
 cid:=(public.community_comments(p,u,null,null,1)->0->>'id')::uuid;
 scout:=(public.community_comments(p,u,null,null,1)->0->>'builder_id')::uuid;
 begin perform public.community_write_comment(p,u,cid,'Unauthorized edit',gen_random_uuid());raise exception 'cross-author edit allowed';exception when insufficient_privilege then null;end;
 begin perform public.community_remove('comment',cid);raise exception 'cross-author remove allowed';exception when insufficient_privilege then null;end;
 perform public.community_report('comment',cid,'Synthetic reason');
 perform public.community_report('comment',cid,'Duplicate reason');
 begin perform public.community_project_reports(p,20);raise exception 'cross owner report inbox allowed';exception when insufficient_privilege then null;end;
 perform public.community_follow('person',scout,true);
 perform public.community_block(scout,true);
 assert jsonb_array_length(public.community_get_me()->'person_follows')=0,'block retained follows';
 assert jsonb_array_length(public.community_comments(p,u,null,null,20))=0,'blocked comment visible';
 assert public.community_profile(scout) is null,'blocked profile visible';
 perform public.community_block(scout,false);
 assert jsonb_array_length(public.community_comments(p,u,null,null,20))=1,'unblock did not restore public view';
end$$;
select set_config('request.jwt.claim.sub','ab000000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='ab000000-0000-4000-8000-000000000031';u uuid;cid uuid;report_id uuid;
begin
 u:=(public.community_project_updates(p,null,null,1)->0->>'id')::uuid;
 cid:=(public.community_comments(p,u,null,null,1)->0->>'id')::uuid;
 assert jsonb_array_length(public.community_project_reports(p,20))=1,'duplicate report';
 assert not (public.community_project_reports(p,20)->0 ? 'reporter_id'),'reporter leaked';
 report_id:=(public.community_project_reports(p,20)->0->>'id')::uuid;
 perform public.community_moderate_comment(cid,true);
 assert jsonb_array_length(public.community_comments(p,u,null,null,20))=0,'owner hide failed';
 perform public.community_resolve_report(report_id);
 assert public.community_project_reports(p,20)->0->>'status'='resolved','report not resolved';
 perform public.community_moderate_comment(cid,false);
 assert jsonb_array_length(public.community_comments(p,u,null,null,20))=1,'owner restore failed';
end$$;
reset role;
set local role anon;
do $$begin
 assert public.community_project('ab000000-0000-4000-8000-000000000031')->>'title'='Public Project','anon public missing';
 assert public.community_project('ab000000-0000-4000-8000-000000000032') is null,'anon private visible';
 assert public.community_projects('',50)::text not like '%CORE SECRET%' and public.community_profiles('',50)::text not like '%Private Owner Name%' and public.community_feed('latest',null,null,50)::text not like '%RAW CAPTURE SECRET%','private data exposed';
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','ab000000-0000-4000-8000-000000000001',true);
update public.projects set visibility_status='private' where id='ab000000-0000-4000-8000-000000000031';
do $$begin
 assert public.community_project('ab000000-0000-4000-8000-000000000031') is null,'private transition still visible';
 assert jsonb_array_length(public.community_project_updates('ab000000-0000-4000-8000-000000000031',null,null,20))=0,'private timeline still visible';
end$$;
update public.projects set visibility_status='public' where id='ab000000-0000-4000-8000-000000000031';
do $$begin
 assert public.community_project('ab000000-0000-4000-8000-000000000031') is null,'republic auto opt-in';
 perform public.community_set_project('ab000000-0000-4000-8000-000000000031',true,'Public Project','Public summary');
 assert jsonb_array_length(public.community_project_updates('ab000000-0000-4000-8000-000000000031',null,null,20))=2,'old explicit updates lost';
 perform public.community_remove('update',(public.community_project_updates('ab000000-0000-4000-8000-000000000031',null,null,1)->0->>'id')::uuid);
 assert jsonb_array_length(public.community_project_updates('ab000000-0000-4000-8000-000000000031',null,null,20))=1,'author soft delete failed';
 perform public.community_set_profile(false,'','');
 assert public.community_profile('ab000000-0000-4000-8000-000000000021') is null,'profile opt-out visible';
 assert public.community_project('ab000000-0000-4000-8000-000000000031') is null,'profile opt-out project visible';
end$$;
reset role;
do $$begin
 assert (select count(*) from public.rough_notes where body='RAW CAPTURE SECRET')=1,'core data changed';
 assert (select is_public from public.builder_profiles where user_profile_id='ab000000-0000-4000-8000-000000000012')=false,'Scout legacy profile published';
 assert not has_table_privilege('anon','private.community_updates','SELECT'),'anon raw read';
 assert not has_table_privilege('authenticated','private.community_reports','SELECT'),'report raw read';
 assert not has_table_privilege('authenticated','private.community_comments','INSERT'),'direct comment write';
end$$;
rollback;
