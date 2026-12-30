-- Private in-app inbox, generated only by existing successful community actions.
begin;
alter table private.community_comments add column parent_comment_id uuid references private.community_comments(id) on delete cascade;
alter table private.community_comments add constraint community_comment_no_self_parent check(parent_comment_id is null or parent_comment_id<>id);
create index community_comments_parent on private.community_comments(parent_comment_id) where parent_comment_id is not null;
-- One level only; hiding/deleting/ blocking a parent also hides its replies.
create or replace function private.community_comment_visible(c uuid,viewer uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from private.community_comments x where x.id=c and x.deleted_at is null and x.hidden_at is null and x.moderation_hidden_at is null and private.community_project_visible(x.project_id,viewer) and private.community_profile_visible(x.builder_id,viewer) and (x.update_id is null or private.community_update_visible(x.update_id,viewer)) and
 (x.parent_comment_id is null or exists(select 1 from private.community_comments q where q.id=x.parent_comment_id and q.parent_comment_id is null and q.project_id=x.project_id and q.update_id is not distinct from x.update_id and q.deleted_at is null and q.hidden_at is null and q.moderation_hidden_at is null and private.community_profile_visible(q.builder_id,viewer))))
$$;
create or replace function public.community_write_comment(p_project_id uuid,p_update_id uuid,p_comment_id uuid,p_body text,p_request_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);txt text:=btrim(coalesce(p_body,''));h text;r uuid;c private.community_comments%rowtype;n10 integer;n24 integer;owner_id uuid;
begin
 if txt='' or char_length(txt)>1000 then raise exception using errcode='22023',message='community_invalid_comment';end if;
 if not private.community_profile_visible(b,b) or not private.community_project_visible(p_project_id,b) or p_update_id is not null and not exists(select 1 from private.community_updates where id=p_update_id and project_id=p_project_id and private.community_update_visible(id,b)) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 select builder_id into owner_id from private.community_projects where project_id=p_project_id;
 perform pg_advisory_xact_lock(hashtextextended('community-pair:'||least(b,owner_id)::text||':'||greatest(b,owner_id)::text,0));
 perform 1 from public.projects where id=p_project_id for share;
 perform 1 from private.community_projects where project_id=p_project_id for share;
 if p_update_id is not null then perform 1 from private.community_updates where id=p_update_id for share;end if;
 if not private.community_profile_visible(b,b) or not private.community_project_visible(p_project_id,b) or p_update_id is not null and not private.community_update_visible(p_update_id,b) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 h:=private.buildmap_request_hash(jsonb_build_array(p_project_id,p_update_id,p_comment_id,txt));
 r:=private.community_receipt(b,'comment',p_request_id,h);
 if r is not null then return jsonb_build_object('ok',true,'id',r,'replayed',true);end if;
 perform private.community_write_rate(b);
 if p_comment_id is not null then
  select * into c from private.community_comments where id=p_comment_id and project_id=p_project_id and builder_id=b and update_id is not distinct from p_update_id and deleted_at is null and hidden_at is null and private.community_comment_visible(id,b) for update;
  if not found then raise exception using errcode='42501',message='community_comment_owner_required';end if;
  update private.community_comments set body=txt,edited_at=now() where id=c.id;r:=c.id;
 else
  perform pg_advisory_xact_lock(hashtextextended('community-comment-rate:'||b::text,0));
  select id into r from private.community_comments where builder_id=b and project_id=p_project_id and update_id is not distinct from p_update_id and parent_comment_id is null and body=txt and published_at>=now()-interval '5 minutes' and deleted_at is null and hidden_at is null order by published_at desc limit 1;
  if r is not null then return jsonb_build_object('ok',true,'id',r,'replayed',true);end if;
  select count(*) filter(where published_at>=now()-interval '10 minutes'),count(*) filter(where published_at>=now()-interval '24 hours') into n10,n24 from private.community_comments where builder_id=b and published_at>=now()-interval '24 hours';
  if n10>=10 or n24>=50 then raise exception using errcode='P0001',message='community_comment_rate_limit';end if;
  insert into private.community_comments(project_id,update_id,builder_id,body)values(p_project_id,p_update_id,b,txt)returning id into r;
 end if;
 insert into private.community_write_receipts(builder_id,kind,request_id,payload_hash,result_id)values(b,'comment',p_request_id,h,r);
 return jsonb_build_object('ok',true,'id',r,'replayed',false);
end $$;
create or replace function public.community_comments(p_project_id uuid,p_update_id uuid default null,p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 20) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare v uuid:=private.community_actor(false);r jsonb;
begin
 if (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_cursor';end if;
 if not private.community_project_visible(p_project_id,v) or p_update_id is not null and not exists(select 1 from private.community_updates where id=p_update_id and project_id=p_project_id and private.community_update_visible(id,v)) then return '[]';end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.published_at desc,x.id desc),'[]') into r from
 (select c.id,c.project_id,c.update_id,c.builder_id,p.display_name,c.body,c.published_at,c.edited_at,c.parent_comment_id
 from private.community_comments c join private.community_profiles p on p.builder_id=c.builder_id
 where c.project_id=p_project_id and c.update_id is not distinct from p_update_id and private.community_comment_visible(c.id,v)
 and (p_before is null or (c.published_at,c.id)<(p_before,p_before_id)) order by c.published_at desc,c.id desc limit private.community_limit(p_limit))x;
 return r;
end $$;
create function public.community_reply_comment(p_parent_comment_id uuid,p_body text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);txt text:=btrim(coalesce(p_body,''));c private.community_comments%rowtype;owner_id uuid;peer uuid;h text;r uuid;n10 integer;n24 integer;
begin
 if p_parent_comment_id is null or txt='' or char_length(txt)>1000 then raise exception using errcode='22023',message='community_invalid_comment';end if;
 select * into c from private.community_comments where id=p_parent_comment_id and parent_comment_id is null;
 if not found or not private.community_profile_visible(b,b) or not private.community_comment_visible(c.id,b) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 select builder_id into owner_id from private.community_projects where project_id=c.project_id;
 -- Consistent pair lock ordering; same lock used by block operations.
 for peer in select distinct q from unnest(array[owner_id,c.builder_id]) q where q is not null order by q loop
  perform pg_advisory_xact_lock(hashtextextended('community-pair:'||least(b,peer)::text||':'||greatest(b,peer)::text,0));
 end loop;
 perform 1 from public.projects where id=c.project_id for share;
 perform 1 from private.community_projects where project_id=c.project_id for share;
 if c.update_id is not null then perform 1 from private.community_updates where id=c.update_id for share;end if;
 perform 1 from private.community_comments where id=c.id for share;
 if not private.community_profile_visible(b,b) or not private.community_comment_visible(c.id,b) then raise exception using errcode='42501',message='community_target_unavailable';end if;
 h:=private.buildmap_request_hash(jsonb_build_array('reply',c.id,txt));
 r:=private.community_receipt(b,'comment',p_request_id,h);
 if r is not null then return jsonb_build_object('ok',true,'id',r,'replayed',true);end if;
 perform private.community_write_rate(b);
 perform pg_advisory_xact_lock(hashtextextended('community-comment-rate:'||b::text,0));
 select id into r from private.community_comments where builder_id=b and parent_comment_id=c.id and body=txt and published_at>=now()-interval '5 minutes' and deleted_at is null and hidden_at is null and moderation_hidden_at is null order by published_at desc limit 1;
 if r is not null then return jsonb_build_object('ok',true,'id',r,'replayed',true);end if;
 select count(*) filter(where published_at>=now()-interval '10 minutes'),count(*) filter(where published_at>=now()-interval '24 hours') into n10,n24 from private.community_comments where builder_id=b and published_at>=now()-interval '24 hours';
 if n10>=10 or n24>=50 then raise exception using errcode='P0001',message='community_comment_rate_limit';end if;
 insert into private.community_comments(project_id,update_id,builder_id,body,parent_comment_id) values(c.project_id,c.update_id,b,txt,c.id) returning id into r;
 insert into private.community_write_receipts(builder_id,kind,request_id,payload_hash,result_id) values(b,'comment',p_request_id,h,r);
 return jsonb_build_object('ok',true,'id',r,'replayed',false);
end $$;
revoke all on function public.community_reply_comment(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.community_reply_comment(uuid,text,uuid) to authenticated;
create table private.community_notifications(
 id uuid primary key default gen_random_uuid(),
 recipient_id uuid not null references public.builder_profiles(id) on delete cascade,
 actor_id uuid not null references public.builder_profiles(id) on delete cascade,
 kind text not null check(kind in ('comment','reply','like','collaboration_requested','collaboration_accepted','collaboration_declined')),
 project_id uuid not null references private.community_projects(project_id) on delete cascade,
 target_id uuid not null,
 update_id uuid references private.community_updates(id) on delete cascade,
 comment_id uuid references private.community_comments(id) on delete cascade,
 collaboration_id uuid references private.community_collaborations(id) on delete cascade,
 created_at timestamptz not null default now(),
 read_at timestamptz,
 unique(recipient_id,actor_id,kind,target_id),
 check(recipient_id<>actor_id),
 check((kind in ('comment','reply') and comment_id=target_id and comment_id is not null and collaboration_id is null)
 or (kind='like' and update_id=target_id and update_id is not null and comment_id is null and collaboration_id is null)
 or (kind in ('collaboration_requested','collaboration_accepted','collaboration_declined') and collaboration_id=target_id and collaboration_id is not null and update_id is null and comment_id is null))
);
create index community_notifications_inbox on private.community_notifications(recipient_id,created_at desc,id desc);
create index community_notifications_unread on private.community_notifications(recipient_id,created_at desc,id desc) where read_at is null;
alter table private.community_notifications enable row level security;
revoke all on private.community_notifications from public,anon,authenticated;

-- A bounded, recipient-serialized insertion means repeated toggles cannot create
-- new notifications or reset read_at while an event is retained. There is no
-- direct client write permission and no historical backfill.
create function private.community_emit_notification(recipient uuid,actor uuid,k text,p uuid,t uuid,u uuid,c uuid,co uuid)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if recipient is null or actor is null or recipient=actor then return;end if;
 if not private.community_profile_visible(actor,recipient) or not private.community_profile_visible(recipient,recipient) or not private.community_project_visible(p,recipient) then return;end if;
 perform pg_advisory_xact_lock(hashtextextended('community-notification:'||recipient::text,0));
 delete from private.community_notifications n where n.recipient_id=recipient and n.created_at<now()-interval '90 days';
 insert into private.community_notifications(recipient_id,actor_id,kind,project_id,target_id,update_id,comment_id,collaboration_id)
 values(recipient,actor,k,p,t,u,c,co) on conflict(recipient_id,actor_id,kind,target_id) do nothing;
 delete from private.community_notifications n where n.recipient_id=recipient and n.id in (
 select x.id from private.community_notifications x where x.recipient_id=recipient order by x.created_at desc,x.id desc offset 500
 );
end $$;

create function private.community_notify_comment() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare owner_id uuid;parent_author uuid;recipient uuid;
begin
 select builder_id into owner_id from private.community_projects where project_id=new.project_id;
 if new.parent_comment_id is not null then select builder_id into parent_author from private.community_comments where id=new.parent_comment_id;end if;
 for recipient in select distinct q from unnest(array[owner_id,parent_author]) q where q is not null and q<>new.builder_id order by q loop
  perform private.community_emit_notification(recipient,new.builder_id,case when recipient=parent_author then 'reply' else 'comment' end,new.project_id,new.id,new.update_id,new.id,null);
 end loop;
 return new;
end $$;
create trigger community_notify_comment after insert on private.community_comments for each row execute function private.community_notify_comment();

create function private.community_notify_like() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare u private.community_updates%rowtype;
begin
 select * into u from private.community_updates where id=new.update_id;
 if found then perform private.community_emit_notification(u.builder_id,new.builder_id,'like',u.project_id,u.id,u.id,null,null);end if;
 return new;
end $$;
create trigger community_notify_like after insert on private.community_likes for each row execute function private.community_notify_like();

create function private.community_notify_collaboration() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if tg_op='INSERT' then
  if new.status='pending' then perform private.community_emit_notification(new.receiver_id,new.sender_id,'collaboration_requested',new.project_id,new.id,null,null,new.id);end if;
 elsif old.status='pending' and new.status in ('accepted','declined') then
  perform private.community_emit_notification(new.sender_id,new.receiver_id,'collaboration_'||new.status,new.project_id,new.id,null,null,new.id);
 end if;
 return new;
end $$;
create trigger community_notify_collaboration after insert or update of status on private.community_collaborations for each row execute function private.community_notify_collaboration();

-- The row is not an authorization capability: every inbox access checks the
-- current source, project, account, moderation state, ownership and block edges.
create function private.community_notification_visible(n private.community_notifications,b uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select n.recipient_id=b and n.created_at>=now()-interval '90 days'
 and private.community_profile_visible(b,b) and private.community_profile_visible(n.actor_id,b)
 and private.community_project_visible(n.project_id,b)
 and case n.kind
 when 'comment' then exists(select 1 from private.community_comments c join private.community_projects p on p.project_id=c.project_id
 where c.id=n.comment_id and c.project_id=n.project_id and c.builder_id=n.actor_id and p.builder_id=b and c.update_id is not distinct from n.update_id and private.community_comment_visible(c.id,b))
 when 'reply' then exists(select 1 from private.community_comments c join private.community_comments q on q.id=c.parent_comment_id
 where c.id=n.comment_id and c.project_id=n.project_id and c.builder_id=n.actor_id and q.builder_id=b and c.update_id is not distinct from n.update_id and private.community_comment_visible(c.id,b))
 when 'like' then exists(select 1 from private.community_likes l join private.community_updates u on u.id=l.update_id
 where l.update_id=n.update_id and l.builder_id=n.actor_id and u.project_id=n.project_id and u.builder_id=b and private.community_update_visible(u.id,b))
 when 'collaboration_requested' then exists(select 1 from private.community_collaborations c where c.id=n.collaboration_id and c.project_id=n.project_id and c.sender_id=n.actor_id and c.receiver_id=b and c.status in ('pending','accepted','declined'))
 when 'collaboration_accepted' then exists(select 1 from private.community_collaborations c where c.id=n.collaboration_id and c.project_id=n.project_id and c.receiver_id=n.actor_id and c.sender_id=b and c.status='accepted')
 when 'collaboration_declined' then exists(select 1 from private.community_collaborations c where c.id=n.collaboration_id and c.project_id=n.project_id and c.receiver_id=n.actor_id and c.sender_id=b and c.status='declined')
 else false end
$$;

create function public.community_notifications(p_limit integer default 30,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);r jsonb;unread integer;
begin
 if (p_before is null)<>(p_before_id is null) then raise exception using errcode='22023',message='community_invalid_cursor';end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]'::jsonb) into r from (
 select n.id,n.kind,n.actor_id,cp.display_name as actor_name,n.project_id,p.title as project_title,n.update_id,n.comment_id,(select c.parent_comment_id from private.community_comments c where c.id=n.comment_id) as parent_comment_id,n.collaboration_id,n.created_at,n.read_at
 from private.community_notifications n join private.community_profiles cp on cp.builder_id=n.actor_id join private.community_projects p on p.project_id=n.project_id
 where n.recipient_id=b and private.community_notification_visible(n,b) and (p_before is null or (n.created_at,n.id)<(p_before,p_before_id))
 order by n.created_at desc,n.id desc limit private.community_limit(p_limit)) x;
 select count(*) into unread from private.community_notifications n where n.recipient_id=b and n.read_at is null and private.community_notification_visible(n,b);
 return jsonb_build_object('items',r,'unread_count',unread);
end $$;
create function public.community_mark_notifications(p_id uuid default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);marked integer;
begin
 update private.community_notifications n set read_at=now()
 where n.recipient_id=b and n.read_at is null and (p_id is null or n.id=p_id) and private.community_notification_visible(n,b);
 get diagnostics marked=row_count;
 return jsonb_build_object('ok',true,'marked',marked);
end $$;
revoke all on function private.community_emit_notification(uuid,uuid,text,uuid,uuid,uuid,uuid,uuid),private.community_notify_comment(),private.community_notify_like(),private.community_notify_collaboration(),private.community_notification_visible(private.community_notifications,uuid) from public,anon,authenticated;
revoke all on function public.community_notifications(integer,timestamptz,uuid),public.community_mark_notifications(uuid) from public,anon,authenticated;
grant execute on function public.community_notifications(integer,timestamptz,uuid),public.community_mark_notifications(uuid) to authenticated;
commit;
