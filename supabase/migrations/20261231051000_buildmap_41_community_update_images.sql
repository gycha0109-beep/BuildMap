-- Additive bounded community media. Private bytes; every read follows the
-- actual update's visibility/blocks/moderation. No storage account or public path.
begin;
create table private.community_update_images(
 id uuid primary key default gen_random_uuid(),
 update_id uuid not null references private.community_updates(id) on delete cascade,
 position integer not null check(position between 1 and 4),
 mime text not null check(mime in ('image/jpeg','image/png','image/webp')),
 width integer not null check(width between 1 and 2048),
 height integer not null check(height between 1 and 2048),
 data bytea not null check(octet_length(data) between 1 and 524288),
 created_at timestamptz not null default now(),
 unique(update_id,position) deferrable initially deferred
);
create index community_update_images_update on private.community_update_images(update_id);
create table private.community_image_write_receipts(
 builder_id uuid not null references public.builder_profiles(id) on delete cascade,
 request_id uuid not null,
 payload_hash text not null,
 update_id uuid not null references private.community_updates(id) on delete cascade,
 primary key(builder_id,request_id)
);
alter table private.community_update_images enable row level security;
alter table private.community_image_write_receipts enable row level security;
revoke all on private.community_update_images,private.community_image_write_receipts from public,anon,authenticated;

-- Actual image headers/containers are checked; client-supplied dimensions alone
-- never decide acceptance. This deliberately is not a full image decoder:
-- browser re-encodes, DB rejects malformed structure, animation and metadata
-- containers carrying private EXIF/XMP. HTTP must serve only exact MIME + nosniff.
create function private.community_image_le(b bytea,o integer,n integer) returns bigint
language plpgsql immutable strict set search_path=pg_catalog,pg_temp as $$
declare x bigint:=0;i integer;
begin
 if o<0 or n not between 1 and 4 or o+n>octet_length(b) then return null;end if;
 for i in reverse n-1..0 loop x:=x*256+get_byte(b,o+i);end loop;return x;
end$$;
create function private.community_image_be(b bytea,o integer,n integer) returns bigint
language plpgsql immutable strict set search_path=pg_catalog,pg_temp as $$
declare x bigint:=0;i integer;
begin
 if o<0 or n not between 1 and 4 or o+n>octet_length(b) then return null;end if;
 for i in 0..n-1 loop x:=x*256+get_byte(b,o+i);end loop;return x;
end$$;
create function private.community_image_dimensions(b bytea,m text) returns integer[]
language plpgsql immutable strict set search_path=pg_catalog,pg_temp as $$
declare n integer:=octet_length(b);off integer;sz bigint;endoff bigint;w bigint;h bigint;vw bigint;vh bigint;tag bytea;marker integer;parts integer:=0;seen boolean:=false;first_chunk boolean:=true;vflags integer;d bigint;
begin
 if n<12 or n>524288 then return null;end if;
 if m='image/png' then
  if n<45 or substring(b from 1 for 8)<>decode('89504e470d0a1a0a','hex') then return null;end if;
  off:=8;
  while off+12<=n loop
   parts:=parts+1;if parts>4096 then return null;end if;
   sz:=private.community_image_be(b,off,4);tag:=substring(b from off+5 for 4);endoff:=off+12+sz;
   if endoff>n then return null;end if;
   if first_chunk then
    if tag<>decode('49484452','hex') or sz<>13 then return null;end if;
    w:=private.community_image_be(b,off+8,4);h:=private.community_image_be(b,off+12,4);
    if get_byte(b,off+18)<>0 or get_byte(b,off+19)<>0 or get_byte(b,off+20)>1 then return null;end if;
    first_chunk:=false;
   elsif tag=decode('49444154','hex') then
    if sz>0 then seen:=true;end if;
   elsif tag=decode('49454e44','hex') then
    if sz<>0 or endoff<>n or not seen then return null;end if;
    if w between 1 and 2048 and h between 1 and 2048 then return array[w::integer,h::integer];end if;return null;
   -- Reject EXIF/text/unknown metadata, allow common browser palette/color chunks.
   elsif tag=decode('504c5445','hex') then if sz not between 3 and 768 or sz%3<>0 then return null;end if;
   elsif tag=decode('74524e53','hex') then if sz not between 1 and 256 then return null;end if;
   elsif tag=decode('73524742','hex') then if sz<>1 then return null;end if;
   elsif tag=decode('70485973','hex') then if sz<>9 then return null;end if;
   elsif tag=decode('67414d41','hex') then if sz<>4 then return null;end if;
   elsif tag=decode('6348524d','hex') then if sz<>32 then return null;end if;
   else return null;
   end if;
   off:=endoff::integer;
  end loop;
  return null;
 elsif m='image/jpeg' then
  if n<20 or substring(b from 1 for 2)<>decode('ffd8','hex') or substring(b from n-1 for 2)<>decode('ffd9','hex') then return null;end if;
  off:=2;
  while off+3<n loop
   parts:=parts+1;if parts>4096 or get_byte(b,off)<>255 then return null;end if;
   while off<n and get_byte(b,off)=255 loop off:=off+1;end loop;
   if off>=n-2 then return null;end if;
   marker:=get_byte(b,off);off:=off+1;
   sz:=private.community_image_be(b,off,2);endoff:=off+sz;
   if sz is null or sz<2 or endoff>n-2 then return null;end if;
   if marker in (192,193,194) then
    if w is not null or sz<11 then return null;end if;
    h:=private.community_image_be(b,off+3,2);w:=private.community_image_be(b,off+5,2);
   elsif marker=218 then
    if w between 1 and 2048 and h between 1 and 2048 and endoff<n-2 then return array[w::integer,h::integer];end if;return null;
   elsif marker=224 then
    if sz<16 or substring(b from off+3 for 5)<>decode('4a46494600','hex') then return null;end if;
   elsif marker=238 then
    if sz<>14 or substring(b from off+3 for 5)<>decode('41646f6265','hex') then return null;end if;
   -- DQT, DHT, DRI only; reject APP1 EXIF, APP2 ICC, COM, other metadata.
   elsif marker not in (196,219,221) then return null;
   end if;
   off:=endoff::integer;
  end loop;
  return null;
 elsif m='image/webp' then
  if n<20 or substring(b from 1 for 4)<>decode('52494646','hex') or substring(b from 9 for 4)<>decode('57454250','hex') or private.community_image_le(b,4,4)+8<>n then return null;end if;
  off:=12;
  while off+8<=n loop
   parts:=parts+1;if parts>4096 then return null;end if;
   tag:=substring(b from off+1 for 4);sz:=private.community_image_le(b,off+4,4);endoff:=off+8+sz+(sz%2);
   if endoff>n then return null;end if;
   if tag=decode('56503858','hex') then -- VP8X
    if not first_chunk or sz<>10 then return null;end if;
    vflags:=get_byte(b,off+8);
    if (vflags & 239)<>0 then return null;end if; -- alpha only; no metadata/animation
    w:=private.community_image_le(b,off+12,3)+1;h:=private.community_image_le(b,off+15,3)+1;
   elsif tag=decode('56503820','hex') then -- VP8 lossy key frame
    if seen or sz<10 or (get_byte(b,off+8)&1)<>0 or substring(b from off+12 for 3)<>decode('9d012a','hex') then return null;end if;
    vw:=private.community_image_le(b,off+14,2)::integer & 16383;vh:=private.community_image_le(b,off+16,2)::integer & 16383;seen:=true;
   elsif tag=decode('5650384c','hex') then -- VP8L
    if seen or sz<5 or get_byte(b,off+8)<>47 then return null;end if;
    d:=private.community_image_le(b,off+9,4);
    if (d >> 29)<>0 then return null;end if;
    vw:=(d & 16383)+1;vh:=((d >> 14)&16383)+1;seen:=true;
   elsif tag=decode('414c5048','hex') then -- ALPH only with extended alpha
    if seen or vflags is null or (vflags&16)=0 or sz<1 then return null;end if;
   else return null;
   end if;
   first_chunk:=false;off:=endoff::integer;
  end loop;
  if off=n and seen and vw between 1 and 2048 and vh between 1 and 2048 and (w is null or (w=vw and h=vh)) then return array[vw::integer,vh::integer];end if;
 end if;
 return null;
end$$;
revoke all on function private.community_image_le(bytea,integer,integer),private.community_image_be(bytea,integer,integer),private.community_image_dimensions(bytea,text) from public,anon,authenticated;

create function public.community_update_image_list(p_update_id uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare v uuid:=private.community_actor(false); r jsonb;
begin
 if not private.community_update_visible(p_update_id,v) then return null;end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'mime',i.mime,'width',i.width,'height',i.height,'position',i.position) order by i.position),'[]') into r
 from private.community_update_images i where i.update_id=p_update_id;
 return r;
end$$;
create function public.community_update_image_read(p_image_id uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare v uuid:=private.community_actor(false); r jsonb;
begin
 select jsonb_build_object('id',i.id,'mime',i.mime,'width',i.width,'height',i.height,'data',replace(encode(i.data,'base64'),E'\n','')) into r
 from private.community_update_images i where i.id=p_image_id and private.community_update_visible(i.update_id,v);
 return r;
end$$;

-- Wrapper transaction validates the complete attachment set. A retry receipt
-- binds both text and bytes, and a deduplicated fresh text publish cannot
-- silently replace attachments on a prior post.
create function public.community_write_update_with_images(
 p_project_id uuid,p_update_id uuid,p_update_type text,p_stage text,p_body text,p_event_at timestamptz,p_request_id uuid,p_images jsonb
) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b uuid:=private.community_actor(true);h text;prior private.community_image_write_receipts%rowtype;
 result jsonb;u uuid;entry jsonb;slot integer:=0;new_ids uuid[]:='{}';old private.community_update_images%rowtype;retain_ids uuid[]:='{}';
 raw bytea;mime text;w integer;ht integer;dims integer[];img_id uuid;total bigint:=0;owner_bytes bigint;old_bytes bigint;new_payload boolean:=false;
 payloads jsonb:='[]';existing_signature jsonb;
begin
 if p_request_id is null then raise exception using errcode='22023',message='community_request_id_required';end if;
 if p_images is not null and (jsonb_typeof(p_images)<>'array' or jsonb_array_length(p_images)>4) then raise exception using errcode='22023',message='community_invalid_images';end if;
 if p_images is not null and octet_length(p_images::text)>2800000 then raise exception using errcode='22023',message='community_image_limit';end if;
 if not private.community_project_owner(p_project_id,b) or not private.community_project_visible(p_project_id,b) then raise exception using errcode='42501',message='community_project_owner_required';end if;
 perform pg_advisory_xact_lock(hashtextextended('community-images-owner:'||b::text,0));
 if p_update_id is not null and (not private.community_update_visible(p_update_id,b) or not exists(select 1 from private.community_updates x where x.id=p_update_id and x.project_id=p_project_id and x.builder_id=b)) then raise exception using errcode='42501',message='community_update_owner_required';end if;
 h:=private.buildmap_request_hash(jsonb_build_array(p_project_id,p_update_id,p_update_type,nullif(btrim(coalesce(p_stage,'')),''),btrim(coalesce(p_body,'')),p_event_at,p_images));
 select * into prior from private.community_image_write_receipts r where r.builder_id=b and r.request_id=p_request_id;
 if found then
  if prior.payload_hash is distinct from h then raise exception using errcode='22023',message='community_request_changed';end if;
  if not private.community_update_visible(prior.update_id,b) then raise exception using errcode='42501',message='community_update_owner_required';end if;
  return jsonb_build_object('ok',true,'id',prior.update_id,'replayed',true);
 end if;
 if p_images is not null then
  for entry in select value from jsonb_array_elements(p_images) loop
   slot:=slot+1;
   if jsonb_typeof(entry)<>'object' then raise exception using errcode='22023',message='community_invalid_image';end if;
   if entry?'id' then
    if (select count(*) from jsonb_object_keys(entry))<>1 or jsonb_typeof(entry->'id')<>'string' or (entry->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception using errcode='22023',message='community_invalid_image';end if;
    img_id:=(entry->>'id')::uuid;
    if img_id=any(retain_ids) then raise exception using errcode='22023',message='community_duplicate_image';end if;
    select * into old from private.community_update_images i where i.id=img_id and i.update_id=p_update_id;
    if not found then raise exception using errcode='42501',message='community_image_owner_required';end if;
    retain_ids:=array_append(retain_ids,img_id);raw:=old.data;mime:=old.mime;w:=old.width;ht:=old.height;
   else
    if (select count(*) from jsonb_object_keys(entry))<>4 or not (entry?&array['mime','width','height','data']) or jsonb_typeof(entry->'mime')<>'string' or jsonb_typeof(entry->'width')<>'number' or jsonb_typeof(entry->'height')<>'number' or jsonb_typeof(entry->'data')<>'string' then raise exception using errcode='22023',message='community_invalid_image';end if;
    mime:=entry->>'mime';
    if (entry->>'width') !~ '^[0-9]{1,4}$' or (entry->>'height') !~ '^[0-9]{1,4}$' or mime not in ('image/jpeg','image/png','image/webp') then raise exception using errcode='22023',message='community_invalid_image';end if;
    w:=(entry->>'width')::integer;ht:=(entry->>'height')::integer;
    if w not between 1 and 2048 or ht not between 1 and 2048 or char_length(entry->>'data') not between 4 and 699052 or (entry->>'data') !~ '^[A-Za-z0-9+/]+={0,2}$' or char_length(entry->>'data')%4<>0 then raise exception using errcode='22023',message='community_invalid_image';end if;
    raw:=decode(entry->>'data','base64');
    if replace(encode(raw,'base64'),E'\n','')<>entry->>'data' or octet_length(raw)>524288 then raise exception using errcode='22023',message='community_invalid_image';end if;
    dims:=private.community_image_dimensions(raw,mime);
    if dims is distinct from array[w,ht] then raise exception using errcode='22023',message='community_invalid_image';end if;
    new_payload:=true;
   end if;
   total:=total+octet_length(raw);
   if total>2097152 then raise exception using errcode='22023',message='community_image_limit';end if;
   payloads:=payloads||jsonb_build_array(jsonb_build_object('mime',mime,'width',w,'height',ht,'sha',encode(sha256(raw),'hex')));
  end loop;
  select coalesce(sum(octet_length(i.data)),0) into owner_bytes from private.community_update_images i join private.community_updates x on x.id=i.update_id where x.builder_id=b;
  select coalesce(sum(octet_length(i.data)),0) into old_bytes from private.community_update_images i where i.update_id=p_update_id;
  if owner_bytes-old_bytes+total>20971520 and total>old_bytes then raise exception using errcode='P0001',message='community_image_storage_limit';end if;
 end if;
 result:=public.community_write_update(p_project_id,p_update_id,p_update_type,p_stage,p_body,p_event_at,p_request_id);
 u:=(result->>'id')::uuid;
 -- The original text RPC locks publication and checks owner. A last visibility
 -- check protects photos when a moderation/visibility change occurred.
 if not private.community_update_visible(u,b) or not exists(select 1 from private.community_updates x where x.id=u and x.project_id=p_project_id and x.builder_id=b) then raise exception using errcode='42501',message='community_update_owner_required';end if;
 if p_images is not null then
  if coalesce((result->>'replayed')::boolean,false) then
   select coalesce(jsonb_agg(jsonb_build_object('mime',i.mime,'width',i.width,'height',i.height,'sha',encode(sha256(i.data),'hex')) order by i.position),'[]') into existing_signature from private.community_update_images i where i.update_id=u;
   if existing_signature is distinct from payloads then raise exception using errcode='23505',message='community_image_edit_required';end if;
  else
   -- Defer uniqueness while retained slots reorder, then delete unselected bytes.
   set constraints private.community_update_images_update_id_position_key deferred;
   delete from private.community_update_images where update_id=u and not(id=any(retain_ids));
   slot:=0;
   for entry in select value from jsonb_array_elements(p_images) loop
    slot:=slot+1;
    if entry?'id' then update private.community_update_images set position=slot where id=(entry->>'id')::uuid and update_id=u;
    else insert into private.community_update_images(update_id,position,mime,width,height,data)
      values(u,slot,entry->>'mime',(entry->>'width')::integer,(entry->>'height')::integer,decode(entry->>'data','base64'));
    end if;
   end loop;
   set constraints private.community_update_images_update_id_position_key immediate;
  end if;
 end if;
 insert into private.community_image_write_receipts(builder_id,request_id,payload_hash,update_id) values(b,p_request_id,h,u);
 return result;
end$$;

-- Existing user deletion already soft-deletes the update; purge bytes in the
-- same transaction rather than continuing to charge the owner's disk budget.
-- Moderation hides without deletion; its existing restore remains reversible.
create function private.community_purge_deleted_update_images() returns trigger
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if new.deleted_at is not null and old.deleted_at is null then delete from private.community_update_images where update_id=new.id;end if;
 return new;
end$$;
create trigger community_purge_deleted_update_images after update of deleted_at on private.community_updates for each row execute function private.community_purge_deleted_update_images();
revoke all on function private.community_purge_deleted_update_images() from public,anon,authenticated;
revoke all on function public.community_update_image_list(uuid),public.community_update_image_read(uuid),public.community_write_update_with_images(uuid,uuid,text,text,text,timestamptz,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.community_update_image_list(uuid),public.community_update_image_read(uuid) to anon,authenticated;
grant execute on function public.community_write_update_with_images(uuid,uuid,text,text,text,timestamptz,uuid,jsonb) to authenticated;
commit;
