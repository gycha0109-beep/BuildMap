begin;
insert into public.user_profiles values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000111'),('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000112');
insert into public.builder_profiles values('00000000-0000-4000-8000-000000000121','00000000-0000-4000-8000-000000000101'),('00000000-0000-4000-8000-000000000122','00000000-0000-4000-8000-000000000102');
insert into public.projects values('00000000-0000-4000-8000-000000000131','00000000-0000-4000-8000-000000000121',null);
insert into public.project_links values('00000000-0000-4000-8000-000000000141','00000000-0000-4000-8000-000000000131','figma','https://figma.example/file',null),('00000000-0000-4000-8000-000000000142','00000000-0000-4000-8000-000000000131','figma','https://figma.example/other',null),('00000000-0000-4000-8000-000000000143','00000000-0000-4000-8000-000000000131','github','https://github.com/example/fixture',null);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000112',false);
do $$begin
 begin perform public.get_provider_v2_link_kind('00000000-0000-4000-8000-000000000141','figma');raise exception 'cross owner allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000111',false);
do $$declare l uuid:='00000000-0000-4000-8000-000000000141';other uuid:='00000000-0000-4000-8000-000000000142';g uuid:='00000000-0000-4000-8000-000000000151';g2 uuid:='00000000-0000-4000-8000-000000000152';c jsonb;f text;
begin
 if public.get_provider_v2_link_kind(l,'figma')->>'kind'<>'new' then raise exception 'new link unavailable';end if;
 c:=public.claim_provider_v2_connect(l,'figma');
 if c->>'ok'<>'true' then raise exception 'first connection lease failed';end if;
 if public.claim_provider_v2_connect(other,'figma')->>'ok'<>'false' then raise exception 'concurrent connection lease accepted';end if;
 if public.release_provider_v2_connect(l,'figma',(c->>'lease_id')::uuid)->>'ok'<>'true' then raise exception 'connection lease release failed';end if;
 begin perform public.create_provider_v2_native_binding(l,'figma','https://wrong.example/','user',null,null,'file','file','Fixture');raise exception 'wrong pointer accepted';exception when insufficient_privilege then null;end;
 perform public.create_provider_v2_native_binding(l,'figma','https://figma.example/file','user',null,null,'file','file','Fixture');
 c:=public.get_provider_v2_continuity(l,'figma');f:=c->>'fingerprint';
 if c->>'legacy_subject'<>'user' then raise exception 'native continuity unavailable';end if;
 perform public.stage_provider_oauth_v2(g,l,'figma',f,'user',null,null,'file','file',repeat('a',43),'v2.synthetic.access.fixture','v2.synthetic.refresh.fixture',now()+interval '1 hour');
 perform public.activate_provider_oauth_v2(l,'figma',g,f,repeat('b',43));
 if public.get_provider_v2_link_kind(other,'figma')->>'kind'<>'shared_auth_required' then raise exception 'shared token guard missing';end if;
 if public.retire_provider_oauth_v2(l,'figma',g)->>'ok'<>'true' then raise exception 'retire failed';end if;
 if public.get_provider_oauth_v2(l,'figma',null,'active')->>'ok'<>'false' then raise exception 'retired credential readable';end if;
 perform public.stage_provider_oauth_v2(g2,l,'figma',f,'user',null,null,'file','file',repeat('c',43),'v2.synthetic.access.fixture','v2.synthetic.refresh.fixture',now()+interval '1 hour');
 perform public.activate_provider_oauth_v2(l,'figma',g2,f,repeat('d',43));
 if public.get_provider_oauth_v2(l,'figma',null,'active')->>'generation_id'<>g2::text then raise exception 'reconnect failed';end if;
end$$;
do $$declare l uuid:='00000000-0000-4000-8000-000000000143';c jsonb;f text;
begin
 perform public.create_provider_v2_native_binding(l,'github','https://github.com/example/fixture','101','102',null,'103','repository','example/fixture');
 c:=public.get_github_binding_v2(l);f:=c->>'fingerprint';
 perform public.save_github_binding_v2(l,f,'900',repeat('b',43));
 if public.disconnect_github_binding_v2(l)->>'ok'<>'true' then raise exception 'github disconnect failed';end if;
 if public.get_github_binding_v2(l)->>'proof' is not null then raise exception 'github proof remained active';end if;
 perform public.save_github_binding_v2(l,f,'900',repeat('b',43));
 if public.get_github_binding_v2(l)->>'proof'<>repeat('b',43) then raise exception 'github reconnect failed';end if;
end$$;
reset role;
do $$begin
 begin update public.integration_bindings set external_resource_id='changed' where project_link_id='00000000-0000-4000-8000-000000000141';raise exception 'legacy overwrite allowed';exception when insufficient_privilege then null;end;
 if (select count(*) from private.provider_oauth_credentials_v2 where status='disconnected' and access_token_ciphertext is null and project_link_id='00000000-0000-4000-8000-000000000141')<>1 then raise exception 'retired rows not retained';end if;
end$$;
rollback;
