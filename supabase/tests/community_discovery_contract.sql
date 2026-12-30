-- Synthetic localhost regression only; all rows rolled back, no production.
begin;
insert into auth.users(id,email)values
 ('aa390000-0000-4000-8000-000000000001','discovery-owner@fixture.invalid'),
 ('aa390000-0000-4000-8000-000000000002','discovery-reader@fixture.invalid'),
 ('aa390000-0000-4000-8000-000000000003','discovery-other@fixture.invalid');
insert into public.user_profiles(id,auth_user_id,display_name,account_status)values
 ('aa390000-0000-4000-8000-000000000011','aa390000-0000-4000-8000-000000000001','Owner private','active'),
 ('aa390000-0000-4000-8000-000000000012','aa390000-0000-4000-8000-000000000002','Reader private','active'),
 ('aa390000-0000-4000-8000-000000000013','aa390000-0000-4000-8000-000000000003','Other private','active');
insert into public.builder_profiles(id,user_profile_id,public_display_name,is_public)values
 ('aa390000-0000-4000-8000-000000000021','aa390000-0000-4000-8000-000000000011','Fixture owner',false),
 ('aa390000-0000-4000-8000-000000000022','aa390000-0000-4000-8000-000000000012','Fixture reader',false),
 ('aa390000-0000-4000-8000-000000000023','aa390000-0000-4000-8000-000000000013','Fixture other',false);
insert into public.projects(id,owner_builder_profile_id,title,one_line_description,visibility_status,public_slug)values
 ('aa390000-0000-4000-8000-000000000031','aa390000-0000-4000-8000-000000000021','Fixture owner core','discovery-hidden-secret-39','public','fixture-discovery-owner'),
 ('aa390000-0000-4000-8000-000000000032','aa390000-0000-4000-8000-000000000021','Fixture private','discovery-hidden-secret-39','private',null),
 ('aa390000-0000-4000-8000-000000000033','aa390000-0000-4000-8000-000000000021','Fixture second core','discovery-core-secret-39','public','fixture-discovery-second');
set local role anon;
do $$begin
 begin perform public.community_saved();raise exception 'guest saved list allowed';exception when insufficient_privilege then null;end;
 begin perform public.community_saved_ids();raise exception 'guest saved ids allowed';exception when insufficient_privilege then null;end;
 begin perform public.community_save('project','aa390000-0000-4000-8000-000000000031',true);raise exception 'guest save allowed';exception when insufficient_privilege then null;end;
 assert public.community_project_technologies('aa390000-0000-4000-8000-000000000032') is null,'private technologies exposed';
end$$;
reset role;set local role authenticated;
select set_config('request.jwt.claim.sub','aa390000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='aa390000-0000-4000-8000-000000000031';q uuid:='aa390000-0000-4000-8000-000000000033';r jsonb;begin
 perform public.community_set_profile(true,'Discovery owner public fixture','Synthetic');
 perform public.community_set_project(p,true,'discovery-test-39 first','Public release notes');
 perform public.community_set_project(q,true,'discovery-test-39 second','Public release notes');
 assert public.community_project_technologies(p)->'technologies'='[]'::jsonb,'technology inferred before opt-in';
 r:=public.community_set_project_technologies(p,array[' Go ','go','TypeScript','C++','.NET']);
 assert r->'technologies'='[".net","c++","go","typescript"]'::jsonb,'incorrect tag canonicalization';
 assert public.community_set_project_technologies(p,array['Go','TypeScript','C++','.NET'])->'technologies'=r->'technologies','same tags not stable';
 perform public.community_set_project_technologies(q,array['TypeScript']);
 perform public.community_write_update(p,null,'progress','building','discovery 39 earlier update',now()-interval '2 days',gen_random_uuid());
 perform public.community_write_update(p,null,'milestone','testing','discovery 39 later update',now()-interval '1 day',gen_random_uuid());
 perform public.community_write_update(p,null,'progress',null,'discovery 39 no stage',now(),gen_random_uuid());
 perform public.community_write_update(q,null,'milestone','building','discovery 39 second project',now(),gen_random_uuid());
 assert jsonb_array_length(public.community_discover_projects('discovery-test-39','TYPESCRIPT','testing'))=1,'latest explicit stage filter failed';
 assert jsonb_array_length(public.community_discover_projects('discovery-test-39','typescript','building'))=1,'building filter failed';
 assert jsonb_array_length(public.community_discover_projects('discovery-test-39','go','testing'))=1,'tech filter failed';
 assert jsonb_array_length(public.community_discover_projects('discovery-hidden-secret-39'))=0,'private core text searchable';
 begin perform public.community_set_project_technologies(p,array['https://bad.invalid']);raise exception 'URL allowed as technology';exception when invalid_parameter_value then null;end;
 begin perform public.community_set_project_technologies(p,array['go',null]);raise exception 'null tag accepted';exception when invalid_parameter_value then null;end;
 begin perform public.community_set_project_technologies(p,array_fill('go'::text,array[11]));raise exception 'unbounded tags accepted';exception when invalid_parameter_value then null;end;
 begin perform public.community_set_project_technologies('aa390000-0000-4000-8000-000000000032',array['Go']);raise exception 'private project tags allowed';exception when insufficient_privilege then null;end;
 begin perform public.community_discover_projects('','','not-a-stage');raise exception 'invalid stage accepted';exception when invalid_parameter_value then null;end;
end$$;
select set_config('request.jwt.claim.sub','aa390000-0000-4000-8000-000000000002',true);
do $$declare p uuid:='aa390000-0000-4000-8000-000000000031';q uuid:='aa390000-0000-4000-8000-000000000033';u uuid;r jsonb;r2 jsonb;begin
 -- Reader need not publish own profile to use private read-later.
 assert public.community_project_technologies(p)->'technologies'='[".net","c++","go","typescript"]'::jsonb;
 begin perform public.community_set_project_technologies(p,array['Unauthorized']);raise exception 'another user retagged';exception when insufficient_privilege then null;end;
 u:=(public.community_project_updates(p,null,null,20)->0->>'id')::uuid;
 assert public.community_save('project',p,true)->>'saved'='true';
 assert public.community_save('project',p,true)->>'saved'='true';
 assert public.community_save('update',u,true)->>'saved'='true';
 assert jsonb_array_length(public.community_saved())=2,'duplicate saves or wrong result count';
 assert jsonb_array_length(public.community_saved('project'))=1;
 assert jsonb_array_length(public.community_saved('update'))=1;
 assert public.community_saved_ids()->'projects'=jsonb_build_array(p);
 assert public.community_saved_ids()->'updates'=jsonb_build_array(u);
 r:=public.community_saved('',null,null,1);
 r2:=public.community_saved('',(r->0->>'saved_at')::timestamptz,(r->0->>'id')::uuid,1);
 assert r->0->>'id'<>r2->0->>'id' and jsonb_array_length(r2)=1,'saved cursor duplicated first row';
 r:=public.community_discover_projects('discovery-test-39','typescript','',null,null,1);
 r2:=public.community_discover_projects('discovery-test-39','typescript','',(r->0->>'published_at')::timestamptz,(r->0->>'project_id')::uuid,1);
 assert r->0->>'project_id'<>r2->0->>'project_id' and jsonb_array_length(r2)=1,'discovery cursor duplicated first row';
 assert (public.community_discover_projects('discovery-test-39 first','','')->0->>'saved_by_me')::boolean;
 assert not (public.community_discover_projects('discovery-test-39 second','','')->0->>'saved_by_me')::boolean;
 begin perform public.community_save('project','aa390000-0000-4000-8000-000000000032',true);raise exception 'private project saved';exception when insufficient_privilege then null;end;
 begin perform public.community_save('update',gen_random_uuid(),true);raise exception 'unknown update saved';exception when insufficient_privilege then null;end;
 begin perform public.community_saved('',now(),null,10);raise exception 'invalid cursor accepted';exception when invalid_parameter_value then null;end;
 begin perform count(*) from private.community_saved_items;raise exception 'direct read leaked';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','aa390000-0000-4000-8000-000000000003',true);
do $$begin
 assert public.community_saved_ids()='{"projects":[],"updates":[]}'::jsonb,'cross-owner IDs leaked';
 assert jsonb_array_length(public.community_saved())=0,'cross-owner saved list leaked';
 assert not (public.community_discover_projects('discovery-test-39 first')->0->>'saved_by_me')::boolean;
end$$;
reset role;
-- Direct fixture-only moderation changes to verify all read paths honor existing visibility guard.
update private.community_updates set moderation_hidden_at=now() where project_id='aa390000-0000-4000-8000-000000000031' and body='discovery 39 later update';
set local role authenticated;
select set_config('request.jwt.claim.sub','aa390000-0000-4000-8000-000000000002',true);
do $$begin
 assert jsonb_array_length(public.community_discover_projects('discovery-test-39 first','','testing'))=0,'hidden update stage leaked';
 assert jsonb_array_length(public.community_discover_projects('discovery-test-39 first','','building'))=1,'visible older stage not used';
end$$;
reset role;
update private.community_updates set deleted_at=now() where project_id='aa390000-0000-4000-8000-000000000031' and body='discovery 39 no stage';
set local role authenticated;
select set_config('request.jwt.claim.sub','aa390000-0000-4000-8000-000000000002',true);
do $$begin assert public.community_saved_ids()->'updates'='[]'::jsonb,'deleted saved update exposed';assert jsonb_array_length(public.community_saved())=1;end$$;
select set_config('request.jwt.claim.sub','aa390000-0000-4000-8000-000000000002',true);
select public.community_set_profile(true,'Discovery reader public fixture','Synthetic');
select set_config('request.jwt.claim.sub','aa390000-0000-4000-8000-000000000001',true);
select public.community_block('aa390000-0000-4000-8000-000000000022',true);
select set_config('request.jwt.claim.sub','aa390000-0000-4000-8000-000000000002',true);
do $$begin
 assert public.community_saved_ids()='{"projects":[],"updates":[]}'::jsonb,'blocked IDs leaked';
 assert jsonb_array_length(public.community_saved())=0,'blocked saved row leaked';
 assert jsonb_array_length(public.community_discover_projects('discovery-test-39'))=0,'blocked discovery leaked';
 assert public.community_project_technologies('aa390000-0000-4000-8000-000000000031') is null,'blocked tags leaked';
 assert public.community_save('project','aa390000-0000-4000-8000-000000000031',false)->>'saved'='false','owner cannot remove unavailable saved item';
end$$;
select set_config('request.jwt.claim.sub','aa390000-0000-4000-8000-000000000001',true);
select public.community_block('aa390000-0000-4000-8000-000000000022',false);
select set_config('request.jwt.claim.sub','aa390000-0000-4000-8000-000000000002',true);
do $$declare p uuid:='aa390000-0000-4000-8000-000000000031';begin
 perform public.community_save('project',p,true);
 for i in 1..60 loop perform public.community_save('project',p,true);end loop;
 assert public.community_saved_ids()->'projects'=jsonb_build_array(p),'retries created duplicate saves';
 -- 4 genuine writes already (save project, save update, unsave project, re-save).
 for i in 1..46 loop perform public.community_save('project',p,(i%2=0));end loop;
 begin perform public.community_save('project',p,false);raise exception 'save toggle rate unbounded';exception when raise_exception then if SQLERRM<>'community_social_rate_limit' then raise;end if;end;
end$$;
reset role;
update public.projects set visibility_status='private',public_slug=null where id='aa390000-0000-4000-8000-000000000031';
set local role authenticated;
select set_config('request.jwt.claim.sub','aa390000-0000-4000-8000-000000000002',true);
do $$begin
 assert jsonb_array_length(public.community_saved())=0,'unpublished saved item exposed';
 assert public.community_saved_ids()='{"projects":[],"updates":[]}'::jsonb,'unpublished IDs leaked';
 assert jsonb_array_length(public.community_discover_projects('discovery-test-39 first'))=0,'unpublished discovery leaked';
 assert public.community_project_technologies('aa390000-0000-4000-8000-000000000031') is null,'unpublished tags exposed';
end$$;
rollback;
