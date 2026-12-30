-- Additive write retry receipts and bounded feedback admission.
begin;
create table private.buildmap_write_receipts(
 actor_user_profile_id uuid not null references public.user_profiles(id) on delete cascade,
 operation text not null check(operation in ('project','rough_note','public_feedback')),
 request_id uuid not null,
 payload_hash text not null check(payload_hash~'^[0-9a-f]{64}$'),
 result_id uuid not null,
 created_at timestamptz not null default now(),
 primary key(actor_user_profile_id,operation,request_id)
);
alter table private.buildmap_write_receipts enable row level security;
revoke all on private.buildmap_write_receipts from public,anon,authenticated;

create function private.buildmap_write_actor() returns uuid language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid;
begin
 actor:=public.current_user_profile_id();
 if auth.uid() is null or actor is null or not exists(select 1 from public.user_profiles where id=actor and auth_user_id=auth.uid() and account_status='active') then raise exception using errcode='42501',message='not_allowed';end if;
 return actor;
end $$;
revoke all on function private.buildmap_write_actor() from public,anon,authenticated;
create function private.buildmap_request_hash(v jsonb) returns text language sql immutable set search_path=pg_catalog,pg_temp as $$select encode(sha256(convert_to(v::text,'UTF8')),'hex')$$;
revoke all on function private.buildmap_request_hash(jsonb) from public,anon,authenticated;
create function private.buildmap_request_receipt(p_actor uuid,p_operation text,p_request uuid,p_hash text) returns uuid language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare r private.buildmap_write_receipts%rowtype;
begin
 if p_request is null then raise exception using errcode='22023',message='invalid_request_id';end if;
 perform pg_advisory_xact_lock(hashtextextended('buildmap-write-retry:'||p_actor::text||':'||p_operation||':'||p_request::text,0));
 select * into r from private.buildmap_write_receipts where actor_user_profile_id=p_actor and operation=p_operation and request_id=p_request;
 if not found then return null;end if;
 if r.payload_hash is distinct from p_hash then raise exception using errcode='22023',message='request_payload_changed';end if;
 return r.result_id;
end $$;
revoke all on function private.buildmap_request_receipt(uuid,text,uuid,text) from public,anon,authenticated;

create function public.create_project_once(p_request_id uuid,p_title text,p_description text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid;builder uuid;hash text;result uuid;t text:=btrim(coalesce(p_title,''));d text:=nullif(btrim(coalesce(p_description,'')),'');
begin
 actor:=private.buildmap_write_actor();
 select bp.id into builder from public.builder_profiles bp where bp.user_profile_id=actor;
 if builder is null then raise exception using errcode='42501',message='not_allowed';end if;
 if t='' or char_length(t)>120 or char_length(coalesce(d,''))>280 then raise exception using errcode='22023',message='invalid_project';end if;
 hash:=private.buildmap_request_hash(jsonb_build_array(builder,t,d));
 result:=private.buildmap_request_receipt(actor,'project',p_request_id,hash);
 if result is not null then return jsonb_build_object('ok',true,'id',result,'replayed',true);end if;
 insert into public.projects(owner_builder_profile_id,title,one_line_description) values(builder,t,d) returning id into result;
 insert into private.buildmap_write_receipts(actor_user_profile_id,operation,request_id,payload_hash,result_id)values(actor,'project',p_request_id,hash,result);
 return jsonb_build_object('ok',true,'id',result,'replayed',false);
end $$;

create function public.create_rough_note_once(p_request_id uuid,p_project_id uuid,p_body text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid;builder uuid;hash text;result uuid;b text:=btrim(coalesce(p_body,''));
begin
 actor:=private.buildmap_write_actor();
 select p.owner_builder_profile_id into builder from public.projects p join public.builder_profiles bp on bp.id=p.owner_builder_profile_id where p.id=p_project_id and p.archived_at is null and bp.user_profile_id=actor for share of p;
 if builder is null then raise exception using errcode='42501',message='not_allowed';end if;
 if b='' or char_length(b)>10000 then raise exception using errcode='22023',message='invalid_note';end if;
 hash:=private.buildmap_request_hash(jsonb_build_array(p_project_id,builder,b));
 result:=private.buildmap_request_receipt(actor,'rough_note',p_request_id,hash);
 if result is not null then return jsonb_build_object('ok',true,'id',result,'replayed',true);end if;
 insert into public.rough_notes(project_id,author_builder_profile_id,body)values(p_project_id,builder,b)returning id into result;
 insert into private.buildmap_write_receipts(actor_user_profile_id,operation,request_id,payload_hash,result_id)values(actor,'rough_note',p_request_id,hash,result);
 return jsonb_build_object('ok',true,'id',result,'replayed',false);
end $$;

-- Server-observed, private admission log. Client-supplied created_at, archive
-- flags, and feedback mutations cannot evade the window. No raw body stored.
create table private.buildmap_feedback_admissions(
 feedback_id uuid primary key,
 actor_user_profile_id uuid not null references public.user_profiles(id) on delete cascade,
 payload_hash text not null check(payload_hash~'^[0-9a-f]{64}$'),
 admitted_at timestamptz not null default now()
);
create index buildmap_feedback_admissions_actor_time on private.buildmap_feedback_admissions(actor_user_profile_id,admitted_at desc);
alter table private.buildmap_feedback_admissions enable row level security;
revoke all on private.buildmap_feedback_admissions from public,anon,authenticated;
create function private.buildmap_feedback_hash(p_request uuid,p_body text,p_type text,p_interest boolean) returns text language sql immutable set search_path=pg_catalog,pg_temp as $$
 select private.buildmap_request_hash(jsonb_build_array(p_request,btrim(coalesce(p_body,'')),p_type,coalesce(p_interest,false)))
$$;
revoke all on function private.buildmap_feedback_hash(uuid,text,text,boolean) from public,anon,authenticated;
create function private.buildmap_guard_feedback_admission() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid;hash text;n10 integer;n24 integer;
begin
 -- Existing maintenance/seed inserts without user session are unchanged.
 if auth.uid() is null then return new;end if;
 actor:=private.buildmap_write_actor();
 if actor is distinct from new.author_user_profile_id then raise exception using errcode='42501',message='Feedback author_user_profile_id must match the current user profile.';end if;
 -- A contributor may submit feedback, not select its own publication/review.
 if new.review_status is distinct from 'new' or new.visibility_status is distinct from 'internal_review' then raise exception using errcode='42501',message='feedback_initial_review_required';end if;
 if btrim(coalesce(new.body,''))='' or char_length(new.body)>4000 then raise exception using errcode='22023',message='invalid_feedback';end if;
 perform pg_advisory_xact_lock(hashtextextended('buildmap-feedback-admission:'||actor::text,0));
 hash:=private.buildmap_feedback_hash(new.feedback_request_id,new.body,new.feedback_type,new.tester_interest);
 -- Only the current author's expired admission logs are pruned.
 delete from private.buildmap_feedback_admissions where actor_user_profile_id=actor and admitted_at<now()-interval '25 hours';
 if exists(select 1 from private.buildmap_feedback_admissions where actor_user_profile_id=actor and payload_hash=hash and admitted_at>=now()-interval '5 minutes') then raise exception using errcode='23505',message='feedback_duplicate';end if;
 select count(*) filter(where admitted_at>=now()-interval '10 minutes'),count(*) filter(where admitted_at>=now()-interval '24 hours') into n10,n24 from private.buildmap_feedback_admissions where actor_user_profile_id=actor;
 if n10>=6 or n24>=40 then raise exception using errcode='P0001',message='feedback_rate_limited';end if;
 insert into private.buildmap_feedback_admissions(feedback_id,actor_user_profile_id,payload_hash)values(new.id,actor,hash);
 return new;
end $$;
create trigger buildmap_guard_feedback_admission before insert on public.feedbacks for each row execute function private.buildmap_guard_feedback_admission();
revoke all on function private.buildmap_guard_feedback_admission() from public,anon,authenticated;

create function public.submit_public_feedback_once(p_request_id uuid,p_public_slug text,p_feedback_request_id uuid,p_body text,p_tester_interest boolean) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid;hash text;result uuid;target_card uuid;b text:=btrim(coalesce(p_body,''));
begin
 actor:=private.buildmap_write_actor();
 if b='' or char_length(b)>4000 then raise exception using errcode='22023',message='invalid_feedback';end if;
 -- Keep the exact existing public/open/normal Decision and authenticated author boundary.
 select fr.change_card_id into target_card from public.feedback_requests fr join public.projects p on p.id=fr.project_id where fr.id=p_feedback_request_id and p.public_slug=p_public_slug and p.archived_at is null for share of fr,p;
 if not found then raise exception using errcode='42501',message='not_allowed';end if;
 if target_card is not null then perform 1 from public.change_cards where id=target_card for share;end if;
 if not public.can_insert_feedback(p_feedback_request_id,actor) then raise exception using errcode='42501',message='not_allowed';end if;
 perform pg_advisory_xact_lock(hashtextextended('buildmap-feedback-admission:'||actor::text,0));
 hash:=private.buildmap_feedback_hash(p_feedback_request_id,b,null,p_tester_interest);
 result:=private.buildmap_request_receipt(actor,'public_feedback',p_request_id,hash);
 if result is not null then return jsonb_build_object('ok',true,'id',result,'replayed',true);end if;
 select a.feedback_id into result from private.buildmap_feedback_admissions a join public.feedbacks f on f.id=a.feedback_id and f.author_user_profile_id=actor where a.actor_user_profile_id=actor and a.payload_hash=hash and a.admitted_at>=now()-interval '5 minutes' and f.archived_at is null order by a.admitted_at desc limit 1;
 -- Different request keys for the exact same recent feedback return the
 -- existing row without accruing unbounded retry receipts.
 if result is not null then return jsonb_build_object('ok',true,'id',result,'replayed',true);end if;
 insert into public.feedbacks(feedback_request_id,author_user_profile_id,body,feedback_type,tester_interest,review_status,visibility_status,public_author_display_mode)
 values(p_feedback_request_id,actor,b,null,coalesce(p_tester_interest,false),'new','internal_review','anonymous')returning id into result;
 insert into private.buildmap_write_receipts(actor_user_profile_id,operation,request_id,payload_hash,result_id)values(actor,'public_feedback',p_request_id,hash,result);
 return jsonb_build_object('ok',true,'id',result,'replayed',false);
end $$;
revoke all on function public.create_project_once(uuid,text,text),public.create_rough_note_once(uuid,uuid,text),public.submit_public_feedback_once(uuid,text,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.create_project_once(uuid,text,text),public.create_rough_note_once(uuid,uuid,text),public.submit_public_feedback_once(uuid,text,uuid,text,boolean) to authenticated;
commit;
