begin;
-- Owner-only management; never expose archived private rows through public projections.
create function public.list_my_archived_projects() returns table(id uuid,title text,one_line_description text,archived_at timestamptz)
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select p.id,p.title,p.one_line_description,p.archived_at from public.projects p
 join public.builder_profiles b on b.id=p.owner_builder_profile_id join public.user_profiles u on u.id=b.user_profile_id
 where u.auth_user_id=auth.uid() and u.account_status='active' and p.archived_at is not null order by p.archived_at desc limit 100
$$;
create function public.set_my_project_archive(p_project_id uuid,p_archive boolean) returns boolean
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare p public.projects%rowtype;
begin
 select x.* into p from public.projects x join public.builder_profiles b on b.id=x.owner_builder_profile_id join public.user_profiles u on u.id=b.user_profile_id
 where x.id=p_project_id and u.auth_user_id=auth.uid() and u.account_status='active' for update of x;
 if not found then return false;end if;
 if p_archive and p.archived_at is null then
  update public.projects set archived_at=now(),visibility_status='private' where id=p.id;
 elsif not p_archive and p.archived_at is not null then
  update public.projects set archived_at=null,visibility_status='private' where id=p.id;
 end if;
 return true;
end $$;
revoke all on function public.list_my_archived_projects(),public.set_my_project_archive(uuid,boolean) from public,anon,authenticated;
grant execute on function public.list_my_archived_projects(),public.set_my_project_archive(uuid,boolean) to authenticated;
-- Approved content remains immutable. Revision is a new internal draft linked to the prior record.
alter table public.change_cards add column revision_of_change_card_id uuid references public.change_cards(id) on delete restrict;
create unique index change_cards_one_open_revision on public.change_cards(revision_of_change_card_id) where revision_of_change_card_id is not null and archived_at is null and work_status in ('draft','editing');
create function public.guard_decision_revision_link() returns trigger language plpgsql set search_path=pg_catalog,pg_temp as $$
begin
 if tg_op='UPDATE' and new.revision_of_change_card_id is distinct from old.revision_of_change_card_id then raise exception 'Revision ancestry is immutable'; end if;
 if tg_op='INSERT' and new.revision_of_change_card_id is not null and not exists(select 1 from public.change_cards c where c.id=new.revision_of_change_card_id and c.project_id=new.project_id and c.work_status='approved' and c.archived_at is null) then raise exception 'Invalid revision ancestry'; end if;
 return new;
end $$;
create trigger change_cards_revision_link_guard before insert or update on public.change_cards for each row execute function public.guard_decision_revision_link();
revoke all on function public.guard_decision_revision_link() from public,anon,authenticated;
create function public.create_my_decision_revision(p_project_id uuid,p_prior_id uuid) returns uuid
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare c public.change_cards%rowtype; prior_draft uuid; result_id uuid;
begin
 if not public.is_project_owner(p_project_id) then raise exception using errcode='42501',message='not_allowed'; end if;
 select * into c from public.change_cards where id=p_prior_id and project_id=p_project_id and work_status='approved' and archived_at is null for update;
 if not found then raise exception 'Invalid prior decision'; end if;
 select id into prior_draft from public.change_cards where revision_of_change_card_id=c.id and work_status in ('draft','editing') and archived_at is null;
 if prior_draft is not null then return prior_draft;end if;
 insert into public.change_cards(project_id,author_builder_profile_id,rough_note_id,card_type,title,structured_summary,evidence,decision,change_content,next_check,linked_problem_definition_id,linked_hypothesis_id,linked_feedback_id,importance,visibility_status,sensitivity_status,revision_of_change_card_id)
 values(c.project_id,c.author_builder_profile_id,c.rough_note_id,c.card_type,c.title,c.structured_summary,c.evidence,c.decision,c.change_content,c.next_check,c.linked_problem_definition_id,c.linked_hypothesis_id,c.linked_feedback_id,c.importance,'internal',c.sensitivity_status,c.id)
 returning id into result_id;
 return result_id;
end $$;
revoke all on function public.create_my_decision_revision(uuid,uuid) from public,anon,authenticated;
grant execute on function public.create_my_decision_revision(uuid,uuid) to authenticated;
-- Preserve original note content whenever a personal unlinked note is corrected.
create table private.personal_note_edit_history(
 id uuid primary key default gen_random_uuid(), note_id uuid not null references public.rough_notes(id) on delete cascade,
 previous_body text not null, previous_archived_at timestamptz, changed_at timestamptz not null default now()
);
alter table private.personal_note_edit_history enable row level security;
revoke all on private.personal_note_edit_history from public,anon,authenticated;
create function public.guard_personal_note_edit() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if new.body is distinct from old.body or new.archived_at is distinct from old.archived_at then
  if old.converted_to_change_card_at is not null or old.source_feedback_id is not null or exists(select 1 from public.capture_source_refs c where c.rough_note_id=old.id) or exists(select 1 from public.ai_structured_drafts d where d.rough_note_id=old.id and d.archived_at is null) then
   raise exception 'Linked source record cannot be edited';
  end if;
  insert into private.personal_note_edit_history(note_id,previous_body,previous_archived_at) values(old.id,old.body,old.archived_at);
 end if;
 return new;
end $$;
create trigger rough_notes_guard_personal_edit before update on public.rough_notes for each row execute function public.guard_personal_note_edit();
revoke all on function public.guard_personal_note_edit() from public,anon,authenticated;
create function public.update_my_personal_note(p_project_id uuid,p_note_id uuid,p_body text,p_archive boolean) returns boolean
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare n public.rough_notes%rowtype;
begin
 if not public.is_project_owner(p_project_id) then raise exception using errcode='42501',message='not_allowed';end if;
 select * into n from public.rough_notes where id=p_note_id and project_id=p_project_id and archived_at is null and converted_to_change_card_at is null for update;
 if not found or n.source_feedback_id is not null or exists(select 1 from public.capture_source_refs c where c.rough_note_id=n.id) or exists(select 1 from public.ai_structured_drafts d where d.rough_note_id=n.id and d.archived_at is null) then return false;end if;
 if p_archive then update public.rough_notes set archived_at=now() where id=n.id;
 elsif p_body is not null and char_length(btrim(p_body)) between 1 and 10000 then update public.rough_notes set body=btrim(p_body) where id=n.id;
 else return false;end if;
 return true;
end $$;
revoke all on function public.update_my_personal_note(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.update_my_personal_note(uuid,uuid,text,boolean) to authenticated;
create function public.restore_my_personal_note(p_project_id uuid,p_note_id uuid) returns boolean
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare n public.rough_notes%rowtype;
begin
 if not public.is_project_owner(p_project_id) then raise exception using errcode='42501',message='not_allowed';end if;
 select * into n from public.rough_notes where id=p_note_id and project_id=p_project_id and archived_at is not null and converted_to_change_card_at is null for update;
 if not found or n.source_feedback_id is not null or exists(select 1 from public.capture_source_refs c where c.rough_note_id=n.id) or exists(select 1 from public.ai_structured_drafts d where d.rough_note_id=n.id and d.archived_at is null) then return false;end if;
 update public.rough_notes set archived_at=null where id=n.id;return true;
end $$;
revoke all on function public.restore_my_personal_note(uuid,uuid) from public,anon,authenticated;
grant execute on function public.restore_my_personal_note(uuid,uuid) to authenticated;

-- Customer requests remain private, including deletion requests; this is not direct account deletion.
create table public.account_service_requests(
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 category text not null check(category in ('help','account-deletion','privacy')),
 body text not null check(char_length(body) between 1 and 2000),
 status text not null default 'received' check(status in ('received','resolved')),
 created_at timestamptz not null default now()
);
alter table public.account_service_requests enable row level security;
create policy account_service_requests_read_own on public.account_service_requests for select to authenticated using(user_id=(select auth.uid()));
create policy account_service_requests_insert_own on public.account_service_requests for insert to authenticated with check(user_id=(select auth.uid()) and status='received');
revoke all on public.account_service_requests from anon,authenticated;
grant select on public.account_service_requests to authenticated;
create unique index one_pending_account_deletion on public.account_service_requests(user_id) where category='account-deletion' and status='received';
create function public.submit_my_account_service_request(p_category text,p_body text) returns boolean
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not exists(select 1 from public.user_profiles u where u.auth_user_id=actor and u.account_status='active') or p_category not in ('help','account-deletion','privacy') or p_body is null or char_length(btrim(p_body)) not between 1 and 2000 then return false;end if;
 perform pg_advisory_xact_lock(hashtextextended('buildmap-account-request:'||actor::text,0));
 if exists(select 1 from public.account_service_requests where user_id=actor and category=p_category and status='received' and (p_category='account-deletion' or body=btrim(p_body))) then return true;end if;
 if (select count(*) from public.account_service_requests where user_id=actor and created_at>now()-interval '24 hours')>=5 then return false;end if;
 insert into public.account_service_requests(user_id,category,body) values(actor,p_category,btrim(p_body));return true;
end $$;
revoke all on function public.submit_my_account_service_request(text,text) from public,anon,authenticated;
grant execute on function public.submit_my_account_service_request(text,text) to authenticated;
commit;
