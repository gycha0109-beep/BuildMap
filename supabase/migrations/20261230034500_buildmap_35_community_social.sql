-- Additive community social actions. No operating migration is authorized.
begin;
create table private.community_likes(
 update_id uuid not null references private.community_updates(id) on delete cascade,
 builder_id uuid not null references public.builder_profiles(id) on delete cascade,
 created_at timestamptz not null default now(),primary key(update_id,builder_id)
);
create index community_likes_actor on private.community_likes(builder_id,created_at desc);
create table private.community_social_actions(
 id bigint generated always as identity primary key,builder_id uuid not null references public.builder_profiles(id) on delete cascade,
 kind text not null check(kind in ('like','collaboration')),created_at timestamptz not null default now()
);
create index community_social_actions_actor_time on private.community_social_actions(builder_id,created_at desc);
create table private.community_collaborations(
 id uuid primary key default gen_random_uuid(),project_id uuid not null references private.community_projects(project_id) on delete cascade,
 sender_id uuid not null references public.builder_profiles(id) on delete cascade,
 receiver_id uuid not null references public.builder_profiles(id) on delete cascade,
 body text not null check(char_length(body) between 1 and 1000),request_id uuid not null,
 status text not null default 'pending' check(status in ('pending','accepted','declined','canceled')),
 created_at timestamptz not null default now(),responded_at timestamptz,
 unique(sender_id,request_id),unique(sender_id,project_id),check(sender_id<>receiver_id)
);
create index community_collaborations_sender on private.community_collaborations(sender_id,created_at desc);
create index community_collaborations_receiver on private.community_collaborations(receiver_id,created_at desc);
alter table private.community_likes enable row level security;
alter table private.community_social_actions enable row level security;
alter table private.community_collaborations enable row level security;
revoke all on private.community_likes,private.community_social_actions,private.community_collaborations from public,anon,authenticated;

create function private.community_social_rate(b uuid,k text) returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('community-social:'||b::text,0));
 if (select count(*) from private.community_social_actions where builder_id=b and created_at>now()-interval '10 minutes')>=50 or (select count(*) from private.community_social_actions where builder_id=b and created_at>now()-interval '1 day')>=200 or k='collaboration' and (select count(*) from private.community_social_actions where builder_id=b and kind=k and created_at>now()-interval '1 day')>=10 then raise exception using errcode='P0001',message='community_social_rate_limit';end if;
 -- Keep rate ledger bounded per active actor; no public exposure.
 delete from private.community_social_actions where builder_id=b and created_at<now()-interval '2 days';
 insert into private.community_social_actions(builder_id,kind) values(b,k);
end $$;
revoke all on function private.community_social_rate(uuid,text) from public,anon,authenticated;

create or replace function private.community_update_json(u private.community_updates,viewer uuid) returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select jsonb_build_object('id',u.id,'project_id',u.project_id,'builder_id',u.builder_id,'display_name',cp.display_name,'project_title',p.title,'update_type',u.update_type,'stage',u.stage,'body',u.body,'event_at',u.event_at,'published_at',u.published_at,'edited_at',u.edited_at,'comment_count',(select count(*) from private.community_comments c where c.update_id=u.id and private.community_comment_visible(c.id,viewer)),
 'like_count',(select count(*) from private.community_likes l where l.update_id=u.id and private.community_profile_visible(l.builder_id,viewer)),
 'liked_by_me',exists(select 1 from private.community_likes l where l.update_id=u.id and l.builder_id=viewer))
 from private.community_profiles cp join private.community_projects p on p.builder_id=cp.builder_id where cp.builder_id=u.builder_id and p.project_id=u.project_id
$$;
revoke all on function private.community_update_json(private.community_updates,uuid) from public,anon,authenticated;

create function public.community_like(p_update_id uuid,p_like boolean) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);owner_id uuid;u private.community_updates%rowtype;existing boolean;
begin
 if p_like is null or p_update_id is null then raise exception using errcode='22023',message='community_invalid_like';end if;
 select * into u from private.community_updates where id=p_update_id and deleted_at is null;
 if not found then raise exception using errcode='42501',message='community_target_unavailable';end if;
 owner_id:=u.builder_id;
 perform pg_advisory_xact_lock(hashtextextended('community-pair:'||least(b,owner_id)::text||':'||greatest(b,owner_id)::text,0));
 if p_like and (b=owner_id or not private.community_profile_visible(b,b) or not private.community_update_visible(p_update_id,b)) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 select exists(select 1 from private.community_likes where update_id=p_update_id and builder_id=b) into existing;
 if existing<>p_like then
  perform private.community_social_rate(b,'like');
  if p_like then insert into private.community_likes(update_id,builder_id) values(p_update_id,b) on conflict do nothing;
  else delete from private.community_likes where update_id=p_update_id and builder_id=b;end if;
 end if;
 return jsonb_build_object('ok',true,'liked_by_me',p_like,'like_count',case when private.community_update_visible(p_update_id,b) then (select count(*) from private.community_likes l where l.update_id=p_update_id and private.community_profile_visible(l.builder_id,b)) else 0 end);
end $$;

create function public.community_collaborate(p_project_id uuid,p_body text,p_request_id uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);owner_id uuid;txt text:=btrim(coalesce(p_body,''));r private.community_collaborations%rowtype;
begin
 if p_project_id is null or p_request_id is null or char_length(txt) not between 1 and 1000 then raise exception using errcode='22023',message='community_invalid_collaboration';end if;
 select builder_id into owner_id from private.community_projects where project_id=p_project_id;
 if owner_id is null or owner_id=b or not private.community_profile_visible(b,b) or not private.community_project_visible(p_project_id,b) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 perform pg_advisory_xact_lock(hashtextextended('community-pair:'||least(b,owner_id)::text||':'||greatest(b,owner_id)::text,0));
 if not private.community_profile_visible(b,b) or not private.community_project_visible(p_project_id,b) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 perform pg_advisory_xact_lock(hashtextextended('community-collab-request:'||b::text||':'||p_request_id::text,0));
 select * into r from private.community_collaborations where sender_id=b and request_id=p_request_id;
 if found then
  if r.project_id<>p_project_id or r.body<>txt then raise exception using errcode='23505',message='community_request_mismatch';end if;
  return jsonb_build_object('ok',true,'id',r.id,'status',r.status,'replayed',true);
 end if;
 select * into r from private.community_collaborations where sender_id=b and project_id=p_project_id;
 if found then raise exception using errcode='23505',message='community_collaboration_exists';end if;
 perform private.community_social_rate(b,'collaboration');
 insert into private.community_collaborations(project_id,sender_id,receiver_id,body,request_id)values(p_project_id,b,owner_id,txt,p_request_id) returning * into r;
 return jsonb_build_object('ok',true,'id',r.id,'status',r.status,'replayed',false);
end $$;

create function public.community_collaborations(p_limit integer default 30,p_before timestamptz default null,p_before_id uuid default null) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r jsonb;
begin
 if (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_cursor';end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]') into r from (
  select c.id,c.project_id,c.sender_id,c.receiver_id,sp.display_name as sender_name,rp.display_name as receiver_name,p.title as project_title,c.body,c.status,c.created_at,c.responded_at,case when c.sender_id=b then 'outgoing' else 'incoming' end as direction
  from private.community_collaborations c join private.community_projects p on p.project_id=c.project_id join private.community_profiles sp on sp.builder_id=c.sender_id join private.community_profiles rp on rp.builder_id=c.receiver_id
  where (c.sender_id=b or c.receiver_id=b) and private.community_project_visible(c.project_id,b) and private.community_profile_visible(c.sender_id,b) and private.community_profile_visible(c.receiver_id,b) and (p_before is null or (c.created_at,c.id)<(p_before,p_before_id))
  order by c.created_at desc,c.id desc limit private.community_limit(p_limit)
 )x;
 return r;
end $$;

create function public.community_respond_collaboration(p_collaboration_id uuid,p_accept boolean) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r private.community_collaborations%rowtype;desired text;
begin
 if p_accept is null or p_collaboration_id is null then raise exception using errcode='22023',message='community_invalid_collaboration';end if;
 select * into r from private.community_collaborations where id=p_collaboration_id and receiver_id=b;
 if not found then raise exception using errcode='42501',message='community_target_unavailable';end if;
 perform pg_advisory_xact_lock(hashtextextended('community-pair:'||least(b,r.sender_id)::text||':'||greatest(b,r.sender_id)::text,0));
 select * into r from private.community_collaborations where id=p_collaboration_id and receiver_id=b for update;
 if not private.community_project_visible(r.project_id,r.sender_id) or not private.community_profile_visible(r.sender_id,b) or not private.community_profile_visible(b,b) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 desired:=case when p_accept then 'accepted' else 'declined' end;
 if r.status=desired then return jsonb_build_object('ok',true,'id',r.id,'status',r.status,'replayed',true);end if;
 if r.status<>'pending' then raise exception using errcode='23505',message='community_collaboration_closed';end if;
 perform private.community_social_rate(b,'collaboration');
 update private.community_collaborations set status=desired,responded_at=now() where id=r.id;
 -- Acceptance records mutual interest only. Never creates project membership or access.
 return jsonb_build_object('ok',true,'id',r.id,'status',desired,'replayed',false);
end $$;

create function public.community_cancel_collaboration(p_collaboration_id uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r private.community_collaborations%rowtype;
begin
 select * into r from private.community_collaborations where id=p_collaboration_id and sender_id=b for update;
 if not found then raise exception using errcode='42501',message='community_target_unavailable';end if;
 if r.status='canceled' then return jsonb_build_object('ok',true,'id',r.id,'status',r.status,'replayed',true);end if;
 if r.status<>'pending' then raise exception using errcode='23505',message='community_collaboration_closed';end if;
 perform private.community_social_rate(b,'collaboration');
 update private.community_collaborations set status='canceled',responded_at=now() where id=r.id;
 return jsonb_build_object('ok',true,'id',r.id,'status','canceled','replayed',false);
end $$;
revoke all on function public.community_like(uuid,boolean),public.community_collaborate(uuid,text,uuid),public.community_collaborations(integer,timestamptz,uuid),public.community_respond_collaboration(uuid,boolean),public.community_cancel_collaboration(uuid) from public,anon,authenticated;
grant execute on function public.community_like(uuid,boolean),public.community_collaborate(uuid,text,uuid),public.community_collaborations(integer,timestamptz,uuid),public.community_respond_collaboration(uuid,boolean),public.community_cancel_collaboration(uuid) to authenticated;
commit;
