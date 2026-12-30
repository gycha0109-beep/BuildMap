#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$PWD";export LD_LIBRARY_PATH="$ROOT/postgres/usr/lib/x86_64-linux-gnu";PG="$ROOT/postgres/usr/lib/postgresql/18/bin"
export DENO_DIR="$ROOT/deno-cache" COMMUNITY_SCALE_FIXTURE=1
pgpid=;denopid=;cleanup(){ if [[ -n "$denopid" ]]; then kill "$denopid" 2>/dev/null || true; fi; if [[ -n "$pgpid" ]]; then kill "$pgpid" 2>/dev/null || true; fi; "$PG/pg_ctl" -D "$ROOT/pgdata" -m fast -w stop >/dev/null 2>&1 || true; };trap cleanup EXIT
"$PG/pg_ctl" -D "$ROOT/pgdata" -l "$ROOT/postgres.log" -o "-h 127.0.0.1 -p 55489 -c unix_socket_directories=''" -w start
DB=buildmap_community_scale_qa
if [[ "${1:-}" == stress || "${1:-}" == api-stress || "${1:-}" == admin-stress || "${1:-}" == journey || "${1:-}" == features ]]; then DB=buildmap_community_browser_qa_$(date +%s); if ! "$PG/psql" -h 127.0.0.1 -p 55489 -U agent -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname='$DB'" | grep -qx 1; then "$PG/createdb" -h 127.0.0.1 -p 55489 -U agent -T buildmap_community_scale_qa "$DB"; fi; fi
if [[ "${1:-}" == admin-stress ]]; then "$PG/psql" -h 127.0.0.1 -p 55489 -U agent -d "$DB" -v ON_ERROR_STOP=1 -c "INSERT INTO private.community_service_moderators(builder_id) SELECT b.id FROM public.builder_profiles b JOIN public.user_profiles u ON u.id=b.user_profile_id JOIN auth.users a ON a.id=u.auth_user_id WHERE a.email='dev0006@fixture.invalid'";fi
sed "s@/buildmap_community_scale_qa\"@/$DB\"@g" "$ROOT/postgrest-scale.conf" > "$ROOT/postgrest-run.conf"
"$ROOT/bin/postgrest" "$ROOT/postgrest-run.conf" > "$ROOT/postgrest-run.log" 2>&1 & pgpid=$!
cd "$ROOT/source/apps/web";mkdir -p .cloudflare/community-scale;cp "$ROOT/personas.json" .cloudflare/community-scale/personas.json
"$ROOT/bin/deno" run --cached-only --config .cloudflare/edge-action-app/deno.fixture.json --allow-env --allow-net=127.0.0.1 --allow-read .cloudflare/edge-action-app/local-community-fixture.ts > "$ROOT/deno-run.log" 2>&1 & denopid=$!
for n in $(seq 1 50); do if curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:55476/api/community/feed?limit=1 > "$ROOT/route-smoke.json";then break;fi;sleep .2;done
python3 -c 'import json,sys; a=json.load(open(sys.argv[1])); assert isinstance(a,list) and len(a)==1;print("Actual localhost route ready")' "$ROOT/route-smoke.json"
if [[ "${1:-}" == features ]];then python3 "$ROOT/cloud-three-features-journey.py";elif [[ "${1:-}" == journey ]];then python3 "$ROOT/cloud-developer-journey.py";elif [[ "${1:-}" == stress ]]; then python3 "$ROOT/cloud-http-stress.py"; elif [[ "${1:-}" == api-stress ]];then python3 "$ROOT/cloud-http-api-stress.py"; elif [[ "${1:-}" == admin-stress ]];then python3 "$ROOT/cloud-moderation-browser.py"; elif [[ "${1:-}" == hold ]];then echo 'Local review http://127.0.0.1:55476/community (synthetic, no production)';wait "$denopid";else node scripts/community-scale-audit.cjs; fi
