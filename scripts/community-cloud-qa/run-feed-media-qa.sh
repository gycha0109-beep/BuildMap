#!/usr/bin/env bash
set -euo pipefail
ROOT="$(realpath "$1")"; DB="$2"; [[ "$DB" =~ ^buildmap_feed_media_qa(_r[0-9]+)?$ ]]
cd "$(dirname "$0")/../.."; export LD_LIBRARY_PATH="$ROOT/postgres/usr/lib/x86_64-linux-gnu"; PG="$ROOT/postgres/usr/lib/postgresql/18/bin"
"$PG/pg_ctl" -D "$ROOT/pgdata" -l "$ROOT/media-postgres.log" -o "-h 127.0.0.1 -p 55489 -c unix_socket_directories=''" -w start
server=''; cleanup(){ if [[ -n "$server" ]];then kill "$server" 2>/dev/null || true;fi;"$PG/pg_ctl" -D "$ROOT/pgdata" -m fast -w stop >/dev/null 2>&1 || true;};trap cleanup EXIT
"$PG/createdb" -h 127.0.0.1 -p 55489 -U agent -T buildmap_discussion_qa "$DB"
"$PG/psql" -h 127.0.0.1 -p 55489 -U agent -d "$DB" -v ON_ERROR_STOP=1 -f supabase/migrations/20261231051000_buildmap_41_community_update_images.sql
BUILDMAP_MEDIA_FIXTURE_DB="$DB" BUILDMAP_SYNTHETIC_MEDIA=1 node --experimental-transform-types scripts/community-cloud-qa/feed-media-fixture.mjs "$PG/psql" "$PWD/apps/web" > "$ROOT/media-fixture.log" 2>&1 & server=$!
for n in $(seq 1 20); do curl --noproxy '*' -fsS http://127.0.0.1:55477/api/community/context >/dev/null 2>&1 && break; sleep 1; done
python scripts/community-cloud-qa/feed-media-browser.py "$ROOT"
