-- Additive proof of an existing GitHub installation/repository; never modify its original binding.
begin;
create table private.github_binding_proofs_v2(
 binding_id uuid primary key references public.integration_bindings(id) on delete cascade,
 project_link_id uuid not null references public.project_links(id) on delete cascade,
 builder_profile_id uuid not null references public.builder_profiles(id) on delete cascade,
 legacy_fingerprint text not null check(legacy_fingerprint~'^[0-9a-f]{64}$'),
 app_id text not null check(app_id~'^[0-9]+$'),
 proof text not null check(proof~'^[A-Za-z0-9_-]{43}$'),
 created_at timestamptz not null default now()
);
alter table private.github_binding_proofs_v2 enable row level security;
revoke all on private.github_binding_proofs_v2 from public,anon,authenticated;
create function private.github_binding_v2_context(p_link uuid) returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select jsonb_build_object('binding_id',b.id,'link_id',pl.id,'project_id',p.id,'owner',bp.id,'installation_id',b.external_connection_id,'owner_id',b.external_account_id,'repository_id',b.external_resource_id,'full_name',b.external_resource_label,'url',pl.url,
 'fingerprint',encode(sha256(convert_to(jsonb_build_array(b.id,pl.id,p.id,b.created_by_builder_profile_id,b.external_connection_id,b.external_account_id,b.external_resource_id,b.external_resource_label,b.binding_proof,pl.url)::text,'UTF8')),'hex'))
 from public.integration_bindings b join public.project_links pl on pl.id=b.project_link_id join public.projects p on p.id=pl.project_id
 join public.builder_profiles bp on bp.id=p.owner_builder_profile_id join public.user_profiles up on up.id=bp.user_profile_id
 where pl.id=p_link and pl.link_type='github' and b.provider='github' and b.status='active' and b.created_by_builder_profile_id=bp.id
 and b.archived_at is null and pl.archived_at is null and p.archived_at is null and up.auth_user_id=auth.uid()
$$;
revoke all on function private.github_binding_v2_context(uuid) from public,anon,authenticated;
create function public.get_github_binding_v2(p_project_link_id uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
 declare c jsonb;r private.github_binding_proofs_v2%rowtype;
 begin
 c:=private.github_binding_v2_context(p_project_link_id);
 if c is null then raise exception using errcode='42501',message='not_allowed'; end if;
 select * into r from private.github_binding_proofs_v2 where binding_id=(c->>'binding_id')::uuid and legacy_fingerprint=c->>'fingerprint';
 return c||jsonb_build_object('app_id',r.app_id,'proof',r.proof);
 end $$;
create function public.save_github_binding_v2(p_project_link_id uuid,p_expected_fingerprint text,p_app_id text,p_proof text) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
 declare c jsonb;r private.github_binding_proofs_v2%rowtype;
 begin
 perform pg_advisory_xact_lock(hashtextextended('buildmap-github-v2:'||p_project_link_id::text,0));
 c:=private.github_binding_v2_context(p_project_link_id);
 if c is null then raise exception using errcode='42501',message='not_allowed'; end if;
 perform 1 from public.integration_bindings where id=(c->>'binding_id')::uuid for update;
 c:=private.github_binding_v2_context(p_project_link_id);
 if c is null or c->>'fingerprint' is distinct from p_expected_fingerprint then raise exception using errcode='40001',message='binding_changed'; end if;
 select * into r from private.github_binding_proofs_v2 where binding_id=(c->>'binding_id')::uuid;
 if found then
  if r.legacy_fingerprint=p_expected_fingerprint and r.app_id=p_app_id and r.proof=p_proof then return jsonb_build_object('ok',true);end if;
  raise exception using errcode='23505',message='existing_generation';
 end if;
 insert into private.github_binding_proofs_v2(binding_id,project_link_id,builder_profile_id,legacy_fingerprint,app_id,proof)
 values((c->>'binding_id')::uuid,p_project_link_id,(c->>'owner')::uuid,p_expected_fingerprint,p_app_id,p_proof);
 return jsonb_build_object('ok',true);
 end $$;
revoke all on function public.get_github_binding_v2(uuid),public.save_github_binding_v2(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.get_github_binding_v2(uuid),public.save_github_binding_v2(uuid,text,text,text) to authenticated;
commit;
