begin;
-- Prevent archiving a pointer/project from silently orphaning an active group.
-- Existing projects/links with no shared dependencies remain unchanged.
create function private.guard_active_shared_provider_pointer() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if (new.archived_at is distinct from old.archived_at and new.archived_at is not null) or new.url is distinct from old.url then
  if exists(select 1 from private.provider_v2_shared_resources s join private.provider_oauth_credentials_v2 g on g.id=s.generation_id and g.status='active' where s.status='active' and (s.target_link_id=old.id or g.project_link_id=old.id)) then raise exception using errcode='22023',message='disconnect_shared_provider_resources_first';end if;
 end if;
 return new;
end $$;
create trigger guard_active_shared_provider_pointer before update on public.project_links for each row execute function private.guard_active_shared_provider_pointer();
create function private.guard_active_shared_provider_project() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if new.archived_at is distinct from old.archived_at and new.archived_at is not null then
  if exists(select 1 from private.provider_v2_shared_resources s join private.provider_oauth_credentials_v2 g on g.id=s.generation_id and g.status='active'
   join public.project_links t on t.id=s.target_link_id join public.project_links a on a.id=g.project_link_id
   where s.status='active' and (t.project_id=old.id or a.project_id=old.id)) then raise exception using errcode='22023',message='disconnect_shared_provider_resources_first';end if;
 end if;
 return new;
end $$;
create trigger guard_active_shared_provider_project before update on public.projects for each row execute function private.guard_active_shared_provider_project();
revoke all on function private.guard_active_shared_provider_pointer(),private.guard_active_shared_provider_project() from public,anon,authenticated;
commit;
