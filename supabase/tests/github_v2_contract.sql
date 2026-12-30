begin;
insert into public.user_profiles values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000111'),('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000112');
insert into public.builder_profiles values('00000000-0000-4000-8000-000000000121','00000000-0000-4000-8000-000000000101'),('00000000-0000-4000-8000-000000000122','00000000-0000-4000-8000-000000000102');
insert into public.projects values('00000000-0000-4000-8000-000000000131','00000000-0000-4000-8000-000000000121',null);
insert into public.project_links values('00000000-0000-4000-8000-000000000141','00000000-0000-4000-8000-000000000131','github','https://github.com/example/fixture',null);
insert into public.integration_bindings(id,project_link_id,created_by_builder_profile_id,provider,external_connection_id,external_account_id,external_resource_id,external_resource_type,binding_proof,status,archived_at,external_resource_label)
 values('00000000-0000-4000-8000-000000000151','00000000-0000-4000-8000-000000000141','00000000-0000-4000-8000-000000000121','github','101','102','103','repository',repeat('a',43),'active',null,'example/fixture');
create temp table snapshot as select to_jsonb(b) r from public.integration_bindings b where id='00000000-0000-4000-8000-000000000151';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000112',false);
do $$begin
 begin perform public.get_github_binding_v2('00000000-0000-4000-8000-000000000141');raise exception 'cross owner allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000111',false);
do $$declare l uuid:='00000000-0000-4000-8000-000000000141';c jsonb;begin
 c:=public.get_github_binding_v2(l);
 if c->>'proof' is not null then raise exception 'premature proof';end if;
 if c->>'installation_id'<>'101' or c->>'repository_id'<>'103' then raise exception 'identity changed';end if;
 perform public.save_github_binding_v2(l,c->>'fingerprint','900',repeat('b',43));
 if public.get_github_binding_v2(l)->>'proof'<>repeat('b',43) then raise exception 'proof unavailable';end if;
 begin perform public.save_github_binding_v2(l,c->>'fingerprint','901',repeat('c',43));raise exception 'overwrote proof';exception when unique_violation then null;end;
end$$;
reset role;
do $$begin if (select r from snapshot) is distinct from (select to_jsonb(b) from public.integration_bindings b where id='00000000-0000-4000-8000-000000000151') then raise exception 'legacy row changed';end if;end$$;
update public.project_links set url='https://github.com/example/changed' where id='00000000-0000-4000-8000-000000000141';
set role authenticated;
do $$begin if public.get_github_binding_v2('00000000-0000-4000-8000-000000000141')->>'proof' is not null then raise exception 'stale proof accepted';end if;end$$;
reset role;
rollback;
