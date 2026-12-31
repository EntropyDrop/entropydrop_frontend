#!/usr/bin/env bash
# Run with bash from the frontend root. The Umami and PostgreSQL containers
# share only a private loopback device. No published ports or production data.
set -euo pipefail
image=${UMAMI_TEST_IMAGE:-ghcr.io/umami-software/umami:postgresql-latest}
site=00000000-0000-4000-8000-000000000001
pg=$(docker run --rm -d --network none --tmpfs /var/lib/postgresql/data -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
app=''
cleanup() {
    if [ -n "$app" ]; then docker stop -t 2 "$app" >/dev/null || true; fi
    docker stop -t 2 "$pg" >/dev/null || true
}
trap cleanup EXIT
db() { docker exec -i "$pg" psql -U postgres -v ON_ERROR_STOP=1 "$@"; }
for step in {1..40}; do
    if docker exec "$pg" pg_isready -U postgres >/dev/null; then break; fi
    sleep 1
done
# Verify the filter independently of HTTP, including re-installation and cross-site isolation.
(
    echo 'BEGIN;'
    cat scripts/umami/verify.sql
    for run in 1 2; do node scripts/umami/render.cjs 00000000-0000-0000-0000-000000000001; done
    cat scripts/umami/assertions.sql
    echo 'ROLLBACK;'
) | db -f -
app=$(docker run -d --rm --network "container:$pg" -e HOSTNAME=127.0.0.1 -e DATABASE_TYPE=postgresql \
    -e DATABASE_URL=postgresql://postgres@127.0.0.1:5432/postgres -e APP_SECRET=isolated-integration-fixture "$image")
for step in {1..60}; do
    if docker exec "$app" node -e 'fetch("http://127.0.0.1:3000/api/heartbeat").then(r=>process.exit(r.ok?0:1))' 2>/dev/null; then break; fi
    if [ "$step" = 60 ]; then docker logs --tail 15 "$app"; exit 1; fi
    sleep 1
done
docker exec "$app" node -p "require('./package.json').version"
db -c "insert into website(website_id,name,domain) values ('$site','Analytics test','entropydrop.com');"
node scripts/umami/render.cjs "$site" | db -1 -f -
docker exec -i "$app" node - "$site" <<'JS'
const website = process.argv[2], hostname='entropydrop.com'
async function send(type, extras) {
    const payload = { website, hostname, url:'/skin/generate?id=PRIVATE&utm_source=tiktok&utm_campaign=photo_to_pet', ...extras }
    const response = await fetch('http://127.0.0.1:3000/api/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json',
            'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
            'x-umami-website-id': website, 'x-umami-hostname': hostname },
        body: JSON.stringify({ type, payload }),
    })
    if (!response.ok) throw Error('Collector returned ' + response.status + ' ' + await response.text())
}
;(async () => {
    await send('event', { title:'PRIVATE', referrer:'https://entropydrop.com/skin/edit?id=PRIVATE' })
    await send('event', { name:'skin_generate_ready', data:{ queue_wait:'3to5', processing:'120to300', poll_delay:'1to3', model:'v137', prompt:'PRIVATE', language:'PRIVATE' } })
    await send('event', { name:'skin_editor_session', data:{ changes:'gte51', undos:'6to20' } })
    await send('event', { name:'credits_pack_select', data:{ pack:20 } })
    await send('performance', { lcp:1700, cls:0.03, ttfb:230, inp:120, fcp:1100 })
})().catch(e=>{ console.error(e);process.exitCode=1 })
JS
db <<'SQL'
DO $$
BEGIN
  IF (SELECT count(*) FROM website_event) <> 5
    OR (SELECT count(*) FROM event_data) <> 7
    OR EXISTS(SELECT FROM website_event e WHERE row_to_json(e)::text LIKE '%PRIVATE%')
    OR EXISTS(SELECT FROM event_data d WHERE row_to_json(d)::text LIKE '%PRIVATE%')
    OR NOT EXISTS(SELECT FROM website_event WHERE event_type=1 AND url_query='utm_source=tiktok&utm_campaign=photo_to_pet')
    OR NOT EXISTS(SELECT FROM website_event WHERE event_type=5 AND lcp=1700 AND cls=0.03)
    OR NOT EXISTS(SELECT FROM event_data WHERE data_key='pack' AND number_value=20)
  THEN RAISE EXCEPTION 'Unexpected collector output'; END IF;
END
$$;
SQL
echo 'Local Umami ingestion checks passed'
