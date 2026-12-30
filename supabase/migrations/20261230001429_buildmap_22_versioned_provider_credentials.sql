-- Additive Cloudflare reauthorization storage. Existing provider bindings,
-- credential rows, old RPCs, source references and approved records are untouched.
begin;
create table private.provider_oauth_credentials_v2 (
 id uuid primary key,
 binding_id uuid not null references public.integration_bindings(id) on delete cascade,
 project_link_id uuid not null references public.project_links(id) on delete cascade,
 builder_profile_id uuid not null references public.builder_profiles(id) on delete cascade,
 provider text not null check(provider in ('figma','notion')),
 legacy_binding_fingerprint text not null check(legacy_binding_fingerprint ~ '^[a-f0-9]{64}$'),
 provider_subject text not null check(char_length(provider_subject) between 1 and 255),
 workspace_id text check(workspace_id is null or char_length(workspace_id) between 1 and 255),
 authorizer_user_id text check(authorizer_user_id is null or char_length(authorizer_user_id) between 1 and 255),
 resource_id text not null check(char_length(resource_id) between 1 and 255),
 resource_type text not null check(char_length(resource_type) between 1 and 80),
 binding_proof text not null check(binding_proof ~ '^[A-Za-z0-9_-]{43}$'),
 activation_proof text check(activation_proof is null or activation_proof ~ '^[A-Za-z0-9_-]{43}$'),
 access_token_ciphertext text check(access_token_ciphertext is null or (char_length(access_token_ciphertext) between 16 and 8192 and access_token_ciphertext ~ '^v2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$')),
 refresh_token_ciphertext text check(refresh_token_ciphertext is null or (char_length(refresh_token_ciphertext) between 16 and 8192 and refresh_token_ciphertext ~ '^v2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$')),
 encryption_key_version smallint not null default 2 check(encryption_key_version=2),
 credential_version bigint not null default 1 check(credential_version>0),
 access_token_expires_at timestamptz,
 status text not null default 'staged' check(status in ('staged','active','abandoned','disconnected')),
 refresh_lock_id uuid,
 refresh_lock_expires_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 activated_at timestamptz,
 check((provider='figma' and workspace_id is null and authorizer_user_id is null) or
       (provider='notion' and workspace_id is not null and authorizer_user_id is not null)),
 check((status in ('staged','active') and access_token_ciphertext is not null and refresh_token_ciphertext is not null and (provider<>'figma' or access_token_expires_at is not null)) or
       (status in ('abandoned','disconnected') and access_token_ciphertext is null and refresh_token_ciphertext is null and access_token_expires_at is null)),
 check(status<>'active' or (activation_proof is not null and activated_at is not null)),
 check((refresh_lock_id is null)=(refresh_lock_expires_at is null))
);
create unique index provider_v2_single_stage on private.provider_oauth_credentials_v2(binding_id) where status='staged';
create unique index provider_v2_single_active on private.provider_oauth_credentials_v2(binding_id) where status='active';
-- A shared provider authorization must not acquire independent refresh leases.
-- Initial cutover supports the verified one-active-binding/provider layout.
create unique index provider_v2_authorization_guard on private.provider_oauth_credentials_v2(provider,builder_profile_id,provider_subject) where status in ('staged','active');
create unique index provider_v2_notion_bot_guard on private.provider_oauth_credentials_v2(provider_subject) where provider='notion' and status in ('staged','active');
alter table private.provider_oauth_credentials_v2 enable row level security;
revoke all on private.provider_oauth_credentials_v2 from public,anon,authenticated;

-- Resolve the current owner and binding WITHOUT importing old ciphertext.
create function private.provider_v2_binding_context(p_link uuid,p_provider text) returns jsonb
language sql stable set search_path=pg_catalog,pg_temp as $$
 select jsonb_build_object('binding_id',b.id,'project_link_id',pl.id,'builder_profile_id',b.created_by_builder_profile_id,
  'provider',b.provider,'legacy_subject',b.external_connection_id,'legacy_account',b.external_account_id,
  'resource_id',b.external_resource_id,'resource_type',b.external_resource_type,'url',pl.url,
  'fingerprint',encode(sha256(convert_to(jsonb_build_array(b.id,pl.id,p.id,b.created_by_builder_profile_id,b.provider,b.external_connection_id,b.external_account_id,b.external_resource_id,b.external_resource_type,b.binding_proof,pl.url)::text,'UTF8')),'hex'))
 from public.integration_bindings b join public.project_links pl on pl.id=b.project_link_id
 join public.projects p on p.id=pl.project_id
 join public.builder_profiles bp on bp.id=p.owner_builder_profile_id
 join public.user_profiles up on up.id=bp.user_profile_id
 where pl.id=p_link and p_provider in ('figma','notion') and pl.link_type=p_provider and b.provider=p_provider
 and p.archived_at is null and pl.archived_at is null and b.archived_at is null and b.status='active'
 and b.created_by_builder_profile_id=bp.id and up.auth_user_id=auth.uid()
$$;
revoke all on function private.provider_v2_binding_context(uuid,text) from public,anon,authenticated;

create function public.get_provider_v2_continuity(p_project_link_id uuid,p_provider text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb; old_workspace text; old_authorizer text; matches integer;
begin
 c:=private.provider_v2_binding_context(p_project_link_id,p_provider);
 if c is null then raise exception using errcode='42501',message='not_allowed'; end if;
 if p_provider='figma' then
  if not exists(select from private.figma_oauth_credentials f where f.created_by_builder_profile_id=(c->>'builder_profile_id')::uuid and f.figma_user_id=c->>'legacy_subject' and f.status='active') then raise exception using errcode='22023',message='legacy_identity_unavailable'; end if;
 else
  select n.workspace_id,n.authorizer_user_id into old_workspace,old_authorizer from private.notion_oauth_credentials n
  where n.created_by_builder_profile_id=(c->>'builder_profile_id')::uuid and n.bot_id=c->>'legacy_subject' and n.status='active';
  if old_workspace is null or old_authorizer is null or old_authorizer='' or old_workspace is distinct from c->>'legacy_account' then raise exception using errcode='22023',message='legacy_identity_unavailable'; end if;
 end if;
 select count(*) into matches from public.integration_bindings b
 join public.project_links pl on pl.id=b.project_link_id join public.projects p on p.id=pl.project_id
 where b.provider=p_provider and b.external_connection_id=c->>'legacy_subject' and b.created_by_builder_profile_id=(c->>'builder_profile_id')::uuid
 and b.status='active' and b.archived_at is null and pl.archived_at is null and p.archived_at is null;
 if matches<>1 then raise exception using errcode='22023',message='shared_authorization_requires_group_verification'; end if;
 return c||jsonb_build_object('workspace_id',old_workspace,'authorizer_user_id',old_authorizer);
end $$;

create function public.stage_provider_oauth_v2(
 p_generation_id uuid,p_project_link_id uuid,p_provider text,p_expected_fingerprint text,
 p_provider_subject text,p_workspace_id text,p_authorizer_user_id text,p_resource_id text,p_resource_type text,
 p_binding_proof text,p_access_token_ciphertext text,p_refresh_token_ciphertext text,p_access_token_expires_at timestamptz
) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb; prior private.provider_oauth_credentials_v2%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('buildmap-provider-v2:'||p_project_link_id::text||':'||p_provider,0));
 c:=public.get_provider_v2_continuity(p_project_link_id,p_provider);
 perform 1 from public.integration_bindings where id=(c->>'binding_id')::uuid for update;
 c:=public.get_provider_v2_continuity(p_project_link_id,p_provider);
 if p_expected_fingerprint is distinct from c->>'fingerprint' or p_resource_id is distinct from c->>'resource_id' or p_resource_type is distinct from c->>'resource_type' then raise exception using errcode='40001',message='binding_changed'; end if;
 if p_provider='figma' then
  if p_provider_subject is distinct from c->>'legacy_subject' or p_workspace_id is not null or p_authorizer_user_id is not null or p_access_token_expires_at is null or p_access_token_expires_at<=now() then raise exception using errcode='22023',message='provider_identity_mismatch'; end if;
 else
  if p_workspace_id is distinct from c->>'workspace_id' or p_authorizer_user_id is distinct from c->>'authorizer_user_id' or coalesce(p_provider_subject,'')='' or p_access_token_expires_at is not null then raise exception using errcode='22023',message='provider_identity_mismatch'; end if;
  if exists(select from private.notion_oauth_credentials n where n.bot_id=p_provider_subject and n.created_by_builder_profile_id<>(c->>'builder_profile_id')::uuid)
    or exists(select from private.provider_oauth_credentials_v2 x where x.provider='notion' and x.provider_subject=p_provider_subject and x.builder_profile_id<>(c->>'builder_profile_id')::uuid and x.status in ('staged','active')) then raise exception using errcode='42501',message='not_allowed'; end if;
 end if;
 select * into prior from private.provider_oauth_credentials_v2 where id=p_generation_id;
 if found then
  if prior.binding_id=(c->>'binding_id')::uuid and prior.builder_profile_id=(c->>'builder_profile_id')::uuid
   and prior.status='staged' and prior.legacy_binding_fingerprint=p_expected_fingerprint and prior.provider_subject=p_provider_subject
   and prior.binding_proof=p_binding_proof and prior.access_token_ciphertext=p_access_token_ciphertext and prior.refresh_token_ciphertext=p_refresh_token_ciphertext
   and prior.access_token_expires_at is not distinct from p_access_token_expires_at then return jsonb_build_object('ok',true,'generation_id',prior.id,'status','staged'); end if;
  raise exception using errcode='23505',message='generation_conflict';
 end if;
 if exists(select from private.provider_oauth_credentials_v2 where binding_id=(c->>'binding_id')::uuid and status in ('staged','active')) then raise exception using errcode='23505',message='existing_v2_generation'; end if;
 insert into private.provider_oauth_credentials_v2(id,binding_id,project_link_id,builder_profile_id,provider,legacy_binding_fingerprint,provider_subject,workspace_id,authorizer_user_id,resource_id,resource_type,binding_proof,access_token_ciphertext,refresh_token_ciphertext,access_token_expires_at)
 values(p_generation_id,(c->>'binding_id')::uuid,p_project_link_id,(c->>'builder_profile_id')::uuid,p_provider,p_expected_fingerprint,p_provider_subject,p_workspace_id,p_authorizer_user_id,p_resource_id,p_resource_type,p_binding_proof,p_access_token_ciphertext,p_refresh_token_ciphertext,p_access_token_expires_at);
 return jsonb_build_object('ok',true,'generation_id',p_generation_id,'status','staged');
end $$;

-- Used by the authenticated server reader. Ciphertext stays sealed; the application
-- must verify both its binding and activation HMACs before any provider use.
create function public.get_provider_oauth_v2(p_project_link_id uuid,p_provider text,p_generation_id uuid,p_mode text default 'active') returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb; r private.provider_oauth_credentials_v2%rowtype;
begin
 c:=private.provider_v2_binding_context(p_project_link_id,p_provider);
 if c is null then raise exception using errcode='42501',message='not_allowed'; end if;
 if p_mode not in ('staged','active') or (p_mode='staged' and p_generation_id is null) then raise exception using errcode='22023',message='invalid_mode'; end if;
 select * into r from private.provider_oauth_credentials_v2 where binding_id=(c->>'binding_id')::uuid and builder_profile_id=(c->>'builder_profile_id')::uuid
 and legacy_binding_fingerprint=c->>'fingerprint' and status=p_mode and (p_generation_id is null or id=p_generation_id);
 if not found then return jsonb_build_object('ok',false); end if;
 return jsonb_build_object('ok',true,'generation_id',r.id,'binding_id',r.binding_id,'project_link_id',r.project_link_id,'builder_profile_id',r.builder_profile_id,
 'provider',r.provider,'fingerprint',r.legacy_binding_fingerprint,'provider_subject',r.provider_subject,'workspace_id',r.workspace_id,'authorizer_user_id',r.authorizer_user_id,
 'resource_id',r.resource_id,'resource_type',r.resource_type,'url',c->>'url','status',r.status,'binding_proof',r.binding_proof,'activation_proof',r.activation_proof,
 'access_token_ciphertext',r.access_token_ciphertext,'refresh_token_ciphertext',r.refresh_token_ciphertext,'access_token_expires_at',r.access_token_expires_at,
 'encryption_key_version',r.encryption_key_version,'credential_version',r.credential_version,'created_at',r.created_at);
end $$;

create function public.activate_provider_oauth_v2(p_project_link_id uuid,p_provider text,p_generation_id uuid,p_expected_fingerprint text,p_activation_proof text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb; r private.provider_oauth_credentials_v2%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('buildmap-provider-v2:'||p_project_link_id::text||':'||p_provider,0));
 c:=public.get_provider_v2_continuity(p_project_link_id,p_provider);
 perform 1 from public.integration_bindings where id=(c->>'binding_id')::uuid for update;
 c:=public.get_provider_v2_continuity(p_project_link_id,p_provider);
 if p_expected_fingerprint is distinct from c->>'fingerprint' then raise exception using errcode='40001',message='binding_changed'; end if;
 select * into r from private.provider_oauth_credentials_v2 where id=p_generation_id and binding_id=(c->>'binding_id')::uuid and legacy_binding_fingerprint=p_expected_fingerprint for update;
 if not found then raise exception using errcode='42501',message='not_allowed'; end if;
 if r.status='active' and r.activation_proof=p_activation_proof then return jsonb_build_object('ok',true,'generation_id',r.id,'status','active'); end if;
 if r.status<>'staged' or r.created_at<now()-interval '30 minutes' or coalesce(p_activation_proof,'') !~ '^[A-Za-z0-9_-]{43}$' then raise exception using errcode='22023',message='stage_expired_or_invalid'; end if;
 update private.provider_oauth_credentials_v2 set status='active',activation_proof=p_activation_proof,activated_at=now(),updated_at=now() where id=r.id;
 return jsonb_build_object('ok',true,'generation_id',r.id,'status','active');
end $$;

create function public.claim_provider_oauth_v2_refresh(p_project_link_id uuid,p_provider text,p_generation_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb; lock_id uuid:=gen_random_uuid();
begin
 c:=private.provider_v2_binding_context(p_project_link_id,p_provider);
 if c is null then raise exception using errcode='42501',message='not_allowed'; end if;
 update private.provider_oauth_credentials_v2 set refresh_lock_id=lock_id,refresh_lock_expires_at=now()+interval '60 seconds',updated_at=now()
 where id=p_generation_id and binding_id=(c->>'binding_id')::uuid and legacy_binding_fingerprint=c->>'fingerprint' and status='active'
 and (refresh_lock_id is null or refresh_lock_expires_at<now());
 if not found then return jsonb_build_object('ok',false); end if;
 return public.get_provider_oauth_v2(p_project_link_id,p_provider,p_generation_id,'active')||jsonb_build_object('lock_id',lock_id);
end $$;
create function public.complete_provider_oauth_v2_refresh(p_project_link_id uuid,p_provider text,p_generation_id uuid,p_lock_id uuid,p_expected_version bigint,p_access_token_ciphertext text,p_refresh_token_ciphertext text,p_access_token_expires_at timestamptz) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;
begin
 c:=private.provider_v2_binding_context(p_project_link_id,p_provider);
 if c is null then raise exception using errcode='42501',message='not_allowed'; end if;
 if (p_provider='figma' and (p_access_token_expires_at is null or p_access_token_expires_at<=now())) or (p_provider='notion' and p_access_token_expires_at is not null) then raise exception using errcode='22023',message='invalid_expiry'; end if;
 update private.provider_oauth_credentials_v2 set access_token_ciphertext=p_access_token_ciphertext,refresh_token_ciphertext=p_refresh_token_ciphertext,
 access_token_expires_at=p_access_token_expires_at,credential_version=credential_version+1,refresh_lock_id=null,refresh_lock_expires_at=null,updated_at=now()
 where id=p_generation_id and binding_id=(c->>'binding_id')::uuid and legacy_binding_fingerprint=c->>'fingerprint' and status='active'
 and refresh_lock_id=p_lock_id and refresh_lock_expires_at>=now() and credential_version=p_expected_version;
 return jsonb_build_object('ok',found);
end $$;
create function public.release_provider_oauth_v2_refresh(p_project_link_id uuid,p_provider text,p_generation_id uuid,p_lock_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;
begin
 c:=private.provider_v2_binding_context(p_project_link_id,p_provider);
 if c is null then raise exception using errcode='42501',message='not_allowed'; end if;
 update private.provider_oauth_credentials_v2 set refresh_lock_id=null,refresh_lock_expires_at=null,updated_at=now()
 where id=p_generation_id and binding_id=(c->>'binding_id')::uuid and legacy_binding_fingerprint=c->>'fingerprint' and status='active' and refresh_lock_id=p_lock_id;
 return jsonb_build_object('ok',found);
end $$;

-- Explicit local retirement; does NOT revoke or mutate legacy provider credentials.
-- The user must separately decide provider revocation during a cutover rollback.
create function public.retire_provider_oauth_v2(p_project_link_id uuid,p_provider text,p_generation_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;
begin
 c:=private.provider_v2_binding_context(p_project_link_id,p_provider);
 if c is null then raise exception using errcode='42501',message='not_allowed'; end if;
 update private.provider_oauth_credentials_v2 set status=case when status='staged' then 'abandoned' else 'disconnected' end,
 access_token_ciphertext=null,refresh_token_ciphertext=null,access_token_expires_at=null,credential_version=credential_version+1,refresh_lock_id=null,refresh_lock_expires_at=null,updated_at=now()
 where id=p_generation_id and binding_id=(c->>'binding_id')::uuid and builder_profile_id=(c->>'builder_profile_id')::uuid and status in ('staged','active');
 return jsonb_build_object('ok',found);
end $$;
revoke all on function public.get_provider_v2_continuity(uuid,text),
 public.stage_provider_oauth_v2(uuid,uuid,text,text,text,text,text,text,text,text,text,text,timestamptz),
 public.get_provider_oauth_v2(uuid,text,uuid,text),public.activate_provider_oauth_v2(uuid,text,uuid,text,text),
 public.claim_provider_oauth_v2_refresh(uuid,text,uuid),
 public.complete_provider_oauth_v2_refresh(uuid,text,uuid,uuid,bigint,text,text,timestamptz),
 public.release_provider_oauth_v2_refresh(uuid,text,uuid,uuid),public.retire_provider_oauth_v2(uuid,text,uuid)
 from public,anon,authenticated;
grant execute on function public.get_provider_v2_continuity(uuid,text),
 public.stage_provider_oauth_v2(uuid,uuid,text,text,text,text,text,text,text,text,text,text,timestamptz),
 public.get_provider_oauth_v2(uuid,text,uuid,text),public.activate_provider_oauth_v2(uuid,text,uuid,text,text),
 public.claim_provider_oauth_v2_refresh(uuid,text,uuid),
 public.complete_provider_oauth_v2_refresh(uuid,text,uuid,uuid,bigint,text,text,timestamptz),
 public.release_provider_oauth_v2_refresh(uuid,text,uuid,uuid),public.retire_provider_oauth_v2(uuid,text,uuid)
 to authenticated;
commit;
