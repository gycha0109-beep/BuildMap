-- Service-level moderation for community-only projections. No automatic hiding from report volume.
-- No moderator assigned by default; explicit operator designation is required before a live release.
begin;
alter table private.community_profiles add column moderation_hidden_at timestamptz;
alter table private.community_projects add column moderation_hidden_at timestamptz;
alter table private.community_updates add column moderation_hidden_at timestamptz;
alter table private.community_comments add column moderation_hidden_at timestamptz;
create table private.community_service_moderators(builder_id uuid primary key references public.builder_profiles(id) on delete cascade, granted_at timestamptz not null default now());
create table private.community_moderation_events(id bigint generated always as identity primary key,report_id uuid not null references private.community_reports(id) on delete cascade, moderator_id uuid not null references public.builder_profiles(id),action text not null check(action in ('hide','restore','dismiss')),created_at timestamptz not null default now());
create index community_moderation_events_report on private.community_moderation_events(report_id,id desc);
alter table private.community_service_moderators enable row level security;
alter table private.community_moderation_events enable row level security;
revoke all on private.community_service_moderators,private.community_moderation_events from public,anon,authenticated;
create function private.community_service_moderator(required boolean default false) returns uuid language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(false);begin if b is null or not exists(select 1 from private.community_service_moderators where builder_id=b) then if required then raise exception using errcode='42501',message='community_moderator_required';end if;return null;end if;return b;end $$;
revoke all on function private.community_service_moderator(boolean) from public,anon,authenticated;
create or replace function private.community_profile_visible(b uuid,viewer uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from private.community_profiles cp join public.builder_profiles bp on bp.id=cp.builder_id join public.user_profiles u on u.id=bp.user_profile_id where cp.builder_id=b and cp.enabled and cp.moderation_hidden_at is null and u.account_status='active') and not private.community_blocked(viewer,b)
$$;
create or replace function private.community_project_visible(p uuid,viewer uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from private.community_projects cp join public.projects core on core.id=cp.project_id and core.owner_builder_profile_id=cp.builder_id where cp.project_id=p and cp.enabled and cp.moderation_hidden_at is null and core.visibility_status='public' and core.archived_at is null and private.community_profile_visible(cp.builder_id,viewer))
$$;
create or replace function private.community_update_visible(u uuid,viewer uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from private.community_updates x where x.id=u and x.deleted_at is null and x.moderation_hidden_at is null and private.community_project_visible(x.project_id,viewer) and private.community_profile_visible(x.builder_id,viewer))
$$;
create or replace function private.community_comment_visible(c uuid,viewer uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from private.community_comments x where x.id=c and x.deleted_at is null and x.hidden_at is null and x.moderation_hidden_at is null and private.community_project_visible(x.project_id,viewer) and private.community_profile_visible(x.builder_id,viewer) and (x.update_id is null or private.community_update_visible(x.update_id,viewer)))
$$;
create or replace function public.community_feed(p_mode text default 'latest',p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare v uuid:=private.community_actor(false);r jsonb;
begin
 if p_mode not in ('latest','following') or (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_cursor';end if;
 if p_mode='following' and v is null then return '[]';end if;
 select coalesce(jsonb_agg(private.community_update_json(x,v) order by x.published_at desc,x.id desc),'[]') into r from
 (select u.* from private.community_updates u where u.deleted_at is null and u.moderation_hidden_at is null and private.community_project_visible(u.project_id,v) and private.community_profile_visible(u.builder_id,v)
 and (p_before is null or (u.published_at,u.id)<(p_before,p_before_id))
 and (p_mode='latest' or exists(select 1 from private.community_people_follows f where f.follower_id=v and f.target_id=u.builder_id) or exists(select 1 from private.community_project_follows f where f.follower_id=v and f.project_id=u.project_id))
 order by u.published_at desc,u.id desc limit private.community_limit(p_limit)) x;
 return r;
end $$;
create or replace function public.community_project_updates(p_project_id uuid,p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare v uuid:=private.community_actor(false);r jsonb;
begin
 if (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_cursor';end if;
 if not private.community_project_visible(p_project_id,v) then return '[]';end if;
 select coalesce(jsonb_agg(private.community_update_json(x,v) order by x.event_at desc,x.id desc),'[]') into r from
 (select u.* from private.community_updates u where u.project_id=p_project_id and u.deleted_at is null and u.moderation_hidden_at is null and private.community_profile_visible(u.builder_id,v) and (p_before is null or (u.event_at,u.id)<(p_before,p_before_id)) order by u.event_at desc,u.id desc limit private.community_limit(p_limit))x;
 return r;
end $$;
create or replace function public.community_profile_updates(p_builder_id uuid,p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare v uuid:=private.community_actor(false);r jsonb;
begin
 if (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_cursor';end if;
 if not private.community_profile_visible(p_builder_id,v) then return '[]';end if;
 select coalesce(jsonb_agg(private.community_update_json(x,v) order by x.event_at desc,x.id desc),'[]') into r from
 (select u.* from private.community_updates u where u.builder_id=p_builder_id and u.deleted_at is null and u.moderation_hidden_at is null and private.community_project_visible(u.project_id,v) and (p_before is null or (u.event_at,u.id)<(p_before,p_before_id))
 order by u.event_at desc,u.id desc limit private.community_limit(p_limit))x;
 return r;
end $$;
create or replace function public.community_get_me() returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid;authenticated boolean;profile jsonb;owned jsonb;
begin
 authenticated:=exists(select 1 from public.user_profiles where auth_user_id=auth.uid() and account_status='active');
 b:=private.community_actor(false);
 select jsonb_build_object('builder_id',builder_id,'display_name',display_name,'bio',bio,'enabled',enabled) into profile from private.community_profiles where builder_id=b;
 select coalesce(jsonb_agg(jsonb_build_object('project_id',p.id,'core_title',p.title,'core_visibility',p.visibility_status,'eligible',p.visibility_status='public','enabled',coalesce(cp.enabled,false),'title',cp.title,'summary',cp.summary) order by p.created_at desc),'[]') into owned from public.projects p left join private.community_projects cp on cp.project_id=p.id where p.owner_builder_profile_id=b and p.archived_at is null;
 return jsonb_build_object('authenticated',authenticated,'can_moderate',private.community_service_moderator(false) is not null,'builder_id',b,'profile',profile,'owned_projects',owned,'person_follows',coalesce((select jsonb_agg(target_id) from private.community_people_follows where follower_id=b),'[]'),'project_follows',coalesce((select jsonb_agg(project_id) from private.community_project_follows where follower_id=b),'[]'),'blocked',coalesce((select jsonb_agg(target_id) from private.community_blocks where blocker_id=b),'[]'));
end $$;
create or replace function public.community_project_reports(p_project_id uuid,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r jsonb;
begin
 if not private.community_project_owner(p_project_id,b) then raise exception using errcode='42501',message='community_project_owner_required';end if;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]') into r from (select r.id,r.target_id as comment_id,r.reason,r.status,r.created_at,case when c.deleted_at is null then c.body else null end as comment_body,(c.hidden_at is not null) as comment_hidden,(c.moderation_hidden_at is not null) as comment_moderation_hidden,(c.deleted_at is not null) as comment_deleted from private.community_reports r join private.community_comments c on c.id=r.target_id and c.project_id=p_project_id where r.project_id=p_project_id and r.target_kind='comment' and c.builder_id<>b order by r.created_at desc limit private.community_limit(p_limit)) x;
 return r;
end $$;

-- Only intentionally published community fields. Never project private/core notes or reporter identity.
create function public.community_service_reports(p_status text default 'open',p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_service_moderator(true);r jsonb;
begin
 if p_status not in ('open','resolved','all') or (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_cursor';end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]') into r from (
  select q.id,q.target_kind,q.target_id,q.reason,q.status,q.created_at,
   case q.target_kind when 'profile' then cp.display_name when 'project' then p.title when 'update' then up.title when 'comment' then co.title end target_label,
   case q.target_kind when 'profile' then cp.bio when 'project' then p.summary when 'update' then case when u.deleted_at is null then u.body end when 'comment' then case when c.deleted_at is null then c.body end end target_body,
   case q.target_kind when 'profile' then cp.moderation_hidden_at is not null when 'project' then p.moderation_hidden_at is not null when 'update' then u.moderation_hidden_at is not null when 'comment' then c.moderation_hidden_at is not null end target_hidden,
   case q.target_kind when 'profile' then cp.builder_id is not null when 'project' then p.project_id is not null when 'update' then u.id is not null and u.deleted_at is null when 'comment' then c.id is not null and c.deleted_at is null else false end target_available,
   (select action from private.community_moderation_events a where a.report_id=q.id order by a.id desc limit 1) last_action
  from private.community_reports q
  left join private.community_profiles cp on q.target_kind='profile' and cp.builder_id=q.target_id
  left join private.community_projects p on q.target_kind='project' and p.project_id=q.target_id
  left join private.community_updates u on q.target_kind='update' and u.id=q.target_id
  left join private.community_projects up on up.project_id=u.project_id
  left join private.community_comments c on q.target_kind='comment' and c.id=q.target_id
  left join private.community_projects co on co.project_id=c.project_id
  where (p_status='all' or q.status=p_status) and (p_before is null or (q.created_at,q.id)<(p_before,p_before_id))
  order by q.created_at desc,q.id desc limit private.community_limit(p_limit)
 )x;
 return r;
end $$;
create function public.community_service_moderate(p_report_id uuid,p_action text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_service_moderator(true);q private.community_reports%rowtype;owner_id uuid;was_hidden boolean;new_hidden boolean;exists_target boolean:=false;previous text;
begin
 if p_action not in ('hide','restore','dismiss') or p_report_id is null then raise exception using errcode='22023',message='community_invalid_moderation';end if;
 select * into q from private.community_reports where id=p_report_id for update;
 if not found then raise exception using errcode='P0002',message='community_report_not_found';end if;
 if q.target_kind='profile' then select builder_id,moderation_hidden_at is not null into owner_id,was_hidden from private.community_profiles where builder_id=q.target_id for update;exists_target:=found;
 elsif q.target_kind='project' then select builder_id,moderation_hidden_at is not null into owner_id,was_hidden from private.community_projects where project_id=q.target_id for update;exists_target:=found;
 elsif q.target_kind='update' then select builder_id,moderation_hidden_at is not null into owner_id,was_hidden from private.community_updates where id=q.target_id and deleted_at is null for update;exists_target:=found;
 elsif q.target_kind='comment' then select builder_id,moderation_hidden_at is not null into owner_id,was_hidden from private.community_comments where id=q.target_id and deleted_at is null for update;exists_target:=found;end if;
 if owner_id=b or q.reporter_id=b then raise exception using errcode='42501',message='community_moderator_conflict';end if;
 if p_action<>'dismiss' and not exists_target then raise exception using errcode='P0002',message='community_target_unavailable';end if;
 select action into previous from private.community_moderation_events where report_id=q.id order by id desc limit 1;
 if q.status='resolved' and previous=p_action and (p_action='dismiss' or was_hidden=(p_action='hide')) then return jsonb_build_object('ok',true,'id',q.id,'status','resolved','target_hidden',was_hidden,'replayed',true);end if;
 if p_action<>'dismiss' then
  new_hidden:=p_action='hide';
  if q.target_kind='profile' then update private.community_profiles set moderation_hidden_at=case when new_hidden then coalesce(moderation_hidden_at,now()) else null end where builder_id=q.target_id;
  elsif q.target_kind='project' then update private.community_projects set moderation_hidden_at=case when new_hidden then coalesce(moderation_hidden_at,now()) else null end where project_id=q.target_id;
  elsif q.target_kind='update' then update private.community_updates set moderation_hidden_at=case when new_hidden then coalesce(moderation_hidden_at,now()) else null end where id=q.target_id;
  elsif q.target_kind='comment' then update private.community_comments set moderation_hidden_at=case when new_hidden then coalesce(moderation_hidden_at,now()) else null end where id=q.target_id;end if;
 else new_hidden:=was_hidden;end if;
 update private.community_reports set status='resolved' where id=q.id;
 insert into private.community_moderation_events(report_id,moderator_id,action) values(q.id,b,p_action);
 return jsonb_build_object('ok',true,'id',q.id,'status','resolved','target_hidden',new_hidden,'replayed',false);
end $$;
revoke all on function public.community_service_reports(text,timestamptz,uuid,integer),public.community_service_moderate(uuid,text) from public,anon,authenticated;
grant execute on function public.community_service_reports(text,timestamptz,uuid,integer),public.community_service_moderate(uuid,text) to authenticated;
commit;
