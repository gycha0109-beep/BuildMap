-- Additive Execution Map vertical slice. Do not apply to production until separately approved.
begin;
create table public.em_roadmap_revisions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete restrict,
  revision_no integer not null check(revision_no>0),
  title text not null check(char_length(title) between 1 and 200),
  approved_by uuid not null references auth.users(id) on delete restrict,
  approved_at timestamptz not null default now(),
  unique(project_id,revision_no), unique(id,project_id)
);
create table public.em_milestones (
  id uuid primary key default gen_random_uuid(),
  revision_id uuid not null,
  project_id uuid not null,
  position integer not null check(position>0),
  title text not null check(char_length(title) between 1 and 200),
  weight integer not null check(weight between 1 and 1000),
  foreign key(revision_id,project_id) references public.em_roadmap_revisions(id,project_id) on delete restrict,
  unique(id,revision_id,project_id), unique(revision_id,position)
);
create table public.em_criteria (
  id uuid primary key default gen_random_uuid(),
  milestone_id uuid not null,
  revision_id uuid not null,
  project_id uuid not null,
  position integer not null check(position>0),
  title text not null check(char_length(title) between 1 and 500),
  required boolean not null,
  source text not null check(source in ('manual','github')),
  foreign key(milestone_id,revision_id,project_id) references public.em_milestones(id,revision_id,project_id) on delete restrict,
  unique(id,revision_id,project_id),unique(milestone_id,position)
);
create table public.em_evidence (
  id uuid primary key default gen_random_uuid(),
  criterion_id uuid not null,
  revision_id uuid not null,
  project_id uuid not null,
  source text not null check(source='manual'),
  outcome text not null check(outcome in ('PASS','FAIL')),
  reason text not null check(char_length(reason) between 1 and 2000),
  recorded_by uuid not null references auth.users(id) on delete restrict,
  recorded_at timestamptz not null default clock_timestamp(),
  foreign key(criterion_id,revision_id,project_id) references public.em_criteria(id,revision_id,project_id) on delete restrict
);
create index em_evidence_latest on public.em_evidence(criterion_id,recorded_at desc,id desc);
create table public.em_review_receipts (
  id uuid primary key default gen_random_uuid(),
  criterion_id uuid not null,
  revision_id uuid not null,
  project_id uuid not null,
  evidence_id uuid references public.em_evidence(id) on delete restrict,
  finding text not null check(finding in ('FAIL','UNKNOWN')),
  acknowledged_by uuid not null references auth.users(id) on delete restrict,
  acknowledged_at timestamptz not null default clock_timestamp(),
  foreign key(criterion_id,revision_id,project_id) references public.em_criteria(id,revision_id,project_id) on delete restrict,
  unique nulls not distinct(criterion_id,evidence_id)
);
do $$declare t text; begin
  foreach t in array array['em_roadmap_revisions','em_milestones','em_criteria','em_evidence','em_review_receipts'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy em_owner_read on public.%I for select to authenticated using(public.is_project_owner(project_id))',t);
  end loop;
end$$;
create function public.em_approve_roadmap(p_project_id uuid,p_title text,p_milestones jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare r uuid; mid uuid; m jsonb; c jsonb; n integer; mp integer:=0; cp integer;
begin
  if auth.uid() is null or not public.is_project_owner(p_project_id) then raise exception 'project not owned' using errcode='42501'; end if;
  if p_title is null or char_length(trim(p_title)) not between 1 and 200 or
    jsonb_typeof(p_milestones) is distinct from 'array' then raise exception 'invalid roadmap'; end if;
  if jsonb_array_length(p_milestones) not between 1 and 50 then raise exception 'invalid milestone count'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_project_id::text,0));
  select coalesce(max(revision_no),0)+1 into n from public.em_roadmap_revisions where project_id=p_project_id;
  insert into public.em_roadmap_revisions(project_id,revision_no,title,approved_by) values(p_project_id,n,trim(p_title),auth.uid()) returning id into r;
  for m in select value from jsonb_array_elements(p_milestones) loop
    if jsonb_typeof(m) is distinct from 'object' or jsonb_typeof(m->'criteria') is distinct from 'array' or
      jsonb_typeof(m->'weight') is distinct from 'number' or jsonb_typeof(m->'title') is distinct from 'string' then raise exception 'invalid milestone'; end if;
    if jsonb_array_length(m->'criteria') not between 1 and 50 or not exists(select 1 from jsonb_array_elements(m->'criteria') e where e->'required'='true'::jsonb) then raise exception 'required criterion missing'; end if;
    if (m->>'weight') !~ '^[0-9]+$' then raise exception 'invalid weight'; end if;
    mp:=mp+1;
    insert into public.em_milestones(revision_id,project_id,position,title,weight) values(r,p_project_id,mp,trim(m->>'title'),(m->>'weight')::integer) returning id into mid;
    cp:=0;
    for c in select value from jsonb_array_elements(m->'criteria') loop
      if jsonb_typeof(c->'required') is distinct from 'boolean' or jsonb_typeof(c->'title') is distinct from 'string' or jsonb_typeof(c->'source') is distinct from 'string' then raise exception 'invalid criterion'; end if;
      cp:=cp+1;
      insert into public.em_criteria(milestone_id,revision_id,project_id,position,title,required,source) values(mid,r,p_project_id,cp,trim(c->>'title'),(c->>'required')::boolean,c->>'source');
    end loop;
  end loop;
  return r;
end$$;
create function public.em_record_manual_evidence(p_criterion_id uuid,p_outcome text,p_reason text)
returns uuid language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c public.em_criteria%rowtype; eid uuid;
begin
  select * into c from public.em_criteria where id=p_criterion_id;
  if c.id is null or auth.uid() is null or not public.is_project_owner(c.project_id) then raise exception 'criterion unavailable' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(c.project_id::text,0));
  if c.source<>'manual' then raise exception 'independent evidence required' using errcode='42501'; end if;
  if not exists(select 1 from public.em_roadmap_revisions r where r.id=c.revision_id and r.revision_no=(select max(x.revision_no) from public.em_roadmap_revisions x where x.project_id=c.project_id)) then raise exception 'historical revision immutable'; end if;
  if p_outcome is null or p_outcome not in ('PASS','FAIL') or p_reason is null or char_length(trim(p_reason)) not between 1 and 2000 then raise exception 'invalid evidence'; end if;
  insert into public.em_evidence(criterion_id,revision_id,project_id,source,outcome,reason,recorded_by)
    values(c.id,c.revision_id,c.project_id,'manual',p_outcome,trim(p_reason),auth.uid()) returning id into eid;
  return eid;
end$$;
create view public.em_criterion_status with (security_invoker=true) as
select c.*,coalesce(e.outcome,'UNKNOWN') as state,e.id as evidence_id,e.reason,e.recorded_at
from public.em_criteria c
left join lateral (select x.* from public.em_evidence x where x.criterion_id=c.id order by x.recorded_at desc,x.id desc limit 1) e on true;
create view public.em_progress with (security_invoker=true) as
with milestone_states as (
 select m.id,m.project_id,m.revision_id,m.weight,
 count(s.id) filter(where s.required) as required_count,
 count(s.id) filter(where s.required and s.state='PASS') as passed_count,
 count(s.id) filter(where s.required and s.state='UNKNOWN') as unknown_count
 from public.em_milestones m left join public.em_criterion_status s on s.milestone_id=m.id group by m.id
)
select r.id revision_id,r.project_id,r.revision_no,r.title,
 case when count(m.id)>0 and bool_and(m.required_count>0) then 'CALCULABLE' else 'NOT_CALCULABLE' end state,
 case when count(m.id)>0 and bool_and(m.required_count>0) then round(100.0*coalesce(sum(m.weight) filter(where m.required_count=m.passed_count),0)/nullif(sum(m.weight),0),2) end percent,
 coalesce(sum(m.required_count),0) required_count,coalesce(sum(m.passed_count),0) passed_count,coalesce(sum(m.unknown_count),0) unknown_count
from public.em_roadmap_revisions r left join milestone_states m on m.revision_id=r.id group by r.id;
create view public.em_review_inbox with (security_invoker=true) as
select s.id criterion_id,s.project_id,s.revision_id,s.title,s.source,s.state,s.evidence_id,s.reason,
 a.acknowledged_at
from public.em_criterion_status s left join public.em_review_receipts a
 on a.criterion_id=s.id and a.evidence_id is not distinct from s.evidence_id
where s.required and s.state in ('UNKNOWN','FAIL');
create function public.em_acknowledge_finding(p_criterion_id uuid,p_expected_evidence_id uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare z record; rid uuid; c public.em_criteria%rowtype;
begin
  select * into c from public.em_criteria where id=p_criterion_id;
  if c.id is null or auth.uid() is null or not public.is_project_owner(c.project_id) then raise exception 'criterion unavailable' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(c.project_id::text,0));
  if not exists(select 1 from public.em_roadmap_revisions r where r.id=c.revision_id and r.revision_no=(select max(x.revision_no) from public.em_roadmap_revisions x where x.project_id=c.project_id)) then raise exception 'historical revision immutable'; end if;
  select * into z from public.em_criterion_status where id=p_criterion_id;
  if not z.required or z.state not in ('FAIL','UNKNOWN') or z.evidence_id is distinct from p_expected_evidence_id then raise exception 'finding changed'; end if;
  insert into public.em_review_receipts(criterion_id,revision_id,project_id,evidence_id,finding,acknowledged_by)
    values(c.id,c.revision_id,c.project_id,z.evidence_id,z.state,auth.uid())
    on conflict(criterion_id,evidence_id) do nothing returning id into rid;
  if rid is null then select id into rid from public.em_review_receipts where criterion_id=c.id and evidence_id is not distinct from p_expected_evidence_id; end if;
  return rid;
end$$;
revoke all on public.em_criterion_status,public.em_progress,public.em_review_inbox from public,anon,authenticated;
grant select on public.em_criterion_status,public.em_progress,public.em_review_inbox to authenticated;
revoke all on function public.em_approve_roadmap(uuid,text,jsonb),public.em_record_manual_evidence(uuid,text,text),public.em_acknowledge_finding(uuid,uuid) from public,anon,authenticated;
grant execute on function public.em_approve_roadmap(uuid,text,jsonb),public.em_record_manual_evidence(uuid,text,text),public.em_acknowledge_finding(uuid,uuid) to authenticated;
commit;
