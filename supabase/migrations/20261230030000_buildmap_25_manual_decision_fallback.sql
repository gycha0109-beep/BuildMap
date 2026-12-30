begin;

-- A human-authored draft from an existing owner-only Capture. No AI row is fabricated.
create function public.create_manual_change_card(
  p_project_id uuid, p_rough_note_id uuid, p_card_type text, p_title text,
  p_structured_summary text, p_evidence text, p_decision text, p_change_content text,
  p_next_check text, p_linked_problem_definition_id uuid, p_linked_hypothesis_id uuid,
  p_importance text
) returns uuid
language plpgsql security invoker set search_path = pg_catalog, pg_temp
as $$
declare
  v_owner uuid;
  v_feedback uuid;
  v_card uuid;
  v_locked boolean;
begin
  if p_card_type is null or p_card_type not in ('problem_found','problem_definition_changed','hypothesis_created','hypothesis_refuted','experiment','user_feedback','feature_added','feature_removed','decision_kept','decision_changed','pivot','release','handoff_note')
    or p_importance is null or p_importance not in ('normal','major_turning_point')
    or nullif(btrim(p_title),'') is null or char_length(btrim(p_title)) > 500
    or nullif(btrim(p_structured_summary),'') is null or char_length(btrim(p_structured_summary)) > 10000
    or greatest(char_length(p_evidence),char_length(p_decision),char_length(p_change_content),char_length(p_next_check)) > 10000 then
    raise exception 'Invalid manual Decision fields';
  end if;

  select p.owner_builder_profile_id into v_owner from public.projects p
    where p.id = p_project_id and p.archived_at is null and public.is_project_owner(p.id);
  if not found then raise exception 'Capture unavailable'; end if;

  -- Existing AI conversion also locks the source note. A second request cannot
  -- create a second card after one of these transactions marks it converted.
  select rn.source_feedback_id into v_feedback from public.rough_notes rn
    where rn.id = p_rough_note_id and rn.project_id = p_project_id
      and rn.archived_at is null and rn.converted_to_change_card_at is null
    for update;
  v_locked := found;
  if not v_locked then
    select c.id into v_card from public.change_cards c
      join public.rough_notes rn on rn.id=c.rough_note_id and rn.project_id=c.project_id
      where c.project_id=p_project_id and rn.id=p_rough_note_id
        and rn.archived_at is null and rn.converted_to_change_card_at is not null
        and c.ai_draft_id is null and c.archived_at is null
      limit 1;
    if found then return v_card; end if;
    raise exception 'Capture unavailable';
  end if;

  if exists (select 1 from public.ai_structured_drafts d where d.rough_note_id=p_rough_note_id
    and d.project_id=p_project_id and d.archived_at is null
    and d.status in ('generating','generated','editing','converted_to_change_card')) then
    raise exception 'Active AI candidate already exists';
  end if;

  if v_feedback is not null and not exists(select 1 from public.feedbacks f
    join public.feedback_requests fr on fr.id=f.feedback_request_id
    where f.id=v_feedback and f.archived_at is null and fr.archived_at is null and fr.project_id=p_project_id) then
    raise exception 'Invalid Capture feedback';
  end if;
  if p_linked_problem_definition_id is not null and not exists(select 1 from public.problem_definitions pd
    where pd.id=p_linked_problem_definition_id and pd.project_id=p_project_id and pd.archived_at is null) then
    raise exception 'Invalid linked Problem';
  end if;
  if p_linked_hypothesis_id is not null and not exists(select 1 from public.hypotheses h
    where h.id=p_linked_hypothesis_id and h.project_id=p_project_id and h.archived_at is null) then
    raise exception 'Invalid linked Hypothesis';
  end if;

  insert into public.change_cards(project_id,author_builder_profile_id,rough_note_id,ai_draft_id,
    card_type,title,structured_summary,evidence,decision,change_content,next_check,
    linked_problem_definition_id,linked_hypothesis_id,linked_feedback_id,work_status,
    visibility_status,sensitivity_status,importance)
  values(p_project_id,v_owner,p_rough_note_id,null,p_card_type,btrim(p_title),btrim(p_structured_summary),
    nullif(btrim(p_evidence),''),nullif(btrim(p_decision),''),nullif(btrim(p_change_content),''),
    nullif(btrim(p_next_check),''),p_linked_problem_definition_id,p_linked_hypothesis_id,v_feedback,
    'draft','internal','normal',p_importance)
  returning id into v_card;

  update public.rough_notes set converted_to_change_card_at=now()
    where id=p_rough_note_id and project_id=p_project_id and converted_to_change_card_at is null;
  if not found then raise exception 'Capture unavailable'; end if;
  return v_card;
end;
$$;
revoke all on function public.create_manual_change_card(uuid,uuid,text,text,text,text,text,text,text,uuid,uuid,text) from public, anon;
grant execute on function public.create_manual_change_card(uuid,uuid,text,text,text,text,text,text,text,uuid,uuid,text) to authenticated;
commit;
