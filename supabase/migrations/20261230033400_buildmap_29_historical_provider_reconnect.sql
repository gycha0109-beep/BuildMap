-- Historical disconnected rows are not changed. Verified reconnect creates a
-- new native metadata binding only when historical identity is unambiguous.
begin;
create function private.provider_v2_historical_identity(p_link uuid,p_provider text) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;h public.integration_bindings%rowtype;n integer;w text;u text;
begin
 c:=private.provider_v2_owned_pointer(p_link,p_provider);
 if c is null then raise exception using errcode='42501',message='not_allowed';end if;
 select count(distinct jsonb_build_array(external_connection_id,external_account_id,external_resource_id,external_resource_type)) into n from public.integration_bindings where project_link_id=p_link and provider=p_provider;
 if n<>1 then return null;end if;
 select * into h from public.integration_bindings where project_link_id=p_link and provider=p_provider and status='disconnected' and archived_at is not null limit 1;
 if not found then return null;end if;
 if p_provider='notion' then
  select workspace_id,authorizer_user_id into w,u from private.notion_oauth_credentials where bot_id=h.external_connection_id and created_by_builder_profile_id=(c->>'builder_profile_id')::uuid;
  if w is null then select workspace_id,authorizer_user_id into w,u from private.provider_v2_native_bindings where binding_id=h.id;end if;
  if w is null or u is null or u='' or w is distinct from h.external_account_id then return null;end if;
 end if;
 return jsonb_build_object('subject',h.external_connection_id,'account',h.external_account_id,'resource_id',h.external_resource_id,'resource_type',h.external_resource_type,'workspace',w,'authorizer',u);
end $$;
revoke all on function private.provider_v2_historical_identity(uuid,text) from public,anon,authenticated;
alter function public.get_provider_v2_link_kind(uuid,text) rename to get_provider_v2_link_kind_original_29;
revoke all on function public.get_provider_v2_link_kind_original_29(uuid,text) from public,anon,authenticated;
create function public.get_provider_v2_link_kind(p_project_link_id uuid,p_provider text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;k jsonb;hist jsonb;
begin
 k:=public.get_provider_v2_link_kind_original_29(p_project_link_id,p_provider);
 if k->>'kind'<>'historical_disconnected' then return k;end if;
 c:=private.provider_v2_owned_pointer(p_project_link_id,p_provider);
 if p_provider in ('figma','notion') and exists(select 1 from private.provider_oauth_credentials_v2 where builder_profile_id=(c->>'builder_profile_id')::uuid and provider=p_provider and status in ('staged','active')) then return jsonb_build_object('kind','shared_auth_required');end if;
 hist:=private.provider_v2_historical_identity(p_project_link_id,p_provider);
 if hist is null or p_provider='github' then return k;end if;
 return jsonb_build_object('kind','historical_reconnect','url',c->>'url');
end $$;
alter function public.create_provider_v2_native_binding(uuid,text,text,text,text,text,text,text,text) rename to create_provider_v2_native_binding_original_29;
revoke all on function public.create_provider_v2_native_binding_original_29(uuid,text,text,text,text,text,text,text,text) from public,anon,authenticated;
create function public.create_provider_v2_native_binding(p_link uuid,p_provider text,p_pointer_url text,p_subject text,p_account text,p_authorizer text,p_resource_id text,p_resource_type text,p_resource_label text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;k jsonb;h jsonb;bid uuid:=gen_random_uuid();
begin
 k:=public.get_provider_v2_link_kind(p_link,p_provider);
 if k->>'kind'<>'historical_reconnect' then return public.create_provider_v2_native_binding_original_29(p_link,p_provider,p_pointer_url,p_subject,p_account,p_authorizer,p_resource_id,p_resource_type,p_resource_label);end if;
 perform pg_advisory_xact_lock(hashtextextended('buildmap-native-v2:'||p_link::text,0));
 c:=private.provider_v2_owned_pointer(p_link,p_provider);
 if c is null or c->>'url' is distinct from p_pointer_url then raise exception using errcode='42501',message='not_allowed';end if;
 perform pg_advisory_xact_lock(hashtextextended('buildmap-native-owner-v2:'||(c->>'builder_profile_id')||':'||p_provider,0));
 if public.get_provider_v2_link_kind(p_link,p_provider)->>'kind'<>'historical_reconnect' then raise exception using errcode='22023',message='historical_state_changed';end if;
 h:=private.provider_v2_historical_identity(p_link,p_provider);
 if h is null or h->>'resource_type' is distinct from p_resource_type or coalesce(p_resource_label,'')='' or
 (p_provider='figma' and (h->>'subject' is distinct from p_subject or p_account is not null or p_authorizer is not null or h->>'resource_id' is distinct from p_resource_id)) or
 (p_provider='notion' and (h->>'workspace' is distinct from p_account or h->>'authorizer' is distinct from p_authorizer or lower(replace(h->>'resource_id','-','')) is distinct from lower(replace(p_resource_id,'-','')))) then raise exception using errcode='22023',message='historical_identity_mismatch';end if;
 insert into public.integration_bindings(id,project_link_id,created_by_builder_profile_id,provider,external_connection_id,external_account_id,external_resource_id,external_resource_type,external_resource_label,binding_proof,status)
 values(bid,p_link,(c->>'builder_profile_id')::uuid,p_provider,p_subject,p_account,p_resource_id,p_resource_type,left(p_resource_label,255),'v2-native.'||gen_random_uuid()::text,'active');
 insert into private.provider_v2_native_bindings(binding_id,project_link_id,provider,workspace_id,authorizer_user_id)values(bid,p_link,p_provider,case when p_provider='notion' then p_account end,p_authorizer);
 return jsonb_build_object('ok',true,'binding_id',bid);
end $$;
-- Existing lease function needs to accept historical_reconnect after owner
-- + exact historical identity preflight.
create or replace function public.claim_provider_v2_connect(p_link uuid,p_provider text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;k jsonb;lease uuid:=gen_random_uuid();owner_id uuid;
begin
 c:=private.provider_v2_owned_pointer(p_link,p_provider);
 if c is null or p_provider not in ('figma','notion') then raise exception using errcode='42501',message='not_allowed';end if;
 owner_id:=(c->>'builder_profile_id')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('buildmap-native-owner-v2:'||owner_id::text||':'||p_provider,0));
 k:=public.get_provider_v2_link_kind(p_link,p_provider);
 if k->>'kind' not in ('new','existing','historical_reconnect') then return jsonb_build_object('ok',false);end if;
 insert into private.provider_v2_connect_leases(builder_profile_id,provider,project_link_id,lease_id,expires_at) values(owner_id,p_provider,p_link,lease,now()+interval '3 minutes')
 on conflict(builder_profile_id,provider) do update set project_link_id=excluded.project_link_id,lease_id=excluded.lease_id,expires_at=excluded.expires_at where private.provider_v2_connect_leases.expires_at<now();
 if not found then return jsonb_build_object('ok',false);end if;
 return jsonb_build_object('ok',true,'lease_id',lease);
end $$;
revoke all on function public.get_provider_v2_link_kind(uuid,text),public.create_provider_v2_native_binding(uuid,text,text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.get_provider_v2_link_kind(uuid,text),public.create_provider_v2_native_binding(uuid,text,text,text,text,text,text,text,text) to authenticated;
commit;
