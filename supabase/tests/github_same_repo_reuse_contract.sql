begin;
insert into public.user_profiles values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000111'),('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000112');
insert into public.builder_profiles values('00000000-0000-4000-8000-000000000121','00000000-0000-4000-8000-000000000101'),('00000000-0000-4000-8000-000000000122','00000000-0000-4000-8000-000000000102');
insert into public.projects values('00000000-0000-4000-8000-000000000131','00000000-0000-4000-8000-000000000121',null),('00000000-0000-4000-8000-000000000132','00000000-0000-4000-8000-000000000122',null);
insert into public.project_links values
('00000000-0000-4000-8000-000000000141','00000000-0000-4000-8000-000000000131','github','https://github.com/example/fixture',null),
('00000000-0000-4000-8000-000000000142','00000000-0000-4000-8000-000000000131','github','https://github.com/example/Fixture',null),
('00000000-0000-4000-8000-000000000143','00000000-0000-4000-8000-000000000131','github','https://github.com/example/other',null),
('00000000-0000-4000-8000-000000000144','00000000-0000-4000-8000-000000000132','github','https://github.com/example/fixture',null);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000111',false);
do $$declare a uuid:='00000000-0000-4000-8000-000000000141';b uuid:='00000000-0000-4000-8000-000000000142';w uuid:='00000000-0000-4000-8000-000000000143';c jsonb;f text;
begin
 perform public.create_provider_v2_native_binding(a,'github','https://github.com/example/fixture','101','102',null,'103','repository','example/fixture');
 c:=public.get_github_binding_v2(a);f:=c->>'fingerprint';
 perform public.save_github_binding_v2(a,f,'900',repeat('b',43));
 if public.get_github_v2_reuse_candidate(b)->>'source_link_id'<>a::text then raise exception 'same identity missing';end if;
 if public.get_github_v2_reuse_candidate(w)->>'kind'<>'none' then raise exception 'wrong repo found';end if;
 begin perform public.create_github_v2_reused_binding(w,a,f,'900');raise exception 'wrong repo accepted';exception when insufficient_privilege then null;end;
 begin perform public.create_github_v2_reused_binding(b,a,repeat('0',64),'900');raise exception 'stale source accepted';exception when insufficient_privilege then null;end;
 perform public.create_github_v2_reused_binding(b,a,f,'900');
 if public.get_github_binding_v2(b)->>'repository_id'<>'103' or public.get_github_binding_v2(b)->>'proof' is not null then raise exception 'new metadata mismatch';end if;
 if public.get_github_binding_v2(a)->>'proof'<>repeat('b',43) then raise exception 'original proof altered';end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000112',false);
do $$begin
 if public.get_github_v2_reuse_candidate('00000000-0000-4000-8000-000000000144')->>'kind'<>'none' then raise exception 'cross owner candidate';end if;
 begin perform public.create_github_v2_reused_binding('00000000-0000-4000-8000-000000000144','00000000-0000-4000-8000-000000000141',repeat('0',64),'900');raise exception 'cross owner accepted';exception when insufficient_privilege then null;end;
end$$;
reset role;
rollback;
