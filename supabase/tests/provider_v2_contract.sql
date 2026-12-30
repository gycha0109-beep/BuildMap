begin;
insert into public.user_profiles values
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011'),
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000012');
insert into public.builder_profiles values
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000002');
insert into public.projects values
 ('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000021',null),
 ('00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000022',null);
insert into public.project_links values
 ('00000000-0000-4000-8000-000000000041','00000000-0000-4000-8000-000000000031','figma','https://figma.example/fixture-file',null),
 ('00000000-0000-4000-8000-000000000042','00000000-0000-4000-8000-000000000031','notion','https://notion.example/fixture-page',null),
 ('00000000-0000-4000-8000-000000000043','00000000-0000-4000-8000-000000000031','figma','https://figma.example/old-file',null);
insert into public.integration_bindings values
 ('00000000-0000-4000-8000-000000000051','00000000-0000-4000-8000-000000000041','00000000-0000-4000-8000-000000000021','figma','fig-user','fig-user','fixture-file','file',repeat('f',43),'active',null),
 ('00000000-0000-4000-8000-000000000052','00000000-0000-4000-8000-000000000042','00000000-0000-4000-8000-000000000021','notion','old-bot','workspace','fixture-page','page',repeat('n',43),'active',null),
 ('00000000-0000-4000-8000-000000000053','00000000-0000-4000-8000-000000000043','00000000-0000-4000-8000-000000000021','figma','fig-user','fig-user','old-file','file',repeat('o',43),'disconnected',null);
insert into private.figma_oauth_credentials values('00000000-0000-4000-8000-000000000021','fig-user','active','v1.synthetic.access.fixture','v1.synthetic.refresh.fixture');
insert into private.notion_oauth_credentials values('old-bot','00000000-0000-4000-8000-000000000021','workspace','authorizer','active','v1.synthetic.access.fixture','v1.synthetic.refresh.fixture');
create temp table legacy_snapshot as select jsonb_build_object('bindings',(select jsonb_agg(to_jsonb(x) order by id) from public.integration_bindings x),'figma',(select jsonb_agg(to_jsonb(x)) from private.figma_oauth_credentials x),'notion',(select jsonb_agg(to_jsonb(x)) from private.notion_oauth_credentials x)) as snapshot;
set role anon;
do $$begin
 begin perform public.get_provider_v2_continuity('00000000-0000-4000-8000-000000000041','figma'); raise exception 'anonymous read allowed'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',false);
do $$begin
 begin perform public.get_provider_v2_continuity('00000000-0000-4000-8000-000000000041','figma'); raise exception 'other builder read allowed'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$declare c jsonb; f text; link uuid:='00000000-0000-4000-8000-000000000041'; g uuid:='00000000-0000-4000-8000-000000000061'; r jsonb; lockid uuid;
begin
 c:=public.get_provider_v2_continuity(link,'figma');f:=c->>'fingerprint';
 if c->>'binding_id'<>'00000000-0000-4000-8000-000000000051' then raise exception 'binding identity lost'; end if;
 begin perform public.stage_provider_oauth_v2(g,link,'figma',f,'wrong-user',null,null,'fixture-file','file',repeat('a',43),'v2.synthetic.access.fixture','v2.synthetic.refresh.fixture',now()+interval '1 hour');raise exception 'wrong provider user allowed';exception when invalid_parameter_value then null;end;
 begin perform public.stage_provider_oauth_v2(g,link,'figma',f,'fig-user',null,null,'wrong-file','file',repeat('a',43),'v2.synthetic.access.fixture','v2.synthetic.refresh.fixture',now()+interval '1 hour');raise exception 'wrong resource allowed';exception when serialization_failure then null;end;
 begin perform public.stage_provider_oauth_v2(g,link,'figma',f,'fig-user',null,null,'fixture-file','file',repeat('a',43),'v1.synthetic.access.fixture','v2.synthetic.refresh.fixture',now()+interval '1 hour');raise exception 'v1 ciphertext accepted';exception when check_violation then null;end;
 r:=public.stage_provider_oauth_v2(g,link,'figma',f,'fig-user',null,null,'fixture-file','file',repeat('a',43),'v2.synthetic.access.fixture','v2.synthetic.refresh.fixture',now()+interval '1 hour');
 if r->>'status'<>'staged' or public.get_provider_oauth_v2(link,'figma',null,'active')->>'ok'<>'false' then raise exception 'staging activated implicitly'; end if;
 if public.get_provider_oauth_v2(link,'figma',g,'staged')->>'encryption_key_version'<>'2' then raise exception 'stage missing'; end if;
 begin perform public.activate_provider_oauth_v2(link,'figma',g,repeat('0',64),repeat('b',43));raise exception 'changed binding allowed';exception when serialization_failure then null;end;
 if public.activate_provider_oauth_v2(link,'figma',g,f,repeat('b',43))->>'status'<>'active' then raise exception 'activate failed'; end if;
 r:=public.claim_provider_oauth_v2_refresh(link,'figma',g);lockid:=(r->>'lock_id')::uuid;
 if lockid is null or public.claim_provider_oauth_v2_refresh(link,'figma',g)->>'ok'<>'false' then raise exception 'independent refresh lease allowed'; end if;
 if public.complete_provider_oauth_v2_refresh(link,'figma',g,lockid,2,'v2.synthetic.nextaccess.fixture','v2.synthetic.nextrefresh.fixture',now()+interval '2 hours')->>'ok'<>'false' then raise exception 'stale version accepted'; end if;
 if public.complete_provider_oauth_v2_refresh(link,'figma',g,lockid,1,'v2.synthetic.nextaccess.fixture','v2.synthetic.nextrefresh.fixture',now()+interval '2 hours')->>'ok'<>'true' then raise exception 'refresh completion failed'; end if;
 if public.get_provider_oauth_v2(link,'figma',null,'active')->>'credential_version'<>'2' then raise exception 'refresh revision not advanced'; end if;
end$$;
do $$declare c jsonb; f text; link uuid:='00000000-0000-4000-8000-000000000042'; g uuid:='00000000-0000-4000-8000-000000000062';
begin
 c:=public.get_provider_v2_continuity(link,'notion');f:=c->>'fingerprint';
 begin perform public.stage_provider_oauth_v2(g,link,'notion',f,'new-bot','other-workspace','authorizer','fixture-page','page',repeat('c',43),'v2.synthetic.access.fixture','v2.synthetic.refresh.fixture',null);raise exception 'wrong workspace allowed';exception when invalid_parameter_value then null;end;
 if public.stage_provider_oauth_v2(g,link,'notion',f,'new-bot','workspace','authorizer','fixture-page','page',repeat('c',43),'v2.synthetic.access.fixture','v2.synthetic.refresh.fixture',null)->>'status'<>'staged' then raise exception 'notion reauthorization failed'; end if;
 if public.get_provider_oauth_v2(link,'notion',g,'staged')->>'provider_subject'<>'new-bot' then raise exception 'new bot generation lost'; end if;
 if public.activate_provider_oauth_v2(link,'notion',g,f,repeat('d',43))->>'status'<>'active' then raise exception 'notion activation failed'; end if;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',false);
do $$begin
 begin perform public.get_provider_oauth_v2('00000000-0000-4000-8000-000000000041','figma',null,'active');raise exception 'other builder credential read';exception when insufficient_privilege then null;end;
end$$;
reset role;
-- Simulate binding mutation inside a subtransaction; v2 read then fails closed.
do $$begin
 begin
  update public.integration_bindings set binding_proof=repeat('x',43) where id='00000000-0000-4000-8000-000000000051';
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
  if public.get_provider_oauth_v2('00000000-0000-4000-8000-000000000041','figma',null,'active')->>'ok'<>'false' then raise exception 'changed binding still usable';end if;
  raise exception using errcode='P1001',message='rollback synthetic change';
 exception when SQLSTATE 'P1001' then null;
 end;
end$$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$begin
 if public.retire_provider_oauth_v2('00000000-0000-4000-8000-000000000041','figma','00000000-0000-4000-8000-000000000061')->>'ok'<>'true' then raise exception 'retirement failed';end if;
 if public.get_provider_oauth_v2('00000000-0000-4000-8000-000000000041','figma',null,'active')->>'ok'<>'false' then raise exception 'retired credential became readable';end if;
end$$;
-- Test resuming or abandoning only an expired new staged generation.
do $$declare l uuid:='00000000-0000-4000-8000-000000000041';g uuid:='00000000-0000-4000-8000-000000000065';c jsonb;
begin
 c:=public.get_provider_v2_continuity(l,'figma');
 perform public.stage_provider_oauth_v2(g,l,'figma',c->>'fingerprint','fig-user',null,null,'fixture-file','file',repeat('a',43),'v2.synthetic.access.fixture','v2.synthetic.refresh.fixture',now()+interval '1 hour');
 if public.get_provider_v2_status(l,'figma')->>'generation_id'<>g::text then raise exception 'cannot rediscover staged generation';end if;
 if public.abandon_expired_provider_v2(l,'figma',g)->>'ok'<>'false' then raise exception 'fresh stage abandoned';end if;
end$$;
reset role;
update private.provider_oauth_credentials_v2 set created_at=now()-interval '31 minutes' where id='00000000-0000-4000-8000-000000000065';
set role authenticated;
do $$declare l uuid:='00000000-0000-4000-8000-000000000041';g uuid:='00000000-0000-4000-8000-000000000065';begin
 if public.get_provider_v2_status(l,'figma')->>'expired'<>'true' then raise exception 'expired status missing';end if;
 if public.abandon_expired_provider_v2(l,'figma',g)->>'ok'<>'true' then raise exception 'expired stage not abandoned';end if;
 if public.get_provider_v2_status(l,'figma')->>'status'<>'none' then raise exception 'retired stage still listed';end if;
end$$;
reset role;
do $$declare actual jsonb;expected jsonb;begin
 select snapshot into expected from legacy_snapshot;
 select jsonb_build_object('bindings',(select jsonb_agg(to_jsonb(x) order by id) from public.integration_bindings x),'figma',(select jsonb_agg(to_jsonb(x)) from private.figma_oauth_credentials x),'notion',(select jsonb_agg(to_jsonb(x)) from private.notion_oauth_credentials x)) into actual;
 if actual is distinct from expected then raise exception 'legacy ciphertext/binding changed';end if;
 if has_table_privilege('authenticated','private.provider_oauth_credentials_v2','select') or has_table_privilege('anon','private.provider_oauth_credentials_v2','select') then raise exception 'credential table exposure';end if;
end$$;
rollback;
