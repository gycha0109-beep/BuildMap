-- Disposable PostgreSQL ONLY; synthetic minimal deployed schema, no real ciphertext.
create role anon; create role authenticated; create role service_role;
create schema auth; create schema private;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.user_profiles(id uuid primary key,auth_user_id uuid not null);
create table public.builder_profiles(id uuid primary key,user_profile_id uuid not null references public.user_profiles(id));
create table public.projects(id uuid primary key,owner_builder_profile_id uuid not null references public.builder_profiles(id),archived_at timestamptz);
create table public.project_links(id uuid primary key,project_id uuid not null references public.projects(id),link_type text not null,url text not null,archived_at timestamptz);
create table public.integration_bindings(id uuid primary key,project_link_id uuid not null references public.project_links(id),created_by_builder_profile_id uuid not null references public.builder_profiles(id),provider text not null,external_connection_id text not null,external_account_id text,external_resource_id text not null,external_resource_type text,binding_proof text not null,status text not null,archived_at timestamptz);
create table private.figma_oauth_credentials(created_by_builder_profile_id uuid not null references public.builder_profiles(id),figma_user_id text not null,status text not null,access_token_ciphertext text,refresh_token_ciphertext text,primary key(created_by_builder_profile_id,figma_user_id));
create table private.notion_oauth_credentials(bot_id text primary key,created_by_builder_profile_id uuid not null references public.builder_profiles(id),workspace_id text not null,authorizer_user_id text,status text not null,access_token_ciphertext text,refresh_token_ciphertext text);
grant usage on schema auth to authenticated,anon;
