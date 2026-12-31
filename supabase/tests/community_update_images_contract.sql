-- Local isolated synthetic PostgreSQL regression. No production data; rollback.
\set ON_ERROR_STOP on
begin;
do $$begin assert current_database() like 'buildmap%' and inet_server_addr()='127.0.0.1'::inet,'isolated localhost fixture required';end$$;
insert into auth.users(id,email)values('aa410000-0000-4000-8000-000000000001','image-owner@fixture.invalid'),('aa410000-0000-4000-8000-000000000002','image-other@fixture.invalid'),('aa410000-0000-4000-8000-000000000003','image-moderator@fixture.invalid');
insert into public.user_profiles(id,auth_user_id,display_name,account_status)values('aa410000-0000-4000-8000-000000000011','aa410000-0000-4000-8000-000000000001','Owner','active'),('aa410000-0000-4000-8000-000000000012','aa410000-0000-4000-8000-000000000002','Other','active'),('aa410000-0000-4000-8000-000000000013','aa410000-0000-4000-8000-000000000003','Moderator','active');
insert into public.builder_profiles(id,user_profile_id,public_display_name,is_public)values('aa410000-0000-4000-8000-000000000021','aa410000-0000-4000-8000-000000000011','Owner',false),('aa410000-0000-4000-8000-000000000022','aa410000-0000-4000-8000-000000000012','Other',false),('aa410000-0000-4000-8000-000000000023','aa410000-0000-4000-8000-000000000013','Moderator',false);
insert into public.projects(id,owner_builder_profile_id,title,visibility_status,public_slug)values
('aa410000-0000-4000-8000-000000000031','aa410000-0000-4000-8000-000000000021','Fixture image owner','public','fixture-image-owner'),
('aa410000-0000-4000-8000-000000000032','aa410000-0000-4000-8000-000000000022','Fixture image other','public','fixture-image-other');
insert into private.community_service_moderators(builder_id)values('aa410000-0000-4000-8000-000000000023');
-- Actual Pillow-generated 3x2 RGB PNG/JPEG/WebP fixture bytes (not user images).
select set_config('image_fixture.png','iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGNsCNBgYGBgYGBgYoABABIEAPyM/+HJAAAAAElFTkSuQmCC',true);
select set_config('image_fixture.jpeg','/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAMDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDmaKKK8Y9g/9k=',true);
select set_config('image_fixture.webp','UklGRjQAAABXRUJQVlA4ICgAAACQAQCdASoDAAIAAUAmJZgCdLoAA5gA/vBTH/3Hla3s4t/3BmfV1/gA',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','aa410000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='aa410000-0000-4000-8000-000000000031';imgs jsonb;u uuid;k uuid:=gen_random_uuid();l jsonb;first_id uuid;second_id uuid;third_id uuid;
begin
 perform public.community_set_profile(true,'QA Image Owner','Synthetic');perform public.community_set_project(p,true,'QA image public','Synthetic photo only');
 imgs:=jsonb_build_array(jsonb_build_object('mime','image/png','width',3,'height',2,'data',current_setting('image_fixture.png')),jsonb_build_object('mime','image/jpeg','width',3,'height',2,'data',current_setting('image_fixture.jpeg')),jsonb_build_object('mime','image/webp','width',3,'height',2,'data',current_setting('image_fixture.webp')));
 perform set_config('image_fixture.images',imgs::text,true);
 u:=(public.community_write_update_with_images(p,null,'progress','building','Synthetic three images',null,k,imgs)->>'id')::uuid;
 assert (public.community_write_update_with_images(p,null,'progress','building','Synthetic three images',null,k,imgs)->>'id')::uuid=u;
 assert (public.community_write_update_with_images(p,null,'progress','building','Synthetic three images',null,gen_random_uuid(),imgs)->>'id')::uuid=u,'fresh duplicate retry';
 l:=public.community_update_image_list(u);
 assert jsonb_array_length(l)=3 and l->0->>'position'='1' and l->2->>'mime'='image/webp';
 first_id:=(l->0->>'id')::uuid;second_id:=(l->1->>'id')::uuid;third_id:=(l->2->>'id')::uuid;
 assert public.community_update_image_read(first_id)->>'data'=current_setting('image_fixture.png');
 assert public.community_update_image_read(second_id)->>'data'=current_setting('image_fixture.jpeg');
 assert public.community_update_image_read(third_id)->>'data'=current_setting('image_fixture.webp');
 assert position('data' in l::text)=0,'metadata list leaked payload';
 perform set_config('image_fixture.update',u::text,true);
 perform set_config('image_fixture.first',first_id::text,true);
 perform set_config('image_fixture.second',second_id::text,true);
 perform set_config('image_fixture.third',third_id::text,true);
 begin perform public.community_write_update_with_images(p,null,'progress','building','Synthetic three images',null,k,'[]');raise exception 'same receipt allowed different images';exception when invalid_parameter_value then null;end;
 begin perform public.community_write_update_with_images(p,null,'progress','building','Synthetic three images',null,gen_random_uuid(),'[]');raise exception 'fresh duplicate silently removed images';exception when unique_violation then null;end;
 begin perform 1 from private.community_update_images;raise exception 'direct private media read';exception when insufficient_privilege then null;end;
end$$;
reset role;set local role anon;
do $$declare u uuid:=current_setting('image_fixture.update')::uuid;i uuid:=current_setting('image_fixture.first')::uuid;
begin
 assert public.community_update_image_list(u)->0->>'id'=i::text,'public eligible post image invisible';
 assert public.community_update_image_read(i)->>'mime'='image/png';
 begin perform public.community_write_update_with_images('aa410000-0000-4000-8000-000000000031',null,'progress',null,'Anon',null,gen_random_uuid(),'[]');raise exception 'anonymous upload';exception when insufficient_privilege then null;end;
end$$;
reset role;set local role authenticated;select set_config('request.jwt.claim.sub','aa410000-0000-4000-8000-000000000002',true);
do $$declare p uuid:='aa410000-0000-4000-8000-000000000032';owner_p uuid:='aa410000-0000-4000-8000-000000000031';u uuid:=current_setting('image_fixture.update')::uuid;i uuid:=current_setting('image_fixture.first')::uuid;report_id uuid;
begin
 perform public.community_set_profile(true,'QA Image Other','Synthetic');perform public.community_set_project(p,true,'Other image public','Synthetic');
 assert public.community_update_image_read(i) is not null;
 begin perform public.community_write_update_with_images(owner_p,u,'progress',null,'Cross-owner change',null,gen_random_uuid(),'[]');raise exception 'cross-owner image edit';exception when insufficient_privilege then null;end;
 begin perform public.community_write_update_with_images(p,null,'progress',null,'Cross-update retained image',null,gen_random_uuid(),jsonb_build_array(jsonb_build_object('id',i)));raise exception 'cross-update retained image';exception when insufficient_privilege then null;end;
 perform public.community_block('aa410000-0000-4000-8000-000000000021',true);
 assert public.community_update_image_list(u) is null and public.community_update_image_read(i) is null,'blocked image leaked';
 perform public.community_block('aa410000-0000-4000-8000-000000000021',false);
 assert public.community_update_image_read(i) is not null;
 assert public.community_report('update',u,'Synthetic unsuitable image report')->>'reported'='true';
end$$;
select set_config('request.jwt.claim.sub','aa410000-0000-4000-8000-000000000003',true);
do $$declare rid uuid;begin select (x->>'id')::uuid into rid from jsonb_array_elements(public.community_service_reports('open',null,null,50)) x where x->>'target_id'=current_setting('image_fixture.update');assert rid is not null;perform set_config('image_fixture.report',rid::text,true);perform public.community_service_moderate(rid,'hide');end$$;
reset role;set local role anon;
do $$begin assert public.community_update_image_read(current_setting('image_fixture.first')::uuid) is null and public.community_update_image_list(current_setting('image_fixture.update')::uuid) is null,'moderation hidden image leaked';end$$;
reset role;set local role authenticated;select set_config('request.jwt.claim.sub','aa410000-0000-4000-8000-000000000003',true);
select public.community_service_moderate(current_setting('image_fixture.report')::uuid,'restore');
select set_config('request.jwt.claim.sub','aa410000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='aa410000-0000-4000-8000-000000000031';u uuid:=current_setting('image_fixture.update')::uuid;i uuid:=current_setting('image_fixture.first')::uuid;j uuid:=current_setting('image_fixture.second')::uuid;l jsonb;imgs jsonb:=current_setting('image_fixture.images')::jsonb;invalid jsonb;
begin
 assert public.community_update_image_read(i) is not null,'moderation restore lost image';
 perform public.community_write_update_with_images(p,u,'progress','testing','Text-only preserves photos',null,gen_random_uuid(),null);
 assert jsonb_array_length(public.community_update_image_list(u))=3;
 perform public.community_write_update_with_images(p,u,'progress','testing','Reordered two photos',null,gen_random_uuid(),jsonb_build_array(jsonb_build_object('id',j),jsonb_build_object('id',i)));
 l:=public.community_update_image_list(u);assert jsonb_array_length(l)=2 and l->0->>'id'=j::text and l->1->>'id'=i::text,'retain/reorder failed';
 assert public.community_update_image_read(current_setting('image_fixture.third')::uuid) is null,'removed bytes still reachable';
 foreach invalid in array array[
  jsonb_build_array(jsonb_set(imgs->0,'{width}','4')),
  jsonb_build_array(jsonb_set(imgs->0,'{mime}','"image/svg+xml"')),
  jsonb_build_array(jsonb_set(imgs->0,'{mime}','"image/jpeg"')),
  jsonb_build_array(jsonb_set(imgs->0,'{data}','"!!!!"')),
  jsonb_build_array(jsonb_set(imgs->0,'{height}','2049')),
  jsonb_build_array(imgs->0,imgs->0,imgs->0,imgs->0,imgs->0),
  jsonb_build_array(jsonb_build_object('id',i),jsonb_build_object('id',i))
 ] loop
  begin perform public.community_write_update_with_images(p,u,'progress','testing','Must not replace text',null,gen_random_uuid(),invalid);raise exception 'invalid image accepted';exception when invalid_parameter_value then null;end;
 end loop;
 assert public.community_update_image_list(u)=l,'invalid attachment changed existing set';
 assert exists(select 1 from jsonb_array_elements(public.community_project_updates(p,null,null,20)) a where a->>'id'=u::text and a->>'body'='Reordered two photos'),'invalid attachment changed text';
end$$;
-- Core privacy and project/profile-level visibilities are inherited at read.
reset role;
update public.projects set visibility_status='private',public_slug=null where id='aa410000-0000-4000-8000-000000000031';
set local role anon;
do $$begin assert public.community_update_image_read(current_setting('image_fixture.first')::uuid) is null and public.community_update_image_list(current_setting('image_fixture.update')::uuid) is null,'private image leaked';end$$;
reset role;
update public.projects set visibility_status='public',public_slug='fixture-image-owner' where id='aa410000-0000-4000-8000-000000000031';
set local role authenticated;select set_config('request.jwt.claim.sub','aa410000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='aa410000-0000-4000-8000-000000000031';u uuid:=current_setting('image_fixture.update')::uuid;i uuid:=current_setting('image_fixture.first')::uuid;
begin
 perform public.community_set_project(p,true,'QA image public','Synthetic photo only');
 assert public.community_update_image_read(i) is not null;
 perform public.community_set_profile(false,'QA Image Owner','Synthetic');
 assert public.community_update_image_read(i) is null,'profile disable leaked';
 perform public.community_set_profile(true,'QA Image Owner','Synthetic');
 perform public.community_set_project(p,true,'QA image public','Synthetic photo only');
 assert public.community_update_image_read(i) is not null;
 perform public.community_write_update_with_images(p,u,'progress','testing','Clear explicit attachments',null,gen_random_uuid(),'[]');
 assert public.community_update_image_list(u)='[]'::jsonb and public.community_update_image_read(i) is null;
 perform public.community_write_update_with_images(p,u,'progress','testing','New photo before deletion',null,gen_random_uuid(),jsonb_build_array(current_setting('image_fixture.images')::jsonb->0));
 i:=(public.community_update_image_list(u)->0->>'id')::uuid;
 perform set_config('image_fixture.deleted',i::text,true);
 perform public.community_remove('update',u);
 assert public.community_update_image_read(i) is null and public.community_update_image_list(u) is null;
end$$;
reset role;
do $$begin assert not exists(select 1 from private.community_update_images where id=current_setting('image_fixture.deleted')::uuid),'deleted bytes not purged';end$$;
-- Synthetic byte quota fixture: direct insert only in rollback transaction to
-- represent already-retained ownership, never an exposed test upload/render.
do $$declare i integer;u uuid;begin
 for i in 1..42 loop
  insert into private.community_updates(project_id,builder_id,update_type,body,published_at,event_at) values('aa410000-0000-4000-8000-000000000031','aa410000-0000-4000-8000-000000000021','progress','Quota fixture '||i,now()-interval '2 days',now()-interval '2 days') returning id into u;
  insert into private.community_update_images(update_id,position,mime,width,height,data) values(u,1,'image/png',3,2,decode(repeat('00',524288),'hex'));
  if i=1 then perform set_config('image_fixture.quota_remove',u::text,true);end if;
 end loop;
end$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','aa410000-0000-4000-8000-000000000001',true);
do $$declare p uuid:='aa410000-0000-4000-8000-000000000031';a jsonb:=jsonb_build_array(current_setting('image_fixture.images')::jsonb->0);
begin
 begin perform public.community_write_update_with_images(p,null,'progress',null,'Over byte cap',null,gen_random_uuid(),a);raise exception 'owner quota not enforced';exception when raise_exception then assert SQLERRM='community_image_storage_limit','unexpected quota error';end;
 perform public.community_write_update_with_images(p,current_setting('image_fixture.quota_remove')::uuid,'progress',null,'Reduce even when still above cap',null,gen_random_uuid(),'[]');
 assert public.community_update_image_list(current_setting('image_fixture.quota_remove')::uuid)='[]'::jsonb,'over-quota reduction denied';
end$$;
reset role;
rollback;
\echo COMMUNITY_UPDATE_IMAGES_CONTRACT_COMPLETE
