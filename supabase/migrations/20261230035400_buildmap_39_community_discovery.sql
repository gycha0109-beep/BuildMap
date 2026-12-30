-- Additive public discovery and owner-only read-later; no inference from private records.
begin;
create table private.community_project_technologies(
 project_id uuid not null references private.community_projects(project_id) on delete cascade,
 technology text not null check(char_length(technology) between 1 and 40 and technology=lower(btrim(technology)) and technology ~ '^[[:alnum:].][[:alnum:] .+#/_-]*$' and technology ~ '[[:alnum:]]'),
 primary key(project_id,technology)
);
create index community_technology_project on private.community_project_technologies(technology,project_id);
create table private.community_saved_items(
 id uuid primary key default gen_random_uuid(),
 builder_id uuid not null references public.builder_profiles(id) on delete cascade,
 project_id uuid not null references private.community_projects(project_id) on delete cascade,
 update_id uuid,
 saved_at timestamptz not null default now(),
 foreign key(update_id,project_id) references private.community_updates(id,project_id) on delete cascade
);
create unique index community_save_project_unique on private.community_saved_items(builder_id,project_id) where update_id is null;
create unique index community_save_update_unique on private.community_saved_items(builder_id,update_id) where update_id is not null;
create index community_saved_actor_cursor on private.community_saved_items(builder_id,saved_at desc,id desc);
create table private.community_discovery_actions(
 id bigint generated always as identity primary key,
 builder_id uuid not null references public.builder_profiles(id) on delete cascade,
 created_at timestamptz not null default now()
);
create index community_discovery_actions_actor on private.community_discovery_actions(builder_id,created_at desc);
create index community_stage_timeline on private.community_updates(project_id,event_at desc,id desc) where stage is not null and deleted_at is null and moderation_hidden_at is null;
alter table private.community_project_technologies enable row level security;
alter table private.community_saved_items enable row level security;
alter table private.community_discovery_actions enable row level security;
revoke all on private.community_project_technologies,private.community_saved_items,private.community_discovery_actions from public,anon,authenticated;
revoke all on sequence private.community_discovery_actions_id_seq from public,anon,authenticated;
-- Every RPC uses the existing identity/visibility functions, including service moderation.
create function private.community_discovery_rate(b uuid) returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('community-discovery:'||b::text,0));
 if (select count(*) from private.community_discovery_actions where builder_id=b and created_at>=now()-interval '10 minutes')>=50
 or (select count(*) from private.community_discovery_actions where builder_id=b and created_at>=now()-interval '24 hours')>=200
 then raise exception using errcode='P0001',message='community_social_rate_limit';end if;
 delete from private.community_discovery_actions where builder_id=b and created_at<now()-interval '2 days';
 insert into private.community_discovery_actions(builder_id) values(b);
end $$;
create function private.community_technology_json(p uuid) returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select coalesce(jsonb_agg(t.technology order by t.technology),'[]'::jsonb) from private.community_project_technologies t where t.project_id=p
$$;
create function private.community_latest_public_stage(p uuid,v uuid) returns text language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select u.stage from private.community_updates u where u.project_id=p and u.stage is not null and u.deleted_at is null and u.moderation_hidden_at is null and private.community_update_visible(u.id,v) order by u.event_at desc,u.id desc limit 1
$$;
revoke all on function private.community_discovery_rate(uuid),private.community_technology_json(uuid),private.community_latest_public_stage(uuid,uuid) from public,anon,authenticated;
create function public.community_project_technologies(p_project_id uuid) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(false);
begin
 if p_project_id is null then raise exception using errcode='22023',message='community_invalid_project';end if;
 if not private.community_project_owner(p_project_id,b) and not private.community_project_visible(p_project_id,b) then return null;end if;
 return jsonb_build_object('project_id',p_project_id,'technologies',private.community_technology_json(p_project_id));
end $$;
create function public.community_set_project_technologies(p_project_id uuid,p_technologies text[]) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);tags text[];prior text[];
begin
 if p_project_id is null or p_technologies is null or coalesce(array_ndims(p_technologies),1)<>1 or cardinality(p_technologies)>10
 or exists(select 1 from unnest(p_technologies) as t(x) where x is null or char_length(btrim(x)) not between 1 and 40 or btrim(x) !~ '^[[:alnum:].][[:alnum:] .+#/_-]*$' or btrim(x) !~ '[[:alnum:]]')
 then raise exception using errcode='22023',message='community_invalid_technologies';end if;
 if not private.community_project_owner(p_project_id,b) or not private.community_project_visible(p_project_id,b) then raise exception using errcode='42501',message='community_project_owner_required';end if;
 perform pg_advisory_xact_lock(hashtextextended('community-discovery:'||b::text,0));
 perform 1 from public.projects where id=p_project_id for share;
 perform 1 from private.community_projects where project_id=p_project_id for share;
 if not private.community_project_owner(p_project_id,b) or not private.community_project_visible(p_project_id,b) then raise exception using errcode='42501',message='community_project_owner_required';end if;
 select coalesce(array_agg(distinct lower(btrim(x)) order by lower(btrim(x))),'{}'::text[]) into tags from unnest(p_technologies) t(x);
 select coalesce(array_agg(t.technology order by t.technology),'{}'::text[]) into prior from private.community_project_technologies t where t.project_id=p_project_id;
 if tags is distinct from prior then
  perform private.community_discovery_rate(b);
  delete from private.community_project_technologies where project_id=p_project_id;
  insert into private.community_project_technologies(project_id,technology) select p_project_id,x from unnest(tags) t(x);
 end if;
 return jsonb_build_object('ok',true,'project_id',p_project_id,'technologies',to_jsonb(tags));
end $$;
create function public.community_discover_projects(p_query text default '',p_technology text default '',p_stage text default '',p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare v uuid:=private.community_actor(false);q text:=lower(btrim(coalesce(p_query,'')));tech text:=lower(btrim(coalesce(p_technology,'')));st text:=lower(btrim(coalesce(p_stage,'')));r jsonb;
begin
 if char_length(q)>100 or char_length(tech)>40 or tech<>'' and (tech !~ '^[[:alnum:].][[:alnum:] .+#/_-]*$' or tech !~ '[[:alnum:]]') or st not in ('','idea','building','testing','beta','operating','paused','ended') or (p_before is null)<>(p_before_id is null)
 then raise exception using errcode='22023',message='community_invalid_discovery_filter';end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.published_at desc,x.project_id desc),'[]'::jsonb) into r from (
  select p.project_id,p.builder_id,cp.display_name,p.title,p.summary,p.published_at,
   private.community_technology_json(p.project_id) technologies,s.stage,
   exists(select 1 from private.community_saved_items z where z.builder_id=v and z.project_id=p.project_id and z.update_id is null) saved_by_me
  from private.community_projects p join private.community_profiles cp on cp.builder_id=p.builder_id
  cross join lateral (select private.community_latest_public_stage(p.project_id,v) stage) s
  where private.community_project_visible(p.project_id,v)
  and (q='' or strpos(lower(p.title||' '||p.summary),q)>0 or exists(select 1 from private.community_project_technologies t where t.project_id=p.project_id and strpos(t.technology,q)>0))
  and (tech='' or exists(select 1 from private.community_project_technologies t where t.project_id=p.project_id and t.technology=tech))
  and (st='' or s.stage=st)
  and (p_before is null or (p.published_at,p.project_id)<(p_before,p_before_id))
  order by p.published_at desc,p.project_id desc limit private.community_limit(p_limit)
 )x;
 return r;
end $$;
create function public.community_save(p_kind text,p_target_id uuid,p_saved boolean) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);p uuid;target_owner uuid;old_id uuid;
begin
 if p_kind is null or p_kind not in ('project','update') or p_target_id is null or p_saved is null then raise exception using errcode='22023',message='community_invalid_save';end if;
 perform pg_advisory_xact_lock(hashtextextended('community-discovery:'||b::text,0));
 select z.id into old_id from private.community_saved_items z where z.builder_id=b and
   (p_kind='project' and z.project_id=p_target_id and z.update_id is null or p_kind='update' and z.update_id=p_target_id);
 if not p_saved then
  if old_id is not null then perform private.community_discovery_rate(b);delete from private.community_saved_items where id=old_id and builder_id=b;end if;
  return jsonb_build_object('ok',true,'saved',false);
 end if;
 if p_kind='project' then
  select project_id,builder_id into p,target_owner from private.community_projects where project_id=p_target_id;
 else
  select project_id,builder_id into p,target_owner from private.community_updates where id=p_target_id;
 end if;
 if p is null or not private.community_project_visible(p,b) or (p_kind='update' and not private.community_update_visible(p_target_id,b)) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 -- Same pair lock as block and share lock on public state used by other community mutations.
 perform pg_advisory_xact_lock(hashtextextended('community-pair:'||least(b,target_owner)::text||':'||greatest(b,target_owner)::text,0));
 perform 1 from public.projects where id=p for share;
 perform 1 from private.community_projects where project_id=p for share;
 if p_kind='update' then perform 1 from private.community_updates where id=p_target_id for share;end if;
 if not private.community_project_visible(p,b) or (p_kind='update' and not private.community_update_visible(p_target_id,b)) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 if old_id is not null then return jsonb_build_object('ok',true,'saved',true);end if;
 if (select count(*) from private.community_saved_items where builder_id=b)>=500 then
  -- At capacity reclaim unavailable rows only; never evict a currently visible save.
  delete from private.community_saved_items z where z.builder_id=b and
   (not private.community_project_visible(z.project_id,b) or z.update_id is not null and not private.community_update_visible(z.update_id,b));
  if (select count(*) from private.community_saved_items where builder_id=b)>=500 then raise exception using errcode='P0001',message='community_saved_limit';end if;
 end if;
 perform private.community_discovery_rate(b);
 insert into private.community_saved_items(builder_id,project_id,update_id) values(b,p,case when p_kind='update' then p_target_id else null end);
 return jsonb_build_object('ok',true,'saved',true);
end $$;
create function public.community_saved_ids() returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);
begin
 return jsonb_build_object(
  'projects',coalesce((select jsonb_agg(z.project_id order by z.saved_at desc,z.id desc) from private.community_saved_items z where z.builder_id=b and z.update_id is null and private.community_project_visible(z.project_id,b)),'[]'::jsonb),
  'updates',coalesce((select jsonb_agg(z.update_id order by z.saved_at desc,z.id desc) from private.community_saved_items z where z.builder_id=b and z.update_id is not null and private.community_update_visible(z.update_id,b)),'[]'::jsonb)
 );
end $$;
create function public.community_saved(p_kind text default '',p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);k text:=coalesce(p_kind,'');r jsonb;
begin
 if k not in ('','project','update') or (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_saved_filter';end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.saved_at desc,x.id desc),'[]'::jsonb) into r from (
  select z.id,case when z.update_id is null then 'project' else 'update' end kind,coalesce(z.update_id,z.project_id) target_id,z.saved_at,
   p.project_id,p.builder_id,p.title,cp.display_name,p.summary,private.community_technology_json(p.project_id) technologies,
   case when z.update_id is null then private.community_latest_public_stage(p.project_id,b) else u.stage end stage,
   u.body,u.event_at,u.update_type
  from private.community_saved_items z join private.community_projects p on p.project_id=z.project_id
  join private.community_profiles cp on cp.builder_id=p.builder_id left join private.community_updates u on u.id=z.update_id
  where z.builder_id=b and private.community_project_visible(z.project_id,b)
  and (z.update_id is null or private.community_update_visible(z.update_id,b))
  and (k='' or k='project' and z.update_id is null or k='update' and z.update_id is not null)
  and (p_before is null or (z.saved_at,z.id)<(p_before,p_before_id))
  order by z.saved_at desc,z.id desc limit private.community_limit(p_limit)
 )x;
 return r;
end $$;
revoke all on function public.community_project_technologies(uuid),public.community_set_project_technologies(uuid,text[]),public.community_discover_projects(text,text,text,timestamptz,uuid,integer),public.community_save(text,uuid,boolean),public.community_saved_ids(),public.community_saved(text,timestamptz,uuid,integer) from public,anon,authenticated;
grant execute on function public.community_project_technologies(uuid),public.community_discover_projects(text,text,text,timestamptz,uuid,integer) to anon,authenticated;
grant execute on function public.community_set_project_technologies(uuid,text[]),public.community_save(text,uuid,boolean),public.community_saved_ids(),public.community_saved(text,timestamptz,uuid,integer) to authenticated;
-- Exact deep links to older visible records, rather than silently opening the latest timeline.
create function public.community_update_detail(p_update_id uuid,p_project_id uuid) returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select private.community_update_json(u,private.community_actor(false)) from private.community_updates u
 where u.id=p_update_id and u.project_id=p_project_id and private.community_update_visible(u.id,private.community_actor(false))
$$;
revoke all on function public.community_update_detail(uuid,uuid) from public,anon,authenticated;
grant execute on function public.community_update_detail(uuid,uuid) to anon,authenticated;
commit;
