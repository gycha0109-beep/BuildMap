-- Synthetic GitHub proof test. Apply after provider_v2_fixture.sql, before the new migration.
alter table public.integration_bindings add column external_resource_label text;
