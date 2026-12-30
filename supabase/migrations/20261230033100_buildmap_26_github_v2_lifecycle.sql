begin;
create table private.github_v2_binding_events(id bigint generated always as identity primary key,binding_id uuid not null references public.integration_bindings(id) on delete cascade,status text not null check(status in ('active','disconnected')),created_at timestamptz not null default now());
alter table private.github_v2_binding_events enable row level security;
revoke all on private.github_v2_binding_events from public,anon,authenticated;
alter function public.get_github_binding_v2(uuid) rename to get_github_binding_v2_original_26;
alter function public.save_github_binding_v2(uuid,text,text,text) rename to save_github_binding_v2_original_26;
revoke all on function public.get_github_binding_v2_original_26(uuid),public.save_github_binding_v2_original_26(uuid,text,text,text) from public,anon,authenticated;
create function public.get_github_binding_v2(p_project_link_id uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;s text;
begin
 c:=public.get_github_binding_v2_original_26(p_project_link_id);
 select status into s from private.github_v2_binding_events where binding_id=(c->>'binding_id')::uuid order by id desc limit 1;
 if s='disconnected' then return c||jsonb_build_object('proof',null,'status','disconnected');end if;
 return c||jsonb_build_object('status',case when c->>'proof' is null then 'pending' else 'active' end);
end $$;
create function public.save_github_binding_v2(p_project_link_id uuid,p_expected_fingerprint text,p_app_id text,p_proof text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;r jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('buildmap-github-v2:'||p_project_link_id::text,0));
 r:=public.save_github_binding_v2_original_26(p_project_link_id,p_expected_fingerprint,p_app_id,p_proof);
 c:=public.get_github_binding_v2_original_26(p_project_link_id);
 insert into private.github_v2_binding_events(binding_id,status) values((c->>'binding_id')::uuid,'active');
 return r;
end $$;
create function public.disconnect_github_binding_v2(p_project_link_id uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('buildmap-github-v2:'||p_project_link_id::text,0));
 c:=public.get_github_binding_v2(p_project_link_id);
 if c->>'status'<>'active' then return jsonb_build_object('ok',false);end if;
 insert into private.github_v2_binding_events(binding_id,status) values((c->>'binding_id')::uuid,'disconnected');
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.get_github_binding_v2(uuid),public.save_github_binding_v2(uuid,text,text,text),public.disconnect_github_binding_v2(uuid) from public,anon,authenticated;
grant execute on function public.get_github_binding_v2(uuid),public.save_github_binding_v2(uuid,text,text,text),public.disconnect_github_binding_v2(uuid) to authenticated;
commit;
