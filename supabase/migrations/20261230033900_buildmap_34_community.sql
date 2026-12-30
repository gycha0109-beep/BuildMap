-- Explicit opt-in community; existing private/project/Scout data are unchanged.
begin;
create table private.community_profiles(
 builder_id uuid primary key references public.builder_profiles(id) on delete cascade,
 display_name text not null check(char_length(display_name) between 1 and 80),
 bio text not null default '' check(char_length(bio)<=500),
 enabled boolean not null default false,
 updated_at timestamptz not null default now()
);
create table private.community_projects(
 project_id uuid primary key references public.projects(id) on delete cascade,
 builder_id uuid not null references public.builder_profiles(id) on delete cascade,
 title text not null check(char_length(title) between 1 and 120),
 summary text not null default '' check(char_length(summary)<=500),
 enabled boolean not null default false,
 published_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index community_projects_owner on private.community_projects(builder_id,enabled);
create table private.community_updates(
 id uuid primary key default gen_random_uuid(),project_id uuid not null references private.community_projects(project_id) on delete cascade,
 builder_id uuid not null references public.builder_profiles(id) on delete cascade,
 update_type text not null check(update_type in ('progress','change','decision','milestone')),
 stage text check(stage in ('idea','building','testing','beta','operating','paused','ended')),
 body text not null check(char_length(body) between 1 and 2000),
 event_at timestamptz not null default now(),
 published_at timestamptz not null default now(),
 edited_at timestamptz,
 deleted_at timestamptz,
 unique(id,project_id)
);
create index community_updates_feed on private.community_updates(published_at desc,id desc) where deleted_at is null;
create index community_updates_project_timeline on private.community_updates(project_id,event_at desc,id desc) where deleted_at is null;
create index community_updates_actor on private.community_updates(builder_id,published_at desc);
create table private.community_comments(
 id uuid primary key default gen_random_uuid(),project_id uuid not null references private.community_projects(project_id) on delete cascade,
 update_id uuid,builder_id uuid not null references public.builder_profiles(id) on delete cascade,
 body text not null check(char_length(body) between 1 and 1000),
 published_at timestamptz not null default now(),edited_at timestamptz,deleted_at timestamptz,hidden_at timestamptz,
 foreign key(update_id,project_id) references private.community_updates(id,project_id) on delete cascade
);
create index community_comments_target on private.community_comments(project_id,update_id,published_at desc,id desc) where deleted_at is null and hidden_at is null;
create index community_comments_actor on private.community_comments(builder_id,published_at desc);
create table private.community_people_follows(follower_id uuid not null references public.builder_profiles(id) on delete cascade,target_id uuid not null references public.builder_profiles(id) on delete cascade,created_at timestamptz not null default now(),primary key(follower_id,target_id),check(follower_id<>target_id));
create table private.community_project_follows(follower_id uuid not null references public.builder_profiles(id) on delete cascade,project_id uuid not null references private.community_projects(project_id) on delete cascade,created_at timestamptz not null default now(),primary key(follower_id,project_id));
create table private.community_blocks(blocker_id uuid not null references public.builder_profiles(id) on delete cascade,target_id uuid not null references public.builder_profiles(id) on delete cascade,created_at timestamptz not null default now(),primary key(blocker_id,target_id),check(blocker_id<>target_id));
create table private.community_reports(id uuid primary key default gen_random_uuid(),reporter_id uuid not null references public.builder_profiles(id) on delete cascade,target_kind text not null check(target_kind in ('update','comment','profile','project')),target_id uuid not null,project_id uuid references public.projects(id) on delete cascade,reason text not null check(char_length(reason) between 1 and 500),status text not null default 'open' check(status in ('open','resolved')),created_at timestamptz not null default now(),unique(reporter_id,target_kind,target_id));
create index community_reports_actor_time on private.community_reports(reporter_id,created_at desc);
create table private.community_write_receipts(builder_id uuid not null references public.builder_profiles(id) on delete cascade,kind text not null check(kind in ('update','comment')),request_id uuid not null,payload_hash text not null check(payload_hash~'^[0-9a-f]{64}$'),result_id uuid not null,created_at timestamptz not null default now(),primary key(builder_id,kind,request_id));

do $$declare t text;begin
 foreach t in array array['community_profiles','community_projects','community_updates','community_comments','community_people_follows','community_project_follows','community_blocks','community_reports','community_write_receipts'] loop
 execute format('alter table private.%I enable row level security',t);
 execute format('revoke all on table private.%I from public,anon,authenticated',t);
 end loop;
end$$;

-- All APIs derive actor from the authenticated account, never a client owner ID.
create function private.community_actor(p_required boolean default false) returns uuid language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid;
begin
 select bp.id into b from public.builder_profiles bp join public.user_profiles u on u.id=bp.user_profile_id where u.auth_user_id=auth.uid() and u.account_status='active';
 if p_required and b is null then raise exception using errcode='42501',message='community_auth_required';end if;
 return b;
end $$;
create function private.community_blocked(a uuid,b uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select a is not null and b is not null and exists(select 1 from private.community_blocks x where (x.blocker_id=a and x.target_id=b) or (x.blocker_id=b and x.target_id=a))
$$;
create function private.community_profile_visible(b uuid,viewer uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from private.community_profiles cp join public.builder_profiles bp on bp.id=cp.builder_id join public.user_profiles u on u.id=bp.user_profile_id where cp.builder_id=b and cp.enabled and u.account_status='active') and not private.community_blocked(viewer,b)
$$;
create function private.community_project_visible(p uuid,viewer uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from private.community_projects cp join public.projects core on core.id=cp.project_id and core.owner_builder_profile_id=cp.builder_id where cp.project_id=p and cp.enabled and core.visibility_status='public' and core.archived_at is null and private.community_profile_visible(cp.builder_id,viewer))
$$;
create function private.community_project_owner(p uuid,b uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from public.projects x where x.id=p and x.owner_builder_profile_id=b and x.archived_at is null)
$$;
create function private.community_update_visible(u uuid,viewer uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from private.community_updates x where x.id=u and x.deleted_at is null and private.community_project_visible(x.project_id,viewer) and private.community_profile_visible(x.builder_id,viewer))
$$;
create function private.community_comment_visible(c uuid,viewer uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from private.community_comments x where x.id=c and x.deleted_at is null and x.hidden_at is null and private.community_project_visible(x.project_id,viewer) and private.community_profile_visible(x.builder_id,viewer) and (x.update_id is null or private.community_update_visible(x.update_id,viewer)))
$$;
create function private.community_limit(p_limit integer) returns integer language sql immutable set search_path=pg_catalog,pg_temp as $$select greatest(1,least(coalesce(p_limit,20),50))$$;
create function private.community_receipt(b uuid,k text,r uuid,h text) returns uuid language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare prior private.community_write_receipts%rowtype;
begin
 if r is null then raise exception using errcode='22023',message='community_request_id_required';end if;
 perform pg_advisory_xact_lock(hashtextextended('community-write:'||b::text||':'||k||':'||r::text,0));
 select * into prior from private.community_write_receipts where builder_id=b and kind=k and request_id=r;
 if not found then return null;end if;
 if prior.payload_hash is distinct from h then raise exception using errcode='22023',message='community_request_changed';end if;
 return prior.result_id;
end $$;
revoke all on function private.community_actor(boolean),private.community_blocked(uuid,uuid),private.community_profile_visible(uuid,uuid),private.community_project_visible(uuid,uuid),private.community_project_owner(uuid,uuid),private.community_update_visible(uuid,uuid),private.community_comment_visible(uuid,uuid),private.community_limit(integer),private.community_receipt(uuid,text,uuid,text) from public,anon,authenticated;

-- Explicit opt-in fields are separate; neither legacy profile nor project is
-- auto-published. Unpublishing core project disables community listing.
create function private.community_core_private_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if new.visibility_status is distinct from old.visibility_status and new.visibility_status<>'public' or new.archived_at is distinct from old.archived_at and new.archived_at is not null then
 update private.community_projects set enabled=false,updated_at=now() where project_id=new.id and enabled;
 end if;
 return new;
end $$;
create trigger community_core_private_guard after update of visibility_status,archived_at on public.projects for each row execute function private.community_core_private_guard();
revoke all on function private.community_core_private_guard() from public,anon,authenticated;

create function public.community_get_me() returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid;authenticated boolean;profile jsonb;owned jsonb;
begin
 authenticated:=exists(select 1 from public.user_profiles where auth_user_id=auth.uid() and account_status='active');
 b:=private.community_actor(false);
 select jsonb_build_object('builder_id',builder_id,'display_name',display_name,'bio',bio,'enabled',enabled) into profile from private.community_profiles where builder_id=b;
 select coalesce(jsonb_agg(jsonb_build_object('project_id',p.id,'core_title',p.title,'core_visibility',p.visibility_status,'eligible',p.visibility_status='public','enabled',coalesce(cp.enabled,false),'title',cp.title,'summary',cp.summary) order by p.created_at desc),'[]') into owned from public.projects p left join private.community_projects cp on cp.project_id=p.id where p.owner_builder_profile_id=b and p.archived_at is null;
 return jsonb_build_object('authenticated',authenticated,'builder_id',b,'profile',profile,'owned_projects',owned,'person_follows',coalesce((select jsonb_agg(target_id) from private.community_people_follows where follower_id=b),'[]'),'project_follows',coalesce((select jsonb_agg(project_id) from private.community_project_follows where follower_id=b),'[]'),'blocked',coalesce((select jsonb_agg(target_id) from private.community_blocks where blocker_id=b),'[]'));
end $$;
create function public.community_set_profile(p_enabled boolean,p_display_name text,p_bio text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare u uuid;b uuid;n text:=btrim(coalesce(p_display_name,''));bio_text text:=btrim(coalesce(p_bio,''));
begin
 select id into u from public.user_profiles where auth_user_id=auth.uid() and account_status='active' for share;
 if u is null then raise exception using errcode='42501',message='community_auth_required';end if;
 if p_enabled is null or char_length(n)>80 or char_length(bio_text)>500 or p_enabled and n='' then raise exception using errcode='22023',message='community_invalid_profile';end if;
 b:=private.community_actor(false);
 if b is null and not p_enabled then return jsonb_build_object('ok',true,'enabled',false);end if;
 if b is null then
  insert into public.builder_profiles(user_profile_id,public_display_name,is_public) values(u,n,false) on conflict(user_profile_id) do nothing;
  b:=private.community_actor(true);
 end if;
 perform pg_advisory_xact_lock(hashtextextended('community-profile:'||b::text,0));
 if p_enabled then
  insert into private.community_profiles(builder_id,display_name,bio,enabled)values(b,n,bio_text,true)
  on conflict(builder_id) do update set display_name=excluded.display_name,bio=excluded.bio,enabled=true,updated_at=now();
 else
  update private.community_profiles set enabled=false,updated_at=now() where builder_id=b;
  update private.community_projects set enabled=false,updated_at=now() where builder_id=b and enabled;
 end if;
 return jsonb_build_object('ok',true,'builder_id',b,'enabled',p_enabled);
end $$;
create function public.community_set_project(p_project_id uuid,p_enabled boolean,p_title text,p_summary text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);p public.projects%rowtype;t text:=btrim(coalesce(p_title,''));s text:=btrim(coalesce(p_summary,''));
begin
 select * into p from public.projects where id=p_project_id and owner_builder_profile_id=b and archived_at is null for share;
 if not found then raise exception using errcode='42501',message='community_project_owner_required';end if;
 if p_enabled is null or char_length(t)>120 or char_length(s)>500 then raise exception using errcode='22023',message='community_invalid_project';end if;
 perform pg_advisory_xact_lock(hashtextextended('community-profile:'||b::text,0));
 if p_enabled then
  if t='' or p.visibility_status<>'public' or not private.community_profile_visible(b,b) then raise exception using errcode='22023',message='community_public_core_and_profile_required';end if;
  insert into private.community_projects(project_id,builder_id,title,summary,enabled)values(p_project_id,b,t,s,true)
  on conflict(project_id) do update set title=excluded.title,summary=excluded.summary,enabled=true,updated_at=now(),published_at=case when private.community_projects.enabled then private.community_projects.published_at else now() end;
 else
  update private.community_projects set enabled=false,updated_at=now() where project_id=p_project_id and builder_id=b;
 end if;
 return jsonb_build_object('ok',true,'project_id',p_project_id,'enabled',p_enabled);
end $$;

create function public.community_profiles(p_query text default '',p_limit integer default 20) returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select cp.builder_id,cp.display_name,cp.bio from private.community_profiles cp
 where private.community_profile_visible(cp.builder_id,private.community_actor(false)) and (coalesce(p_query,'')='' or char_length(p_query)<=100 and strpos(lower(cp.display_name||' '||cp.bio),lower(p_query))>0)
 order by cp.updated_at desc,cp.builder_id desc limit private.community_limit(p_limit)) x
$$;
create function public.community_projects(p_query text default '',p_limit integer default 20) returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select p.project_id,p.builder_id,cp.display_name,p.title,p.summary,p.published_at from private.community_projects p join private.community_profiles cp on cp.builder_id=p.builder_id
 where private.community_project_visible(p.project_id,private.community_actor(false)) and (coalesce(p_query,'')='' or char_length(p_query)<=100 and strpos(lower(p.title||' '||p.summary),lower(p_query))>0)
 order by p.published_at desc,p.project_id desc limit private.community_limit(p_limit)) x
$$;
create function public.community_profile(p_builder_id uuid) returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select jsonb_build_object('builder_id',cp.builder_id,'display_name',cp.display_name,'bio',cp.bio,'projects',coalesce((select jsonb_agg(to_jsonb(x)) from (select p.project_id,p.builder_id,cp.display_name,p.title,p.summary,p.published_at from private.community_projects p where p.builder_id=cp.builder_id and private.community_project_visible(p.project_id,private.community_actor(false)) order by p.published_at desc limit 50)x),'[]'))
 from private.community_profiles cp where cp.builder_id=p_builder_id and private.community_profile_visible(cp.builder_id,private.community_actor(false))
$$;
create function public.community_project(p_project_id uuid) returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select jsonb_build_object('project_id',p.project_id,'builder_id',p.builder_id,'display_name',cp.display_name,'title',p.title,'summary',p.summary,'published_at',p.published_at)
 from private.community_projects p join private.community_profiles cp on cp.builder_id=p.builder_id where p.project_id=p_project_id and private.community_project_visible(p.project_id,private.community_actor(false))
$$;

create function private.community_update_json(u private.community_updates,viewer uuid) returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select jsonb_build_object('id',u.id,'project_id',u.project_id,'builder_id',u.builder_id,'display_name',cp.display_name,'project_title',p.title,'update_type',u.update_type,'stage',u.stage,'body',u.body,'event_at',u.event_at,'published_at',u.published_at,'edited_at',u.edited_at,'comment_count',(select count(*) from private.community_comments c where c.update_id=u.id and private.community_comment_visible(c.id,viewer)))
 from private.community_profiles cp join private.community_projects p on p.builder_id=cp.builder_id where cp.builder_id=u.builder_id and p.project_id=u.project_id
$$;
revoke all on function private.community_update_json(private.community_updates,uuid) from public,anon,authenticated;
create function public.community_feed(p_mode text default 'latest',p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare v uuid:=private.community_actor(false);r jsonb;
begin
 if p_mode not in ('latest','following') or (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_cursor';end if;
 if p_mode='following' and v is null then return '[]';end if;
 select coalesce(jsonb_agg(private.community_update_json(x,v) order by x.published_at desc,x.id desc),'[]') into r from
 (select u.* from private.community_updates u where u.deleted_at is null and private.community_project_visible(u.project_id,v) and private.community_profile_visible(u.builder_id,v)
 and (p_before is null or (u.published_at,u.id)<(p_before,p_before_id))
 and (p_mode='latest' or exists(select 1 from private.community_people_follows f where f.follower_id=v and f.target_id=u.builder_id) or exists(select 1 from private.community_project_follows f where f.follower_id=v and f.project_id=u.project_id))
 order by u.published_at desc,u.id desc limit private.community_limit(p_limit)) x;
 return r;
end $$;
create function public.community_project_updates(p_project_id uuid,p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare v uuid:=private.community_actor(false);r jsonb;
begin
 if (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_cursor';end if;
 if not private.community_project_visible(p_project_id,v) then return '[]';end if;
 select coalesce(jsonb_agg(private.community_update_json(x,v) order by x.event_at desc,x.id desc),'[]') into r from
 (select u.* from private.community_updates u where u.project_id=p_project_id and u.deleted_at is null and private.community_profile_visible(u.builder_id,v) and (p_before is null or (u.event_at,u.id)<(p_before,p_before_id)) order by u.event_at desc,u.id desc limit private.community_limit(p_limit))x;
 return r;
end $$;

create function public.community_follow(p_kind text,p_target_id uuid,p_follow boolean) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);target_owner uuid;n integer;
begin
 if p_kind not in ('person','project') or p_follow is null then raise exception using errcode='22023',message='community_invalid_follow';end if;
 perform pg_advisory_xact_lock(hashtextextended('community-follow:'||b::text,0));
 if not p_follow then
  if p_kind='person' then delete from private.community_people_follows where follower_id=b and target_id=p_target_id;else delete from private.community_project_follows where follower_id=b and project_id=p_target_id;end if;
  return jsonb_build_object('ok',true,'following',false);
 end if;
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
 if p_kind='person' then insert into private.community_people_follows(follower_id,target_id)values(b,p_target_id)on conflict do nothing;
 else insert into private.community_project_follows(follower_id,project_id)values(b,p_target_id)on conflict do nothing;end if;
 return jsonb_build_object('ok',true,'following',true);
end $$;
create function public.community_block(p_builder_id uuid,p_block boolean) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);
begin
 if p_block is null or p_builder_id is null or p_builder_id=b then raise exception using errcode='22023',message='community_invalid_block';end if;
 perform pg_advisory_xact_lock(hashtextextended('community-pair:'||least(b,p_builder_id)::text||':'||greatest(b,p_builder_id)::text,0));
 if p_block then
  if not exists(select 1 from private.community_profiles where builder_id=p_builder_id) then raise exception using errcode='42501',message='community_target_unavailable';end if;
  insert into private.community_blocks(blocker_id,target_id)values(b,p_builder_id)on conflict do nothing;
  delete from private.community_people_follows where (follower_id=b and target_id=p_builder_id) or (follower_id=p_builder_id and target_id=b);
  delete from private.community_project_follows f using private.community_projects p where f.project_id=p.project_id and ((f.follower_id=b and p.builder_id=p_builder_id) or (f.follower_id=p_builder_id and p.builder_id=b));
 else delete from private.community_blocks where blocker_id=b and target_id=p_builder_id;end if;
 return jsonb_build_object('ok',true,'blocked',p_block);
end $$;
create index community_write_receipts_actor_time on private.community_write_receipts(builder_id,created_at desc);
create function private.community_write_rate(b uuid) returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare n10 integer;n24 integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('community-write-rate:'||b::text,0));
 select count(*) filter(where created_at>=now()-interval '10 minutes'),count(*) filter(where created_at>=now()-interval '24 hours') into n10,n24 from private.community_write_receipts where builder_id=b and created_at>=now()-interval '24 hours';
 if n10>=50 or n24>=200 then raise exception using errcode='P0001',message='community_write_rate_limit';end if;
end $$;
revoke all on function private.community_write_rate(uuid) from public,anon,authenticated;

create function public.community_write_update(p_project_id uuid,p_update_id uuid,p_update_type text,p_stage text,p_body text,p_event_at timestamptz,p_request_id uuid) returns jsonb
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
  select count(*) filter(where published_at>=now()-interval '10 minutes'),count(*) filter(where published_at>=now()-interval '24 hours') into n10,n24 from private.community_updates where builder_id=b and published_at>=now()-interval '24 hours';
  if n10>=6 or n24>=30 then raise exception using errcode='P0001',message='community_update_rate_limit';end if;
  insert into private.community_updates(project_id,builder_id,update_type,stage,body,event_at)values(p_project_id,b,p_update_type,st,txt,coalesce(p_event_at,now())) returning id into r;
 end if;
 insert into private.community_write_receipts(builder_id,kind,request_id,payload_hash,result_id)values(b,'update',p_request_id,h,r);
 return jsonb_build_object('ok',true,'id',r,'replayed',false);
end $$;
create function public.community_write_comment(p_project_id uuid,p_update_id uuid,p_comment_id uuid,p_body text,p_request_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);txt text:=btrim(coalesce(p_body,''));h text;r uuid;c private.community_comments%rowtype;n10 integer;n24 integer;owner_id uuid;
begin
 if txt='' or char_length(txt)>1000 then raise exception using errcode='22023',message='community_invalid_comment';end if;
 if not private.community_profile_visible(b,b) or not private.community_project_visible(p_project_id,b) or p_update_id is not null and not exists(select 1 from private.community_updates where id=p_update_id and project_id=p_project_id and private.community_update_visible(id,b)) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 select builder_id into owner_id from private.community_projects where project_id=p_project_id;
 perform pg_advisory_xact_lock(hashtextextended('community-pair:'||least(b,owner_id)::text||':'||greatest(b,owner_id)::text,0));
 perform 1 from public.projects where id=p_project_id for share;
 perform 1 from private.community_projects where project_id=p_project_id for share;
 if p_update_id is not null then perform 1 from private.community_updates where id=p_update_id for share;end if;
 if not private.community_profile_visible(b,b) or not private.community_project_visible(p_project_id,b) or p_update_id is not null and not private.community_update_visible(p_update_id,b) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 h:=private.buildmap_request_hash(jsonb_build_array(p_project_id,p_update_id,p_comment_id,txt));
 r:=private.community_receipt(b,'comment',p_request_id,h);
 if r is not null then return jsonb_build_object('ok',true,'id',r,'replayed',true);end if;
 perform private.community_write_rate(b);
 if p_comment_id is not null then
  select * into c from private.community_comments where id=p_comment_id and project_id=p_project_id and builder_id=b and update_id is not distinct from p_update_id and deleted_at is null and hidden_at is null for update;
  if not found then raise exception using errcode='42501',message='community_comment_owner_required';end if;
  update private.community_comments set body=txt,edited_at=now() where id=c.id;r:=c.id;
 else
  perform pg_advisory_xact_lock(hashtextextended('community-comment-rate:'||b::text,0));
  select id into r from private.community_comments where builder_id=b and project_id=p_project_id and update_id is not distinct from p_update_id and body=txt and published_at>=now()-interval '5 minutes' and deleted_at is null and hidden_at is null order by published_at desc limit 1;
  if r is not null then return jsonb_build_object('ok',true,'id',r,'replayed',true);end if;
  select count(*) filter(where published_at>=now()-interval '10 minutes'),count(*) filter(where published_at>=now()-interval '24 hours') into n10,n24 from private.community_comments where builder_id=b and published_at>=now()-interval '24 hours';
  if n10>=10 or n24>=50 then raise exception using errcode='P0001',message='community_comment_rate_limit';end if;
  insert into private.community_comments(project_id,update_id,builder_id,body)values(p_project_id,p_update_id,b,txt)returning id into r;
 end if;
 insert into private.community_write_receipts(builder_id,kind,request_id,payload_hash,result_id)values(b,'comment',p_request_id,h,r);
 return jsonb_build_object('ok',true,'id',r,'replayed',false);
end $$;
create function public.community_comments(p_project_id uuid,p_update_id uuid default null,p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare v uuid:=private.community_actor(false);r jsonb;
begin
 if (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_cursor';end if;
 if not private.community_project_visible(p_project_id,v) or p_update_id is not null and not exists(select 1 from private.community_updates where id=p_update_id and project_id=p_project_id and private.community_update_visible(id,v)) then return '[]';end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.published_at desc,x.id desc),'[]') into r from
 (select c.id,c.project_id,c.update_id,c.builder_id,p.display_name,c.body,c.published_at,c.edited_at
 from private.community_comments c join private.community_profiles p on p.builder_id=c.builder_id
 where c.project_id=p_project_id and c.update_id is not distinct from p_update_id and private.community_comment_visible(c.id,v)
 and (p_before is null or (c.published_at,c.id)<(p_before,p_before_id)) order by c.published_at desc,c.id desc limit private.community_limit(p_limit))x;
 return r;
end $$;
create function public.community_remove(p_kind text,p_id uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);
begin
 if p_kind='update' then
  update private.community_updates set deleted_at=coalesce(deleted_at,now()) where id=p_id and builder_id=b;
 elsif p_kind='comment' then
  update private.community_comments set deleted_at=coalesce(deleted_at,now()) where id=p_id and builder_id=b;
 else raise exception using errcode='22023',message='community_invalid_remove';end if;
 if not found then raise exception using errcode='42501',message='community_owner_required';end if;
 return jsonb_build_object('ok',true,'id',p_id);
end $$;
create function public.community_moderate_comment(p_comment_id uuid,p_hidden boolean) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);c private.community_comments%rowtype;
begin
 if p_hidden is null then raise exception using errcode='22023',message='community_invalid_moderation';end if;
 select * into c from private.community_comments where id=p_comment_id and deleted_at is null for update;
 if not found or not private.community_project_owner(c.project_id,b) then raise exception using errcode='42501',message='community_project_owner_required';end if;
 update private.community_comments set hidden_at=case when p_hidden then coalesce(hidden_at,now()) else null end where id=c.id;
 return jsonb_build_object('ok',true,'id',p_comment_id,'hidden',p_hidden);
end $$;
create function public.community_report(p_kind text,p_id uuid,p_reason text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);owner_id uuid;project_id uuid;r uuid;reason_text text:=btrim(coalesce(p_reason,''));n integer;
begin
 if reason_text='' or char_length(reason_text)>500 then raise exception using errcode='22023',message='community_invalid_report';end if;
 if p_kind='profile' and private.community_profile_visible(p_id,b) then owner_id:=p_id;
 elsif p_kind='project' and private.community_project_visible(p_id,b) then select p.builder_id,p.project_id into owner_id,project_id from private.community_projects p where p.project_id=p_id;
 elsif p_kind='update' and private.community_update_visible(p_id,b) then select u.builder_id,u.project_id into owner_id,project_id from private.community_updates u where u.id=p_id;
 elsif p_kind='comment' and private.community_comment_visible(p_id,b) then select c.builder_id,c.project_id into owner_id,project_id from private.community_comments c where c.id=p_id;
 else raise exception using errcode='42501',message='community_target_unavailable';end if;
 if owner_id=b then raise exception using errcode='22023',message='community_invalid_report';end if;
 perform pg_advisory_xact_lock(hashtextextended('community-report:'||b::text,0));
 select id into r from private.community_reports where reporter_id=b and target_kind=p_kind and target_id=p_id;
 if found then return jsonb_build_object('ok',true,'reported',true);end if;
 select count(*) into n from private.community_reports where reporter_id=b and created_at>=now()-interval '24 hours';
 if n>=10 then raise exception using errcode='P0001',message='community_report_rate_limit';end if;
 insert into private.community_reports(reporter_id,target_kind,target_id,project_id,reason)values(b,p_kind,p_id,project_id,reason_text) returning id into r;
 return jsonb_build_object('ok',true,'reported',true);
end $$;
-- Owner moderation inbox for reports about comments on their project;
-- reporter identity never exposed. Profile/project/update reports remain
-- private for future approved service moderation.
create function public.community_project_reports(p_project_id uuid,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r jsonb;
begin
 if not private.community_project_owner(p_project_id,b) then raise exception using errcode='42501',message='community_project_owner_required';end if;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]') into r from (select r.id,r.target_id as comment_id,r.reason,r.status,r.created_at from private.community_reports r join private.community_comments c on c.id=r.target_id and c.project_id=p_project_id where r.project_id=p_project_id and r.target_kind='comment' and c.builder_id<>b order by r.created_at desc limit private.community_limit(p_limit)) x;
 return r;
end $$;
create function public.community_resolve_report(p_report_id uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r private.community_reports%rowtype;
begin
 select * into r from private.community_reports where id=p_report_id and target_kind='comment' for update;
 if not found or not private.community_project_owner(r.project_id,b) or not exists(select 1 from private.community_comments where id=r.target_id and builder_id<>b) then raise exception using errcode='42501',message='community_project_owner_required';end if;
 update private.community_reports set status='resolved' where id=r.id;
 return jsonb_build_object('ok',true,'id',r.id);
end $$;

create function public.community_profile_projects(p_builder_id uuid,p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare v uuid:=private.community_actor(false);r jsonb;
begin
 if (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_cursor';end if;
 if not private.community_profile_visible(p_builder_id,v) then return '[]';end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.published_at desc,x.project_id desc),'[]') into r from
 (select p.project_id,p.builder_id,cp.display_name,p.title,p.summary,p.published_at from private.community_projects p join private.community_profiles cp on cp.builder_id=p.builder_id where p.builder_id=p_builder_id and private.community_project_visible(p.project_id,v) and (p_before is null or (p.published_at,p.project_id)<(p_before,p_before_id)) order by p.published_at desc,p.project_id desc limit private.community_limit(p_limit))x;
 return r;
end $$;
revoke all on function public.community_profile_projects(uuid,timestamptz,uuid,integer) from public,anon,authenticated;
grant execute on function public.community_profile_projects(uuid,timestamptz,uuid,integer) to anon,authenticated;

create function public.community_profile_updates(p_builder_id uuid,p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare v uuid:=private.community_actor(false);r jsonb;
begin
 if (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_cursor';end if;
 if not private.community_profile_visible(p_builder_id,v) then return '[]';end if;
 select coalesce(jsonb_agg(private.community_update_json(x,v) order by x.event_at desc,x.id desc),'[]') into r from
 (select u.* from private.community_updates u where u.builder_id=p_builder_id and u.deleted_at is null and private.community_project_visible(u.project_id,v) and (p_before is null or (u.event_at,u.id)<(p_before,p_before_id))
 order by u.event_at desc,u.id desc limit private.community_limit(p_limit))x;
 return r;
end $$;
revoke all on function public.community_profile_updates(uuid,timestamptz,uuid,integer) from public,anon,authenticated;
grant execute on function public.community_profile_updates(uuid,timestamptz,uuid,integer) to anon,authenticated;

-- Explicitly grant only narrow projections and commands. Direct table access
-- and internal security-definer helpers remain revoked from both roles.
revoke all on function public.community_get_me(),public.community_set_profile(boolean,text,text),public.community_set_project(uuid,boolean,text,text),
 public.community_profiles(text,integer),public.community_projects(text,integer),public.community_profile(uuid),public.community_project(uuid),public.community_feed(text,timestamptz,uuid,integer),public.community_project_updates(uuid,timestamptz,uuid,integer),public.community_follow(text,uuid,boolean),public.community_block(uuid,boolean),
 public.community_write_update(uuid,uuid,text,text,text,timestamptz,uuid),public.community_write_comment(uuid,uuid,uuid,text,uuid),public.community_comments(uuid,uuid,timestamptz,uuid,integer),public.community_remove(text,uuid),public.community_moderate_comment(uuid,boolean),public.community_report(text,uuid,text),public.community_project_reports(uuid,integer),public.community_resolve_report(uuid)
 from public,anon,authenticated;
grant execute on function public.community_get_me(),public.community_profiles(text,integer),public.community_projects(text,integer),public.community_profile(uuid),public.community_project(uuid),public.community_feed(text,timestamptz,uuid,integer),public.community_project_updates(uuid,timestamptz,uuid,integer),public.community_comments(uuid,uuid,timestamptz,uuid,integer) to anon,authenticated;
grant execute on function public.community_set_profile(boolean,text,text),public.community_set_project(uuid,boolean,text,text),public.community_follow(text,uuid,boolean),public.community_block(uuid,boolean),public.community_write_update(uuid,uuid,text,text,text,timestamptz,uuid),public.community_write_comment(uuid,uuid,uuid,text,uuid),public.community_remove(text,uuid),public.community_moderate_comment(uuid,boolean),public.community_report(text,uuid,text),public.community_project_reports(uuid,integer),public.community_resolve_report(uuid) to authenticated;
commit;
