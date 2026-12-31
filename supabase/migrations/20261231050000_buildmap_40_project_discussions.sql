-- Additive member-only project discussions. Does NOT alter or grant existing
-- project/record/integration RLS, public community visibility or provider access.
begin;

create table private.project_discussion_spaces (
 project_id uuid primary key references public.projects(id) on delete cascade,
 shared_title text not null check(char_length(shared_title) between 1 and 120),
 created_at timestamptz not null default now()
);
create table private.project_discussion_members (
 project_id uuid not null references private.project_discussion_spaces(project_id) on delete cascade,
 builder_id uuid not null references public.builder_profiles(id) on delete cascade,
 role text not null check(role in ('reader','contributor')),
 status text not null default 'pending' check(status in ('pending','active','declined','revoked')),
 display_name text not null check(char_length(display_name) between 1 and 80),
 invited_at timestamptz not null default now(),
 responded_at timestamptz,
 primary key(project_id,builder_id)
);
create index project_discussion_members_actor on private.project_discussion_members(builder_id,status,project_id);
create table private.project_discussion_threads (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.projects(id) on delete cascade,
 author_id uuid not null references public.builder_profiles(id) on delete restrict,
 author_name text not null check(char_length(author_name) between 1 and 80),
 title text not null check(char_length(title) between 1 and 160),
 body text not null check(char_length(body) between 1 and 4000),
 kind text not null check(kind in ('question','task','feedback')),
 status text not null default 'open' check(status in ('open','resolved')),
 assignee_id uuid references public.builder_profiles(id) on delete set null,
 decision_id uuid references public.change_cards(id) on delete set null,
 note_id uuid references public.rough_notes(id) on delete set null,
 created_at timestamptz not null default now(),
 resolved_at timestamptz,
 unique(id,project_id)
);
create index project_discussion_threads_project on private.project_discussion_threads(project_id,created_at desc,id);
create table private.project_discussion_comments (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null,
 thread_id uuid not null,
 author_id uuid not null references public.builder_profiles(id) on delete restrict,
 author_name text not null check(char_length(author_name) between 1 and 80),
 body text not null check(char_length(body) between 1 and 2000),
 parent_id uuid,
 created_at timestamptz not null default now(),
 unique(id,thread_id),
 foreign key(thread_id,project_id) references private.project_discussion_threads(id,project_id) on delete cascade,
 foreign key(parent_id,thread_id) references private.project_discussion_comments(id,thread_id) on delete cascade
);
create index project_discussion_comments_thread on private.project_discussion_comments(thread_id,created_at,id);
create table private.project_discussion_receipts (
 builder_id uuid not null references public.builder_profiles(id) on delete cascade,
 operation text not null check(operation in ('create','comment')),
 request_id uuid not null,
 payload_hash text not null,
 result_id uuid not null,
 primary key(builder_id,operation,request_id)
);
create table private.project_discussion_events (
 id bigint generated always as identity primary key,
 project_id uuid not null references public.projects(id) on delete cascade,
 actor_id uuid not null references public.builder_profiles(id) on delete restrict,
 target_id uuid not null,
 action text not null check(action in ('invited','accepted','declined','revoked','reopened','resolved','assigned','unassigned')),
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index project_discussion_events_project on private.project_discussion_events(project_id,created_at desc,id);
do $$declare t text;begin
 foreach t in array array['project_discussion_spaces','project_discussion_members','project_discussion_threads','project_discussion_comments','project_discussion_receipts','project_discussion_events'] loop
 execute format('alter table private.%I enable row level security',t);
 execute format('revoke all on table private.%I from public,anon,authenticated',t);
 end loop;
end$$;
revoke all on sequence private.project_discussion_events_id_seq from public,anon,authenticated;

-- Derive every actor from auth.uid(); no client-supplied ownership identity.
create function private.project_discussion_role(p uuid,b uuid) returns text
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select case when core.owner_builder_profile_id=b then 'owner'
   when private.community_blocked(core.owner_builder_profile_id,b) then null
   when m.status='active' then m.role when m.status='pending' then 'pending' else null end
 from public.projects core
 left join private.project_discussion_members m on m.project_id=core.id and m.builder_id=b
 where core.id=p and b is not null
$$;
create function private.project_discussion_name(p uuid,b uuid) returns text
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select coalesce(nullif(m.display_name,''),nullif(cp.display_name,''),'프로젝트 소유자')
 from public.builder_profiles bp
 left join private.project_discussion_members m on m.project_id=p and m.builder_id=b
 left join private.community_profiles cp on cp.builder_id=b
 where bp.id=b
$$;
create function private.project_discussion_lock(p uuid) returns void
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 -- Serialize all discussion mutations for a project, including revoke.
 if p is null then raise exception using errcode='22023',message='invalid_project'; end if;
 perform pg_advisory_xact_lock(hashtextextended('project-discussion:'||p::text,0));
end$$;
create function private.project_discussion_active_assignee(p uuid,b uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select b is null or (exists (
  select 1 from public.builder_profiles bp join public.user_profiles up on up.id=bp.user_profile_id
  where bp.id=b and up.account_status='active'
 ) and private.project_discussion_role(p,b) in ('owner','contributor','reader'))
$$;
create function private.project_discussion_assert_write(p uuid,b uuid,p_manage boolean default false) returns text
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare r text;
begin
 perform private.project_discussion_lock(p);
 -- Lock archive/ownership state across the write.
 perform 1 from public.projects where id=p and archived_at is null for share;
 if not found then raise exception using errcode='42501',message='discussion_not_allowed'; end if;
 r:=private.project_discussion_role(p,b);
 if r is null or (p_manage and r<>'owner') or (not p_manage and r not in ('owner','contributor')) then
   raise exception using errcode='42501',message='discussion_not_allowed';
 end if;
 return r;
end$$;
create function private.project_discussion_receipt(b uuid,k text,req uuid,h text) returns uuid
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare prior private.project_discussion_receipts%rowtype;
begin
 if req is null then raise exception using errcode='22023',message='invalid_request_id'; end if;
 perform pg_advisory_xact_lock(hashtextextended('project-discussion-receipt:'||b::text||':'||k||':'||req::text,0));
 select * into prior from private.project_discussion_receipts where builder_id=b and operation=k and request_id=req;
 if not found then return null; end if;
 if prior.payload_hash is distinct from h then raise exception using errcode='22023',message='request_payload_changed'; end if;
 return prior.result_id;
end$$;
revoke all on function private.project_discussion_role(uuid,uuid),private.project_discussion_name(uuid,uuid),private.project_discussion_lock(uuid),private.project_discussion_active_assignee(uuid,uuid),private.project_discussion_assert_write(uuid,uuid,boolean),private.project_discussion_receipt(uuid,text,uuid,text) from public,anon,authenticated;

create function public.project_discussion_list() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r jsonb;
begin
 select coalesce(jsonb_agg(to_jsonb(x) order by x.title,x.id),'[]') into r from (
  select m.project_id id,sp.shared_title title,case when m.status='pending' then 'pending' else m.role end role,m.status,(p.archived_at is not null) archived
  from private.project_discussion_members m join private.project_discussion_spaces sp on sp.project_id=m.project_id
  join public.projects p on p.id=m.project_id
  where m.builder_id=b and m.status in ('pending','active') and private.project_discussion_role(m.project_id,b) is not null
 ) x;
 return r;
end$$;

create function public.project_discussion_read(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r text;core public.projects%rowtype;shared_title text;w boolean;mg boolean;ts jsonb:='[]';ms jsonb:='[]';candidates jsonb:='[]';inv jsonb;refs jsonb:=jsonb_build_object('decisions','[]'::jsonb,'notes','[]'::jsonb);
begin
 select * into core from public.projects where id=p_project_id;
 if not found then raise exception using errcode='42501',message='discussion_not_allowed';end if;
 r:=private.project_discussion_role(p_project_id,b);
 if r is null then raise exception using errcode='42501',message='discussion_not_allowed';end if;
 select s.shared_title into shared_title from private.project_discussion_spaces s where s.project_id=p_project_id;
 if r<>'owner' and shared_title is null then raise exception using errcode='42501',message='discussion_not_allowed'; end if;
 mg:=r='owner' and core.archived_at is null;
 w:=r in ('owner','contributor') and core.archived_at is null;
 if r='pending' then
  select jsonb_build_object('role',m.role,'status',m.status) into inv from private.project_discussion_members m where m.project_id=p_project_id and m.builder_id=b;
 else
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id),'[]') into ts from (
   select x.id,x.title,x.body,x.kind,x.status,x.author_id,x.author_name,x.assignee_id,
    case when x.assignee_id is null then null else private.project_discussion_name(p_project_id,x.assignee_id) end assignee_name,
    case when r='owner' and exists(select 1 from public.change_cards d where d.id=x.decision_id and d.project_id=p_project_id and d.archived_at is null) then x.decision_id else null end decision_id,
    case when r='owner' and exists(select 1 from public.rough_notes n where n.id=x.note_id and n.project_id=p_project_id and n.archived_at is null) then x.note_id else null end note_id,
    x.created_at,x.resolved_at, (w and coalesce(r='owner' or x.author_id=b or x.assignee_id=b,false)) "canManageStatus", mg "canAssign", (w and x.status='open') "canComment",
    (select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at,c.id),'[]') from (select z.id,z.body,z.author_id,z.author_name,z.parent_id,z.created_at from private.project_discussion_comments z where z.thread_id=x.id and z.project_id=p_project_id) c) comments
   from private.project_discussion_threads x where x.project_id=p_project_id
  ) t;
  select coalesce(jsonb_agg(to_jsonb(m) order by (m.role='owner') desc,m.display_name),'[]') into ms from (
   select core.owner_builder_profile_id builder_id,private.project_discussion_name(p_project_id,core.owner_builder_profile_id) display_name,'owner'::text role,'active'::text status
   union all
   select v.builder_id,v.display_name,v.role,v.status from private.project_discussion_members v where v.project_id=p_project_id and (r='owner' or v.status='active')
  ) m;
  if r='owner' then
   select coalesce(jsonb_agg(to_jsonb(c) order by c.display_name),'[]') into candidates from (
    select c.sender_id builder_id,cp.display_name from private.community_collaborations c
    join private.community_profiles cp on cp.builder_id=c.sender_id
    join public.builder_profiles bp on bp.id=c.sender_id join public.user_profiles up on up.id=bp.user_profile_id
    where c.project_id=p_project_id and c.receiver_id=b and c.status='accepted' and up.account_status='active'
     and not private.community_blocked(b,c.sender_id)
     and not exists(select 1 from private.project_discussion_members m where m.project_id=p_project_id and m.builder_id=c.sender_id and m.status in ('pending','active'))
   ) c;
   select jsonb_build_object('decisions',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'title',d.title) order by d.created_at desc) from public.change_cards d where d.project_id=p_project_id and d.archived_at is null),'[]'),
    'notes',coalesce((select jsonb_agg(jsonb_build_object('id',n.id,'title',left(n.body,120)) order by n.created_at desc) from public.rough_notes n where n.project_id=p_project_id and n.archived_at is null),'[]')) into refs;
  end if;
 end if;
 return jsonb_build_object('builderName',private.project_discussion_name(p_project_id,b),
 'project',jsonb_build_object('id',p_project_id,'title',case when r='owner' then core.title else shared_title end,
 'one_line_description',case when r='owner' then core.one_line_description else null end,
 'lifecycle_status',case when r='owner' then core.lifecycle_status else null end,
 'visibility_status',case when r='owner' then core.visibility_status else null end,'archived',core.archived_at is not null),
 'discussion',jsonb_build_object('builderId',b,'canManage',mg,'canWrite',w,'role',r,'threads',ts,'members',ms,'inviteCandidates',case when mg then candidates else '[]'::jsonb end,'invitation',inv,'references',refs,'archived',core.archived_at is not null));
end$$;

create function public.project_discussion_invite(p_project_id uuid,p_builder_id uuid,p_role text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);nm text;ttl text;old_status text;
begin
 perform private.project_discussion_assert_write(p_project_id,b,true);
 if p_role is null or p_role not in ('reader','contributor') or p_builder_id is null or p_builder_id=b then raise exception using errcode='22023',message='invalid_invite';end if;
 select cp.display_name,pr.title into nm,ttl from private.community_collaborations c
 join private.community_profiles cp on cp.builder_id=c.sender_id join private.community_projects pr on pr.project_id=c.project_id
 join public.builder_profiles bp on bp.id=c.sender_id join public.user_profiles up on up.id=bp.user_profile_id
 where c.project_id=p_project_id and c.sender_id=p_builder_id and c.receiver_id=b and c.status='accepted' and up.account_status='active' and not private.community_blocked(b,p_builder_id);
 if not found then raise exception using errcode='42501',message='accepted_collaboration_required';end if;
 select m.status into old_status from private.project_discussion_members m where m.project_id=p_project_id and m.builder_id=p_builder_id;
 if old_status in ('pending','active') then raise exception using errcode='23505',message='invitation_already_exists'; end if;
 insert into private.project_discussion_spaces(project_id,shared_title) values(p_project_id,ttl) on conflict(project_id) do nothing;
 insert into private.project_discussion_members(project_id,builder_id,role,status,display_name)
 values(p_project_id,p_builder_id,p_role,'pending',nm)
 on conflict(project_id,builder_id) do update set role=excluded.role,status='pending',display_name=excluded.display_name,invited_at=now(),responded_at=null;
 insert into private.project_discussion_events(project_id,actor_id,target_id,action,details) values(p_project_id,b,p_builder_id,'invited',jsonb_build_object('role',p_role));
 return jsonb_build_object('ok',true,'status','pending');
end$$;

create function public.project_discussion_respond(p_project_id uuid,p_accept boolean) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r text;desired text;prior text;
begin
 if p_accept is null then raise exception using errcode='22023',message='invalid_invite_response';end if;
 perform private.project_discussion_lock(p_project_id);
 perform 1 from public.projects where id=p_project_id and archived_at is null for share;
 if not found then raise exception using errcode='42501',message='discussion_not_allowed';end if;
 r:=private.project_discussion_role(p_project_id,b);
 if r is distinct from 'pending' then raise exception using errcode='42501',message='no_pending_invitation';end if;
 desired:=case when p_accept then 'active' else 'declined' end;
 update private.project_discussion_members set status=desired,responded_at=now() where project_id=p_project_id and builder_id=b and status='pending';
 if not found then raise exception using errcode='42501',message='no_pending_invitation';end if;
 insert into private.project_discussion_events(project_id,actor_id,target_id,action) values(p_project_id,b,b,case when p_accept then 'accepted' else 'declined' end);
 return jsonb_build_object('ok',true,'status',desired);
end$$;

create function public.project_discussion_revoke(p_project_id uuid,p_builder_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);self_leave boolean:=false;
begin
 perform private.project_discussion_lock(p_project_id);
 -- Owners may revoke even archived discussions. A member may always withdraw
 -- their own active consent, including while archived or blocked.
 if private.project_discussion_role(p_project_id,b) is distinct from 'owner' then
  self_leave:=p_builder_id=b and exists(select 1 from private.project_discussion_members m where m.project_id=p_project_id and m.builder_id=b and m.status='active');
  if not coalesce(self_leave,false) then raise exception using errcode='42501',message='discussion_not_allowed';end if;
 end if;
 update private.project_discussion_members set status='revoked',responded_at=now() where project_id=p_project_id and builder_id=p_builder_id and (status='active' or (not self_leave and status='pending'));
 if not found then raise exception using errcode='42501',message='no_member';end if;
 update private.project_discussion_threads set assignee_id=null where project_id=p_project_id and assignee_id=p_builder_id;
 insert into private.project_discussion_events(project_id,actor_id,target_id,action,details) values(p_project_id,b,p_builder_id,'revoked',jsonb_build_object('self_leave',self_leave));
 return jsonb_build_object('ok',true,'status','revoked');
end$$;

create function public.project_discussion_create(p_project_id uuid,p_title text,p_body text,p_kind text,p_assignee_id uuid,p_decision_id uuid,p_note_id uuid,p_request_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r text;result uuid;h text;ttl text:=btrim(coalesce(p_title,''));body_text text:=btrim(coalesce(p_body,''));
begin
 r:=private.project_discussion_assert_write(p_project_id,b,false);
 if char_length(ttl) not between 1 and 160 or char_length(body_text) not between 1 and 4000 or p_kind is null or p_kind not in ('question','task','feedback') then raise exception using errcode='22023',message='invalid_discussion';end if;
 if p_assignee_id is not null and (not coalesce(private.project_discussion_active_assignee(p_project_id,p_assignee_id),false) or (r<>'owner' and p_assignee_id<>b)) then raise exception using errcode='42501',message='invalid_assignee';end if;
 if (p_decision_id is not null or p_note_id is not null) and r<>'owner' then raise exception using errcode='42501',message='owner_reference_only';end if;
 if p_decision_id is not null and not exists(select 1 from public.change_cards d where d.id=p_decision_id and d.project_id=p_project_id and d.archived_at is null) then raise exception using errcode='42501',message='invalid_reference';end if;
 if p_note_id is not null and not exists(select 1 from public.rough_notes n where n.id=p_note_id and n.project_id=p_project_id and n.archived_at is null) then raise exception using errcode='42501',message='invalid_reference';end if;
 h:=private.buildmap_request_hash(jsonb_build_array(p_project_id,ttl,body_text,p_kind,p_assignee_id,p_decision_id,p_note_id));
 result:=private.project_discussion_receipt(b,'create',p_request_id,h);
 if result is not null then return jsonb_build_object('ok',true,'id',result,'replayed',true);end if;
 insert into private.project_discussion_threads(project_id,author_id,author_name,title,body,kind,assignee_id,decision_id,note_id)
 values(p_project_id,b,private.project_discussion_name(p_project_id,b),ttl,body_text,p_kind,p_assignee_id,p_decision_id,p_note_id) returning id into result;
 insert into private.project_discussion_receipts values(b,'create',p_request_id,h,result);
 return jsonb_build_object('ok',true,'id',result,'replayed',false);
end$$;

create function public.project_discussion_comment(p_project_id uuid,p_thread_id uuid,p_body text,p_parent_id uuid,p_request_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);result uuid;h text;body_text text:=btrim(coalesce(p_body,''));st text;
begin
 perform private.project_discussion_assert_write(p_project_id,b,false);
 if char_length(body_text) not between 1 and 2000 then raise exception using errcode='22023',message='invalid_comment';end if;
 select status into st from private.project_discussion_threads where id=p_thread_id and project_id=p_project_id;
 if not found then raise exception using errcode='42501',message='discussion_not_allowed';end if;
 if p_parent_id is not null and not exists(select 1 from private.project_discussion_comments c where c.id=p_parent_id and c.thread_id=p_thread_id and c.project_id=p_project_id) then raise exception using errcode='42501',message='invalid_parent';end if;
 h:=private.buildmap_request_hash(jsonb_build_array(p_project_id,p_thread_id,body_text,p_parent_id));
 result:=private.project_discussion_receipt(b,'comment',p_request_id,h);
 if result is not null then return jsonb_build_object('ok',true,'id',result,'replayed',true);end if;
 if st<>'open' then raise exception using errcode='42501',message='discussion_resolved';end if;
 insert into private.project_discussion_comments(project_id,thread_id,author_id,author_name,body,parent_id)
 values(p_project_id,p_thread_id,b,private.project_discussion_name(p_project_id,b),body_text,p_parent_id) returning id into result;
 insert into private.project_discussion_receipts values(b,'comment',p_request_id,h,result);
 return jsonb_build_object('ok',true,'id',result,'replayed',false);
end$$;

create function public.project_discussion_status(p_project_id uuid,p_thread_id uuid,p_status text,p_assignee_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r text;t private.project_discussion_threads%rowtype;
begin
 r:=private.project_discussion_assert_write(p_project_id,b,false);
 if p_status is null or p_status not in ('open','resolved') then raise exception using errcode='22023',message='invalid_status';end if;
 select * into t from private.project_discussion_threads where id=p_thread_id and project_id=p_project_id;
 if not found then raise exception using errcode='42501',message='discussion_not_allowed';end if;
 if r<>'owner' and ((t.author_id<>b and t.assignee_id is distinct from b) or p_assignee_id is distinct from t.assignee_id) then raise exception using errcode='42501',message='discussion_not_allowed';end if;
 if p_assignee_id is not null and p_assignee_id is distinct from t.assignee_id and not coalesce(private.project_discussion_active_assignee(p_project_id,p_assignee_id),false) then raise exception using errcode='42501',message='invalid_assignee';end if;
 update private.project_discussion_threads set status=p_status,assignee_id=p_assignee_id,resolved_at=case when p_status='resolved' then coalesce(resolved_at,now()) else null end where id=p_thread_id;
 if p_status is distinct from t.status then insert into private.project_discussion_events(project_id,actor_id,target_id,action) values(p_project_id,b,p_thread_id,case when p_status='resolved' then 'resolved' else 'reopened' end);end if;
 if p_assignee_id is distinct from t.assignee_id then insert into private.project_discussion_events(project_id,actor_id,target_id,action,details) values(p_project_id,b,p_thread_id,case when p_assignee_id is null then 'unassigned' else 'assigned' end,jsonb_build_object('assignee_id',p_assignee_id));end if;
 return jsonb_build_object('ok',true,'id',p_thread_id,'status',p_status);
end$$;

revoke all on function public.project_discussion_list(),public.project_discussion_read(uuid),public.project_discussion_invite(uuid,uuid,text),public.project_discussion_respond(uuid,boolean),public.project_discussion_revoke(uuid,uuid),public.project_discussion_create(uuid,text,text,text,uuid,uuid,uuid,uuid),public.project_discussion_comment(uuid,uuid,text,uuid,uuid),public.project_discussion_status(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.project_discussion_list(),public.project_discussion_read(uuid),public.project_discussion_invite(uuid,uuid,text),public.project_discussion_respond(uuid,boolean),public.project_discussion_revoke(uuid,uuid),public.project_discussion_create(uuid,text,text,text,uuid,uuid,uuid,uuid),public.project_discussion_comment(uuid,uuid,text,uuid,uuid),public.project_discussion_status(uuid,uuid,text,uuid) to authenticated;
commit;
