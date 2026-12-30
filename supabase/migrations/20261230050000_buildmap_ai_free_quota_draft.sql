-- Prepared for isolated QA only. Do not apply to production before AI consent/release.
begin;
create table private.buildmap_ai_policy(singleton boolean primary key default true check(singleton),enabled boolean not null default false,global_daily_reservations integer not null default 80 check(global_daily_reservations between 1 and 80),user_daily_reservations integer not null default 5 check(user_daily_reservations between 1 and 5),project_daily_reservations integer not null default 3 check(project_daily_reservations between 1 and 3),reserved_neurons integer not null default 100 check(reserved_neurons=100));
insert into private.buildmap_ai_policy(singleton) values(true);
create table private.buildmap_ai_leases(id uuid primary key default gen_random_uuid(),auth_user_id uuid not null,project_id uuid not null references public.projects(id) on delete cascade,note_id uuid not null references public.rough_notes(id) on delete cascade,source_hash text not null check(source_hash~'^[0-9a-f]{64}$'),prompt_version text not null,model text not null,day_utc date not null,status text not null check(status in('pending','succeeded','failed')),requested_at timestamptz not null default now(),expires_at timestamptz not null,finished_at timestamptz,result jsonb check(result is null or octet_length(result::text)<=24000),failure_code text check(failure_code is null or failure_code in('quota','model','schema','expired','internal')),ip_day_hash text check(ip_day_hash is null or ip_day_hash~'^[0-9a-f]{64}$'));
create unique index buildmap_ai_lease_active_cache on private.buildmap_ai_leases(note_id,source_hash,prompt_version,model) where status in('pending','succeeded');
create index buildmap_ai_daily on private.buildmap_ai_leases(day_utc,auth_user_id,project_id);
alter table private.buildmap_ai_policy enable row level security;
alter table private.buildmap_ai_leases enable row level security;
revoke all on private.buildmap_ai_policy,private.buildmap_ai_leases from public,anon,authenticated;
-- An authenticated user's canonical source is loaded only server-side. The model and policy are fixed.
create function public.reserve_buildmap_ai_capture(p_project_id uuid,p_note_id uuid,p_ip_day_hash text default null) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare uid uuid:=auth.uid(); d date:=(now() at time zone 'UTC')::date; pol private.buildmap_ai_policy%rowtype; src text; sh text; lease private.buildmap_ai_leases%rowtype; new_id uuid; model_name constant text:='@cf/zai-org/glm-4.7-flash'; prompt_ver constant text:='capture-v2-20261230';
begin
 if uid is null or not exists(select 1 from auth.users u where u.id=uid and u.email_confirmed_at is not null) then return jsonb_build_object('status','email_required');end if;
 if p_ip_day_hash is not null and p_ip_day_hash!~'^[0-9a-f]{64}$' then return jsonb_build_object('status','denied');end if;
 select n.body into src from public.rough_notes n join public.projects p on p.id=n.project_id join public.builder_profiles b on b.id=p.owner_builder_profile_id join public.user_profiles up on up.id=b.user_profile_id where p.id=p_project_id and n.id=p_note_id and n.author_builder_profile_id=b.id and up.auth_user_id=uid and p.archived_at is null and n.archived_at is null and n.converted_to_change_card_at is null;
 if src is null then return jsonb_build_object('status','denied');end if;
 if octet_length(src)>6000 then return jsonb_build_object('status','source_too_long');end if;
 sh:=encode(extensions.digest(convert_to(src,'UTF8'),'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended('buildmap-free-ai-quota:'||d::text,0));
 select * into pol from private.buildmap_ai_policy where singleton;
 if not found or not pol.enabled then return jsonb_build_object('status','disabled');end if;
 update private.buildmap_ai_leases set status='failed',failure_code='expired',finished_at=now() where note_id=p_note_id and status='pending' and expires_at<now();
 select * into lease from private.buildmap_ai_leases where note_id=p_note_id and source_hash=sh and prompt_version=prompt_ver and model=model_name and status in('pending','succeeded') limit 1;
 if found then return case when lease.status='succeeded' then jsonb_build_object('status','cached','result',lease.result) else jsonb_build_object('status','in_progress') end;end if;
 if (select count(*) from private.buildmap_ai_leases where day_utc=d)>=pol.global_daily_reservations then return jsonb_build_object('status','daily_global_limit');end if;
 if (select count(*) from private.buildmap_ai_leases where day_utc=d and auth_user_id=uid)>=pol.user_daily_reservations then return jsonb_build_object('status','daily_user_limit');end if;
 if (select count(*) from private.buildmap_ai_leases where day_utc=d and project_id=p_project_id)>=pol.project_daily_reservations then return jsonb_build_object('status','daily_project_limit');end if;
 if p_ip_day_hash is not null and (select count(*) from private.buildmap_ai_leases where day_utc=d and ip_day_hash=p_ip_day_hash and requested_at>now()-interval '1 minute')>=10 then return jsonb_build_object('status','rate_limited');end if;
 insert into private.buildmap_ai_leases(auth_user_id,project_id,note_id,source_hash,prompt_version,model,day_utc,status,expires_at,ip_day_hash) values(uid,p_project_id,p_note_id,sh,prompt_ver,model_name,d,'pending',now()+interval '3 minutes',p_ip_day_hash) returning id into new_id;
 return jsonb_build_object('status','reserved','lease_id',new_id,'source',src,'source_hash',sh,'model',model_name,'prompt_version',prompt_ver,'max_output_tokens',600);
end $$;
-- Only a trusted server with validated model result and internal signature may complete.
create function public.complete_buildmap_ai_capture(p_lease_id uuid,p_source_hash text,p_result jsonb,p_failure_code text default null) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare lease private.buildmap_ai_leases%rowtype; current_hash text;
begin
 select * into lease from private.buildmap_ai_leases where id=p_lease_id and status='pending' and expires_at>=now() for update;
 if not found or lease.source_hash is distinct from p_source_hash then return jsonb_build_object('ok',false);end if;
 select encode(extensions.digest(convert_to(n.body,'UTF8'),'sha256'),'hex') into current_hash from public.rough_notes n join public.projects p on p.id=n.project_id where n.id=lease.note_id and n.archived_at is null and n.converted_to_change_card_at is null and p.archived_at is null;
 if current_hash is distinct from lease.source_hash then update private.buildmap_ai_leases set status='failed',failure_code='internal',finished_at=now() where id=lease.id;return jsonb_build_object('ok',false);end if;
 if p_result is not null and p_failure_code is null and jsonb_typeof(p_result)='object' and octet_length(p_result::text)<=24000 then update private.buildmap_ai_leases set status='succeeded',result=p_result,finished_at=now() where id=lease.id;return jsonb_build_object('ok',true);end if;
 if p_result is null and p_failure_code in('quota','model','schema','expired','internal') then update private.buildmap_ai_leases set status='failed',failure_code=p_failure_code,finished_at=now() where id=lease.id;return jsonb_build_object('ok',true);end if;
 return jsonb_build_object('ok',false);
end $$;
revoke all on function public.reserve_buildmap_ai_capture(uuid,uuid,text),public.complete_buildmap_ai_capture(uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.reserve_buildmap_ai_capture(uuid,uuid,text) to authenticated;
grant execute on function public.complete_buildmap_ai_capture(uuid,text,jsonb,text) to service_role;
commit;
