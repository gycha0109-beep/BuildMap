-- Synthetic local-only regression. Requires disposable buildmap_app_fixture_bootstrap plus migrations.
begin;
insert into public.user_profiles(id,auth_user_id,display_name,account_status) values
('10000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','Fixture owner','active'),
('10000000-0000-4000-8000-000000000002','22222222-2222-4222-8222-222222222222','Fixture other','active');
insert into public.builder_profiles(id,user_profile_id,public_display_name) values
('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Owner'),
('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','Other');
insert into public.projects(id,owner_builder_profile_id,title,visibility_status) values
('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Fixture project','private'),
('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','Other fixture','private');
insert into public.rough_notes(id,project_id,author_builder_profile_id,body) values
('40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Original failed'),
('40000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Original held'),
('40000000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Original active'),
('40000000-0000-4000-8000-000000000004','30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Original no AI');
insert into public.ai_structured_drafts(project_id,rough_note_id,requested_by_builder_profile_id,status)
select project_id,id,author_builder_profile_id,status from public.rough_notes
join (values('40000000-0000-4000-8000-000000000001'::uuid,'failed'),('40000000-0000-4000-8000-000000000002'::uuid,'held'),('40000000-0000-4000-8000-000000000003'::uuid,'generated')) x(note_id,status) on x.note_id=id;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$
declare
  pid constant uuid := '30000000-0000-4000-8000-000000000001';
  failed constant uuid := '40000000-0000-4000-8000-000000000001';
  held constant uuid := '40000000-0000-4000-8000-000000000002';
  active_note constant uuid := '40000000-0000-4000-8000-000000000003';
  no_ai constant uuid := '40000000-0000-4000-8000-000000000004';
  card uuid; second uuid; blocked boolean;
begin
  card := public.create_manual_change_card(pid,failed,'decision_changed','Manual','Summary','Evidence','Decision','Change','Next',null,null,'normal');
  second := public.create_manual_change_card(pid,failed,'decision_changed','Duplicate','Another','','','','',null,null,'normal');
  assert card=second,'duplicate returned different ID';
  assert (select count(*) from public.change_cards where rough_note_id=failed)=1,'duplicate inserted';
  assert (select ai_draft_id is null and work_status='draft' and visibility_status='internal' and approved_at is null and title='Manual' and author_builder_profile_id='20000000-0000-4000-8000-000000000001' from public.change_cards where id=card),'manual privacy/source';
  assert (select body='Original failed' and converted_to_change_card_at is not null from public.rough_notes where id=failed),'raw source retained';
  assert (select status='failed' from public.ai_structured_drafts where rough_note_id=failed),'AI status retained';
  perform public.create_manual_change_card(pid,held,'decision_kept','Held manual','Summary','','','','',null,null,'normal');
  perform public.create_manual_change_card(pid,no_ai,'decision_kept','No AI manual','Summary','','','','',null,null,'normal');
  blocked:=false;
  begin perform public.create_manual_change_card(pid,active_note,'decision_kept','Blocked','Summary','','','','',null,null,'normal'); exception when others then blocked:=true; end;
  assert blocked,'active candidate accepted';
  blocked:=false;
  begin perform public.create_manual_change_card(pid,active_note,'decision_kept','','Summary','','','','',null,null,'normal'); exception when others then blocked:=true; end;
  assert blocked,'empty title accepted';
  assert (select count(*) from public.change_cards where project_id=pid)=3,'unexpected cards';
  assert (select count(*) from public.ai_structured_drafts where project_id=pid)=3,'fake AI draft';
end $$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$
declare blocked boolean:=false;
begin
  begin perform public.create_manual_change_card('30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','decision_kept','Unauthorized','Summary','','','','',null,null,'normal'); exception when others then blocked:=true; end;
  assert blocked,'non-owner allowed';
  assert (select count(*) from public.change_cards where project_id='30000000-0000-4000-8000-000000000001')=0,'other user read private cards';
end $$;
reset role;
set local role anon;
do $$ begin
  assert not has_function_privilege('public.create_manual_change_card(uuid,uuid,text,text,text,text,text,text,text,uuid,uuid,text)','EXECUTE'),'anonymous execute permitted';
end $$;
reset role;
rollback;
\echo PASS manual fallback synthetic database
