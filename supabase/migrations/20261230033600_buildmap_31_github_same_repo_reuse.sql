begin;
create function public.get_github_v2_reuse_candidate(p_target_link uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare target jsonb;candidate jsonb;r record;identity jsonb;
begin
 target:=private.provider_v2_owned_pointer(p_target_link,'github');
 if target is null then raise exception using errcode='42501',message='not_allowed';end if;
 if public.get_provider_v2_link_kind(p_target_link,'github')->>'kind'<>'new' then return jsonb_build_object('kind','none');end if;
 for r in select b.project_link_id from public.integration_bindings b join public.project_links pl on pl.id=b.project_link_id
  join public.projects p on p.id=pl.project_id
  where b.provider='github' and b.status='active' and b.archived_at is null and pl.archived_at is null and p.archived_at is null
   and b.created_by_builder_profile_id=(target->>'builder_profile_id')::uuid and p.owner_builder_profile_id=(target->>'builder_profile_id')::uuid
   and pl.link_type='github' and lower(pl.url)=lower(target->>'url') and b.project_link_id<>p_target_link order by b.id
 loop
  candidate:=public.get_github_binding_v2(r.project_link_id);
  if candidate->>'proof' is null or candidate->>'status'<>'active' then continue;end if;
  if identity is not null and jsonb_build_array(identity->>'installation_id',identity->>'repository_id',identity->>'owner_id',lower(identity->>'full_name'),identity->>'app_id') is distinct from jsonb_build_array(candidate->>'installation_id',candidate->>'repository_id',candidate->>'owner_id',lower(candidate->>'full_name'),candidate->>'app_id') then return jsonb_build_object('kind','ambiguous');end if;
  identity:=candidate;
 end loop;
 if identity is null then return jsonb_build_object('kind','none');end if;
 return jsonb_build_object('kind','reuse','source_link_id',identity->>'link_id','fingerprint',identity->>'fingerprint','target_url',target->>'url');
end $$;
create function public.create_github_v2_reused_binding(p_target_link uuid,p_source_link uuid,p_expected_fingerprint text,p_expected_app_id text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare target jsonb;c jsonb;
begin
 target:=private.provider_v2_owned_pointer(p_target_link,'github');
 if target is null then raise exception using errcode='42501',message='not_allowed';end if;
 perform pg_advisory_xact_lock(hashtextextended('buildmap-github-v2:'||p_source_link::text,0));
 c:=public.get_github_binding_v2(p_source_link);
 if c->>'proof' is null or c->>'status'<>'active' or c->>'owner' is distinct from target->>'builder_profile_id' or c->>'fingerprint' is distinct from p_expected_fingerprint or c->>'app_id' is distinct from p_expected_app_id or lower(c->>'url') is distinct from lower(target->>'url') or p_target_link=p_source_link then raise exception using errcode='42501',message='reuse_identity_mismatch';end if;
 return public.create_provider_v2_native_binding(p_target_link,'github',target->>'url',c->>'installation_id',c->>'owner_id',null,c->>'repository_id','repository',c->>'full_name');
end $$;
revoke all on function public.get_github_v2_reuse_candidate(uuid),public.create_github_v2_reused_binding(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.get_github_v2_reuse_candidate(uuid),public.create_github_v2_reused_binding(uuid,uuid,text,text) to authenticated;
commit;
