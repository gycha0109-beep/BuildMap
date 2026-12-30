begin;
create table private.provider_v2_connect_leases(builder_profile_id uuid not null references public.builder_profiles(id) on delete cascade,provider text not null check(provider in ('figma','notion')),project_link_id uuid not null references public.project_links(id) on delete cascade,lease_id uuid not null,expires_at timestamptz not null,primary key(builder_profile_id,provider));
alter table private.provider_v2_connect_leases enable row level security;
revoke all on private.provider_v2_connect_leases from public,anon,authenticated;
create function public.claim_provider_v2_connect(p_link uuid,p_provider text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;k jsonb;lease uuid:=gen_random_uuid();owner_id uuid;
begin
 c:=private.provider_v2_owned_pointer(p_link,p_provider);
 if c is null or p_provider not in ('figma','notion') then raise exception using errcode='42501',message='not_allowed';end if;
 owner_id:=(c->>'builder_profile_id')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('buildmap-native-owner-v2:'||owner_id::text||':'||p_provider,0));
 k:=public.get_provider_v2_link_kind(p_link,p_provider);
 if k->>'kind' not in ('new','existing') then return jsonb_build_object('ok',false);end if;
 insert into private.provider_v2_connect_leases(builder_profile_id,provider,project_link_id,lease_id,expires_at)
 values(owner_id,p_provider,p_link,lease,now()+interval '3 minutes')
 on conflict(builder_profile_id,provider) do update set project_link_id=excluded.project_link_id,lease_id=excluded.lease_id,expires_at=excluded.expires_at where private.provider_v2_connect_leases.expires_at<now();
 if not found then return jsonb_build_object('ok',false);end if;
 return jsonb_build_object('ok',true,'lease_id',lease);
end $$;
create function public.release_provider_v2_connect(p_link uuid,p_provider text,p_lease uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c jsonb;
begin
 c:=private.provider_v2_owned_pointer(p_link,p_provider);
 if c is null then raise exception using errcode='42501',message='not_allowed';end if;
 delete from private.provider_v2_connect_leases where builder_profile_id=(c->>'builder_profile_id')::uuid and provider=p_provider and project_link_id=p_link and lease_id=p_lease;
 return jsonb_build_object('ok',found);
end $$;
revoke all on function public.claim_provider_v2_connect(uuid,text),public.release_provider_v2_connect(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.claim_provider_v2_connect(uuid,text),public.release_provider_v2_connect(uuid,text,uuid) to authenticated;
commit;
