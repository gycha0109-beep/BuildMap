-- New link V2 lifecycle; legacy rows remain immutable. No existing table data rewritten.
begin;
create table private.provider_v2_native_bindings(
 binding_id uuid primary key references public.integration_bindings(id) on delete cascade,
 project_link_id uuid not null references public.project_links(id) on delete cascade,
 provider text not null check(provider in ('figma','notion','github')),
 workspace_id text,
 authorizer_user_id text,
 created_at timestamptz not null default now()
);
alter table private.provider_v2_native_bindings enable row level security;
revoke all on private.provider_v2_native_bindings from public,anon,authenticated;
create function private.provider_v2_owned_pointer(p_link uuid,p_provider text) returns jsonb
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select jsonb_build_object('link_id',pl.id,'url',pl.url,'builder_profile_id',bp.id,'project_id',p.id)
 from public.project_links pl join public.projects p on p.id=pl.project_id
 join public.builder_profiles bp on bp.id=p.owner_builder_profile_id join public.user_profiles up on up.id=bp.user_profile_id
 where pl.id=p_link and pl.link_type=p_provider and p_provider in ('figma','notion','github') and pl.archived_at is null and p.archived_at is null and up.auth_user_id=auth.uid()
$$;
revoke all on function private.provider_v2_owned_pointer(uuid,text) from public,anon,authenticated;

-- Public binding metadata is needed by the previous V2 context and UI. A new row
-- is distinguishable from a legacy row; a legacy save/disconnect cannot modify it.
create function private.protect_provider_v2_native_binding() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if tg_op='UPDATE' and exists(select 1 from private.provider_v2_native_bindings n where n.binding_id=old.id) and
 (new.project_link_id,new.created_by_builder_profile_id,new.provider,new.external_connection_id,new.external_account_id,new.external_resource_id,new.external_resource_type,new.external_resource_label,new.binding_proof,new.status,new.archived_at)
 is distinct from
 (old.project_link_id,old.created_by_builder_profile_id,old.provider,old.external_connection_id,old.external_account_id,old.external_resource_id,old.external_resource_type,old.external_resource_label,old.binding_proof,old.status,old.archived_at)
 then raise exception using errcode='42501',message='v2_native_binding_immutable';end if;
 return new;
end $$;
create trigger protect_provider_v2_native_binding before update on public.integration_bindings for each row execute function private.protect_provider_v2_native_binding();
revoke all on function private.protect_provider_v2_native_binding() from public,anon,authenticated;

create function public.get_provider_v2_link_kind(p_project_link_id uuid,p_provider text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;b public.integration_bindings%rowtype;
begin
 c:=private.provider_v2_owned_pointer(p_project_link_id,p_provider);
 if c is null then raise exception using errcode='42501',message='not_allowed';end if;
 select * into b from public.integration_bindings where project_link_id=p_project_link_id and provider=p_provider and archived_at is null and status='active';
 if found then
  if p_provider in ('figma','notion') and exists(select 1 from private.provider_oauth_credentials_v2 where builder_profile_id=(c->>'builder_profile_id')::uuid and provider=p_provider and project_link_id<>p_project_link_id and status in ('staged','active')) then return jsonb_build_object('kind','shared_auth_required');end if;
  return jsonb_build_object('kind','existing','binding_id',b.id);
 end if;
 if exists(select 1 from public.integration_bindings where project_link_id=p_project_link_id and provider=p_provider) then return jsonb_build_object('kind','historical_disconnected');end if;
 -- Multiple authorization leases for one OAuth identity are unsafe. Until group
 -- authorization is implemented, don't start another Figma/Notion OAuth exchange.
 if p_provider in ('figma','notion') and exists(select 1 from private.provider_oauth_credentials_v2 where builder_profile_id=(c->>'builder_profile_id')::uuid and provider=p_provider and status in ('staged','active')) then return jsonb_build_object('kind','shared_auth_required');end if;
 return jsonb_build_object('kind','new','url',c->>'url');
end $$;

create function public.create_provider_v2_native_binding(p_link uuid,p_provider text,p_pointer_url text,p_subject text,p_account text,p_authorizer text,p_resource_id text,p_resource_type text,p_resource_label text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;k jsonb;id uuid:=gen_random_uuid();
begin
 perform pg_advisory_xact_lock(hashtextextended('buildmap-native-v2:'||p_link::text,0));
 c:=private.provider_v2_owned_pointer(p_link,p_provider);
 if c is null or c->>'url' is distinct from p_pointer_url then raise exception using errcode='42501',message='not_allowed';end if;
 perform pg_advisory_xact_lock(hashtextextended('buildmap-native-owner-v2:'||(c->>'builder_profile_id')||':'||p_provider,0));
 k:=public.get_provider_v2_link_kind(p_link,p_provider);
 if k->>'kind'<>'new' then raise exception using errcode='22023',message='not_new';end if;
 if coalesce(p_subject,'')='' or coalesce(p_resource_id,'')='' or coalesce(p_resource_label,'')='' then raise exception using errcode='22023',message='missing_identity';end if;
 if p_provider='figma' and (p_account is not null or p_authorizer is not null or p_resource_type not in ('file','branch')) or
 p_provider='notion' and (coalesce(p_account,'')='' or coalesce(p_authorizer,'')='' or p_resource_type not in ('page','database')) or
 p_provider='github' and (coalesce(p_account,'')='' or p_authorizer is not null or p_resource_type<>'repository') then raise exception using errcode='22023',message='bad_identity';end if;
 insert into public.integration_bindings(id,project_link_id,created_by_builder_profile_id,provider,external_connection_id,external_account_id,external_resource_id,external_resource_type,external_resource_label,binding_proof,status)
 values(id,p_link,(c->>'builder_profile_id')::uuid,p_provider,p_subject,p_account,p_resource_id,p_resource_type,left(p_resource_label,255),'v2-native.'||gen_random_uuid()::text,'active');
 insert into private.provider_v2_native_bindings(binding_id,project_link_id,provider,workspace_id,authorizer_user_id) values(id,p_link,p_provider,case when p_provider='notion' then p_account end,p_authorizer);
 return jsonb_build_object('ok',true,'binding_id',id);
end $$;

-- Preserve historical continuity function unchanged under a private name;
-- native rows use their own original verified identity rather than v1 ciphertext.
alter function public.get_provider_v2_continuity(uuid,text) rename to provider_v2_legacy_continuity_25;
revoke all on function public.provider_v2_legacy_continuity_25(uuid,text) from public,anon,authenticated;
create function public.get_provider_v2_continuity(p_project_link_id uuid,p_provider text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;n private.provider_v2_native_bindings%rowtype;
begin
 c:=private.provider_v2_binding_context(p_project_link_id,p_provider);
 if c is null then raise exception using errcode='42501',message='not_allowed';end if;
 select * into n from private.provider_v2_native_bindings where binding_id=(c->>'binding_id')::uuid;
 if not found then return public.provider_v2_legacy_continuity_25(p_project_link_id,p_provider);end if;
 return c||jsonb_build_object('workspace_id',n.workspace_id,'authorizer_user_id',n.authorizer_user_id);
end $$;
revoke all on function public.get_provider_v2_continuity(uuid,text),public.get_provider_v2_link_kind(uuid,text),public.create_provider_v2_native_binding(uuid,text,text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.get_provider_v2_continuity(uuid,text),public.get_provider_v2_link_kind(uuid,text),public.create_provider_v2_native_binding(uuid,text,text,text,text,text,text,text,text) to authenticated;
commit;
