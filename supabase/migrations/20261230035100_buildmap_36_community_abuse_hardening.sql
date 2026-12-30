-- Additive hardening found by isolated 1000-persona stress test; no live operation.
begin;
alter table private.community_social_actions drop constraint community_social_actions_kind_check;
alter table private.community_social_actions add constraint community_social_actions_kind_check check(kind in ('like','collaboration','follow'));
create or replace function public.community_follow(p_kind text,p_target_id uuid,p_follow boolean) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);target_owner uuid;n integer;
begin
 if p_kind not in ('person','project') or p_follow is null then raise exception using errcode='22023',message='community_invalid_follow';end if;
 perform pg_advisory_xact_lock(hashtextextended('community-follow:'||b::text,0));
 if not p_follow then
  if p_kind='person' then
   if exists(select 1 from private.community_people_follows where follower_id=b and target_id=p_target_id) then perform private.community_social_rate(b,'follow');delete from private.community_people_follows where follower_id=b and target_id=p_target_id;end if;
  else
   if exists(select 1 from private.community_project_follows where follower_id=b and project_id=p_target_id) then perform private.community_social_rate(b,'follow');delete from private.community_project_follows where follower_id=b and project_id=p_target_id;end if;
  end if;
  return jsonb_build_object('ok',true,'following',false);
 end if;
 if not private.community_profile_visible(b,b) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 if p_kind='person' then
  target_owner:=p_target_id;
  if not private.community_profile_visible(target_owner,b) or target_owner=b then raise exception using errcode='42501',message='community_target_unavailable';end if;
  if exists(select 1 from private.community_people_follows where follower_id=b and target_id=p_target_id) then return jsonb_build_object('ok',true,'following',true);end if;
 else
  select builder_id into target_owner from private.community_projects where project_id=p_target_id;
  if not private.community_project_visible(p_target_id,b) or target_owner=b then raise exception using errcode='42501',message='community_target_unavailable';end if;
  if exists(select 1 from private.community_project_follows where follower_id=b and project_id=p_target_id) then return jsonb_build_object('ok',true,'following',true);end if;
 end if;
 -- Same pair lock as block, preventing a concurrent relationship from surviving.
 perform pg_advisory_xact_lock(hashtextextended('community-pair:'||least(b,target_owner)::text||':'||greatest(b,target_owner)::text,0));
 if private.community_blocked(b,target_owner) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 select (select count(*) from private.community_people_follows where follower_id=b)+(select count(*) from private.community_project_follows where follower_id=b) into n;
 if n>=500 then raise exception using errcode='P0001',message='community_follow_limit';end if;
 perform private.community_social_rate(b,'follow');
 if p_kind='person' then insert into private.community_people_follows(follower_id,target_id)values(b,p_target_id)on conflict do nothing;
 else insert into private.community_project_follows(follower_id,project_id)values(b,p_target_id)on conflict do nothing;end if;
 return jsonb_build_object('ok',true,'following',true);
end $$;
create or replace function public.community_write_update(p_project_id uuid,p_update_id uuid,p_update_type text,p_stage text,p_body text,p_event_at timestamptz,p_request_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);txt text:=btrim(coalesce(p_body,''));st text:=nullif(btrim(coalesce(p_stage,'')),'');h text;r uuid;u private.community_updates%rowtype;n10 integer;n24 integer;
begin
 if p_update_type not in ('progress','change','decision','milestone') or p_update_type is null or st is not null and st not in ('idea','building','testing','beta','operating','paused','ended') or txt='' or char_length(txt)>2000 or p_event_at is not null and (p_event_at>now()+interval '5 minutes' or p_event_at<'1900-01-01'::timestamptz) then raise exception using errcode='22023',message='community_invalid_update';end if;
 if not private.community_project_owner(p_project_id,b) or not private.community_project_visible(p_project_id,b) then raise exception using errcode='42501',message='community_project_owner_required';end if;
 -- Lock current publication state so concurrent private transition cannot race write.
 perform 1 from public.projects where id=p_project_id for share;
 perform 1 from private.community_projects where project_id=p_project_id for share;
 if not private.community_project_visible(p_project_id,b) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 h:=private.buildmap_request_hash(jsonb_build_array(p_project_id,p_update_id,p_update_type,st,txt,p_event_at));
 r:=private.community_receipt(b,'update',p_request_id,h);
 if r is not null then return jsonb_build_object('ok',true,'id',r,'replayed',true);end if;
 perform private.community_write_rate(b);
 if p_update_id is not null then
  select * into u from private.community_updates where id=p_update_id and project_id=p_project_id and builder_id=b and deleted_at is null for update;
  if not found then raise exception using errcode='42501',message='community_update_owner_required';end if;
  update private.community_updates set update_type=p_update_type,stage=st,body=txt,event_at=coalesce(p_event_at,u.event_at),edited_at=now() where id=u.id;
  r:=u.id;
 else
  perform pg_advisory_xact_lock(hashtextextended('community-post-rate:'||b::text,0));
  -- Same visible content in a short retry window is one update, even with a fresh request ID. Distinct explicit event dates remain distinct.
  select id into r from private.community_updates where builder_id=b and project_id=p_project_id and update_type=p_update_type and stage is not distinct from st and body=txt and deleted_at is null and published_at>=now()-interval '5 minutes' and (p_event_at is null or event_at=p_event_at) order by published_at desc limit 1;
  if r is not null then return jsonb_build_object('ok',true,'id',r,'replayed',true);end if;
  select count(*) filter(where published_at>=now()-interval '10 minutes'),count(*) filter(where published_at>=now()-interval '24 hours') into n10,n24 from private.community_updates where builder_id=b and published_at>=now()-interval '24 hours';
  if n10>=6 or n24>=30 then raise exception using errcode='P0001',message='community_update_rate_limit';end if;
  insert into private.community_updates(project_id,builder_id,update_type,stage,body,event_at)values(p_project_id,b,p_update_type,st,txt,coalesce(p_event_at,now())) returning id into r;
 end if;
 insert into private.community_write_receipts(builder_id,kind,request_id,payload_hash,result_id)values(b,'update',p_request_id,h,r);
 return jsonb_build_object('ok',true,'id',r,'replayed',false);
end $$;
create or replace function public.community_project_reports(p_project_id uuid,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r jsonb;
begin
 if not private.community_project_owner(p_project_id,b) then raise exception using errcode='42501',message='community_project_owner_required';end if;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]') into r from (select r.id,r.target_id as comment_id,r.reason,r.status,r.created_at,case when c.deleted_at is null then c.body else null end as comment_body,(c.hidden_at is not null) as comment_hidden,(c.deleted_at is not null) as comment_deleted from private.community_reports r join private.community_comments c on c.id=r.target_id and c.project_id=p_project_id where r.project_id=p_project_id and r.target_kind='comment' and c.builder_id<>b order by r.created_at desc limit private.community_limit(p_limit)) x;
 return r;
end $$;
commit;
