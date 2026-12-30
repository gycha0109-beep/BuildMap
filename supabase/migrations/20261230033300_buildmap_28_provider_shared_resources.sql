-- Per-resource proofs share the existing single V2 credential generation.
begin;
create table private.provider_v2_shared_resources(
 id uuid primary key default gen_random_uuid(),
 target_link_id uuid not null references public.project_links(id) on delete cascade,
 generation_id uuid not null references private.provider_oauth_credentials_v2(id) on delete restrict,
 builder_profile_id uuid not null references public.builder_profiles(id) on delete cascade,
 provider text not null check(provider in ('figma','notion')),
 pointer_fingerprint text not null check(pointer_fingerprint~'^[0-9a-f]{64}$'),
 resource_id text not null,
 resource_type text not null,
 proof text not null check(proof~'^[A-Za-z0-9_-]{43}$'),
 status text not null default 'active' check(status in ('active','disconnected')),
 created_at timestamptz not null default now(),
 disconnected_at timestamptz
);
create unique index provider_v2_shared_one_active on private.provider_v2_shared_resources(target_link_id,provider) where status='active';
create table private.provider_v2_anchor_access(generation_id uuid primary key references private.provider_oauth_credentials_v2(id) on delete cascade,disabled boolean not null default false,updated_at timestamptz not null default now());
alter table private.provider_v2_shared_resources enable row level security;
alter table private.provider_v2_anchor_access enable row level security;
revoke all on private.provider_v2_shared_resources,private.provider_v2_anchor_access from public,anon,authenticated;

create function private.provider_v2_shared_context(p_link uuid,p_provider text) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;g private.provider_oauth_credentials_v2%rowtype;a jsonb;m private.provider_v2_shared_resources%rowtype; h public.integration_bindings%rowtype; n integer; old_workspace text;old_authorizer text;hist jsonb;fp text; disabled boolean;
begin
 c:=private.provider_v2_owned_pointer(p_link,p_provider);
 if c is null or p_provider not in ('figma','notion') then raise exception using errcode='42501',message='not_allowed';end if;
 -- Existing direct and shared links keep their own group even if the owner
 -- has multiple distinct provider identities. Only new link selection is ambiguous.
 select * into g from private.provider_oauth_credentials_v2 where builder_profile_id=(c->>'builder_profile_id')::uuid and project_link_id=p_link and provider=p_provider and status='active';
 if not found then
  select x.* into g from private.provider_oauth_credentials_v2 x join private.provider_v2_shared_resources s on s.generation_id=x.id
  where s.target_link_id=p_link and s.provider=p_provider and s.status='active' and x.builder_profile_id=(c->>'builder_profile_id')::uuid and x.provider=p_provider and x.status='active';
  if not found then
   select count(*) into n from private.provider_oauth_credentials_v2 where builder_profile_id=(c->>'builder_profile_id')::uuid and provider=p_provider and status='active';
   if n=0 then return jsonb_build_object('kind','none');end if;
   if n<>1 then return jsonb_build_object('kind','ambiguous');end if;
   select * into g from private.provider_oauth_credentials_v2 where builder_profile_id=(c->>'builder_profile_id')::uuid and provider=p_provider and status='active';
  end if;
 end if;
 a:=private.provider_v2_binding_context(g.project_link_id,p_provider);
 if a is null or a->>'fingerprint' is distinct from g.legacy_binding_fingerprint then return jsonb_build_object('kind','unavailable');end if;
 select coalesce(x.disabled,false) into disabled from private.provider_v2_anchor_access x where x.generation_id=g.id;
 if p_link=g.project_link_id then return c||jsonb_build_object('kind','anchor','generation_id',g.id,'anchor_link_id',g.project_link_id,'connected',not coalesce(disabled,false),'subject',g.provider_subject,'workspace',g.workspace_id,'authorizer',g.authorizer_user_id);end if;
 -- Historical binding evidence must be exact and unambiguous; do not transfer
 -- an archived account's resource to a different provider subject.
 select count(distinct jsonb_build_array(external_connection_id,external_account_id,external_resource_id,external_resource_type)) into n from public.integration_bindings where project_link_id=p_link and provider=p_provider;
 if n>1 then return jsonb_build_object('kind','history_blocked');end if;
 if n=1 then
  select * into h from public.integration_bindings where project_link_id=p_link and provider=p_provider limit 1;
  if p_provider='figma' and h.external_connection_id is distinct from g.provider_subject then return jsonb_build_object('kind','history_blocked');end if;
  if p_provider='notion' then
   select workspace_id,authorizer_user_id into old_workspace,old_authorizer from private.notion_oauth_credentials where bot_id=h.external_connection_id and created_by_builder_profile_id=g.builder_profile_id;
   if old_workspace is null then select workspace_id,authorizer_user_id into old_workspace,old_authorizer from private.provider_v2_native_bindings where binding_id=h.id;end if;
   if old_workspace is distinct from g.workspace_id or old_authorizer is null or old_authorizer is distinct from g.authorizer_user_id then return jsonb_build_object('kind','history_blocked');end if;
  end if;
  hist:=jsonb_build_array(h.external_connection_id,h.external_account_id,h.external_resource_id,h.external_resource_type);
 end if;
 fp:=encode(sha256(convert_to(jsonb_build_array(c->>'link_id',c->>'project_id',c->>'builder_profile_id',p_provider,c->>'url',hist)::text,'UTF8')),'hex');
 select * into m from private.provider_v2_shared_resources where target_link_id=p_link and provider=p_provider and generation_id=g.id and status='active';
 return c||jsonb_build_object('kind','shared','generation_id',g.id,'anchor_link_id',g.project_link_id,'subject',g.provider_subject,'workspace',g.workspace_id,'authorizer',g.authorizer_user_id,'fingerprint',fp,'expected_resource_id',h.external_resource_id,'expected_resource_type',h.external_resource_type,'connected',m.id is not null and m.pointer_fingerprint=fp,'resource_id',m.resource_id,'resource_type',m.resource_type,'proof',m.proof);
end $$;
revoke all on function private.provider_v2_shared_context(uuid,text) from public,anon,authenticated;
create function public.get_provider_v2_shared_context(p_link uuid,p_provider text) returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$select private.provider_v2_shared_context(p_link,p_provider)$$;
create function public.save_provider_v2_shared_resource(p_link uuid,p_provider text,p_generation uuid,p_fingerprint text,p_resource_id text,p_resource_type text,p_proof text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;old private.provider_v2_shared_resources%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('buildmap-shared-v2:'||p_generation::text,0));
 c:=private.provider_v2_shared_context(p_link,p_provider);
 if c->>'kind'<>'shared' or c->>'generation_id' is distinct from p_generation::text or c->>'fingerprint' is distinct from p_fingerprint then raise exception using errcode='42501',message='shared_identity_changed';end if;
 if c->>'expected_resource_id' is not null and ((p_provider='notion' and replace(c->>'expected_resource_id','-','')<>replace(p_resource_id,'-','')) or (p_provider='figma' and c->>'expected_resource_id'<>p_resource_id) or c->>'expected_resource_type'<>p_resource_type) then raise exception using errcode='22023',message='historical_resource_mismatch';end if;
 if p_provider='figma' and p_resource_type not in ('file','branch') or p_provider='notion' and p_resource_type not in ('page','database') then raise exception using errcode='22023',message='resource_type';end if;
 select * into old from private.provider_v2_shared_resources where target_link_id=p_link and provider=p_provider and status='active';
 if found then
  if old.generation_id=p_generation and old.pointer_fingerprint=p_fingerprint and old.resource_id=p_resource_id and old.resource_type=p_resource_type and old.proof=p_proof then return jsonb_build_object('ok',true);end if;
  raise exception using errcode='23505',message='existing_shared_resource';
 end if;
 insert into private.provider_v2_shared_resources(target_link_id,generation_id,builder_profile_id,provider,pointer_fingerprint,resource_id,resource_type,proof)
 values(p_link,p_generation,(c->>'builder_profile_id')::uuid,p_provider,p_fingerprint,p_resource_id,p_resource_type,p_proof);
 return jsonb_build_object('ok',true);
end $$;

alter function public.retire_provider_oauth_v2(uuid,text,uuid) rename to retire_provider_oauth_v2_original_28;
revoke all on function public.retire_provider_oauth_v2_original_28(uuid,text,uuid) from public,anon,authenticated;
create function public.retire_provider_oauth_v2(p_project_link_id uuid,p_provider text,p_generation_id uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('buildmap-shared-v2:'||p_generation_id::text,0));
 if exists(select 1 from private.provider_v2_shared_resources where generation_id=p_generation_id and status='active') then return jsonb_build_object('ok',false);end if;
 return public.retire_provider_oauth_v2_original_28(p_project_link_id,p_provider,p_generation_id);
end $$;

create function public.disconnect_provider_v2_resource(p_link uuid,p_provider text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;gid uuid; anchor uuid;remain boolean;disabled boolean;
begin
 c:=private.provider_v2_shared_context(p_link,p_provider);
 if c->>'kind' not in ('anchor','shared') or c->>'connected'<>'true' then return jsonb_build_object('ok',false);end if;
 gid:=(c->>'generation_id')::uuid;anchor:=(c->>'anchor_link_id')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('buildmap-shared-v2:'||gid::text,0));
 c:=private.provider_v2_shared_context(p_link,p_provider);
 if c->>'generation_id' is distinct from gid::text or c->>'connected'<>'true' then return jsonb_build_object('ok',false);end if;
 if c->>'kind'='anchor' then insert into private.provider_v2_anchor_access(generation_id,disabled) values(gid,true) on conflict(generation_id) do update set disabled=true,updated_at=now();
 else update private.provider_v2_shared_resources set status='disconnected',disconnected_at=now() where target_link_id=p_link and generation_id=gid and status='active';end if;
 select exists(select 1 from private.provider_v2_shared_resources where generation_id=gid and status='active') into remain;
 select coalesce(a.disabled,false) into disabled from private.provider_v2_anchor_access a where a.generation_id=gid;
 if not remain and coalesce(disabled,false) then return public.retire_provider_oauth_v2_original_28(anchor,p_provider,gid);end if;
 return jsonb_build_object('ok',true);
end $$;
create function public.reconnect_provider_v2_anchor(p_link uuid,p_provider text,p_generation uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('buildmap-shared-v2:'||p_generation::text,0));
 c:=private.provider_v2_shared_context(p_link,p_provider);
 if c->>'kind'<>'anchor' or c->>'generation_id' is distinct from p_generation::text then return jsonb_build_object('ok',false);end if;
 update private.provider_v2_anchor_access set disabled=false,updated_at=now() where generation_id=p_generation;
 return jsonb_build_object('ok',found);
end $$;
revoke all on function public.get_provider_v2_shared_context(uuid,text),public.save_provider_v2_shared_resource(uuid,text,uuid,text,text,text,text),public.disconnect_provider_v2_resource(uuid,text),public.reconnect_provider_v2_anchor(uuid,text,uuid),public.retire_provider_oauth_v2(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.get_provider_v2_shared_context(uuid,text),public.save_provider_v2_shared_resource(uuid,text,uuid,text,text,text,text),public.disconnect_provider_v2_resource(uuid,text),public.reconnect_provider_v2_anchor(uuid,text,uuid),public.retire_provider_oauth_v2(uuid,text,uuid) to authenticated;
commit;
