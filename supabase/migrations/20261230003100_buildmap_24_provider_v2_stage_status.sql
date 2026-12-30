begin;
create function public.get_provider_v2_status(p_project_link_id uuid,p_provider text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;r private.provider_oauth_credentials_v2%rowtype;
begin
 c:=private.provider_v2_binding_context(p_project_link_id,p_provider);
 if c is null then raise exception using errcode='42501',message='not_allowed'; end if;
 select * into r from private.provider_oauth_credentials_v2 where binding_id=(c->>'binding_id')::uuid and builder_profile_id=(c->>'builder_profile_id')::uuid and legacy_binding_fingerprint=c->>'fingerprint' and status in ('staged','active');
 if not found then return jsonb_build_object('status','none');end if;
 return jsonb_build_object('status',r.status,'generation_id',r.id,'expired',r.status='staged' and r.created_at<now()-interval '30 minutes');
end $$;
create function public.abandon_expired_provider_v2(p_project_link_id uuid,p_provider text,p_generation_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('buildmap-provider-v2:'||p_project_link_id::text||':'||p_provider,0));
 c:=private.provider_v2_binding_context(p_project_link_id,p_provider);
 if c is null then raise exception using errcode='42501',message='not_allowed'; end if;
 update private.provider_oauth_credentials_v2 set status='abandoned',access_token_ciphertext=null,refresh_token_ciphertext=null,access_token_expires_at=null,credential_version=credential_version+1,updated_at=now()
 where id=p_generation_id and binding_id=(c->>'binding_id')::uuid and builder_profile_id=(c->>'builder_profile_id')::uuid and status='staged' and created_at<now()-interval '30 minutes';
 return jsonb_build_object('ok',found);
end $$;
revoke all on function public.get_provider_v2_status(uuid,text),public.abandon_expired_provider_v2(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.get_provider_v2_status(uuid,text),public.abandon_expired_provider_v2(uuid,text,uuid) to authenticated;
commit;
