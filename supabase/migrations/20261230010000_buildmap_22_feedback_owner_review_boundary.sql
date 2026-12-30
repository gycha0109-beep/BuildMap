-- Additive correction discovered during isolated migration QA.
-- The original INSERT authorization must not be weakened. A project owner may
-- review another author's feedback, but must never rewrite its identity/body.
-- Existing feedback owner UPDATE RLS remains unchanged.
begin;
create or replace function public.prevent_feedback_author_spoofing()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.author_user_profile_id is distinct from public.current_user_profile_id() then
      raise exception 'Feedback author_user_profile_id must match the current user profile.';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.author_user_profile_id is distinct from old.author_user_profile_id
       or new.feedback_request_id is distinct from old.feedback_request_id then
      raise exception 'Feedback author and request must remain immutable.';
    end if;
  end if;
  return new;
end;
$$;
-- Match the complete current application write surface; the existing owner RLS
-- still decides which rows may be reviewed. Do not expose author/body editing.
revoke update on table public.feedbacks from authenticated;
grant update (review_status, visibility_status) on table public.feedbacks to authenticated;
commit;
