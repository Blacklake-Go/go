#!/usr/bin/env bash
set -euo pipefail

image=${1:?Specify the built Supdance Go image}
prefix=supdance-smoke-$$
config=$(mktemp)

cleanup() {
  rm -f "$config"
  docker rm -f "$prefix-app" "$prefix-temporal" "$prefix-redis" "$prefix-db" >/dev/null 2>&1 || true
  docker network rm "$prefix" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create --internal "$prefix" >/dev/null
docker run -d --rm --network "$prefix" --name "$prefix-db" \
  -e POSTGRES_USER=fixture -e POSTGRES_PASSWORD=fixture -e POSTGRES_DB=postiz \
  postgres:17-alpine >/dev/null
docker run -d --rm --network "$prefix" --name "$prefix-redis" redis:7.2-alpine >/dev/null
docker run -d --network "$prefix" --name "$prefix-temporal" \
  -e DB=postgres12 -e DB_PORT=5432 -e POSTGRES_USER=fixture -e POSTGRES_PWD=fixture \
  -e SKIP_ADD_CUSTOM_SEARCH_ATTRIBUTES=true \
  -e "POSTGRES_SEEDS=$prefix-db" temporalio/auto-setup:1.28.1 >/dev/null

ready=false
for _ in {1..60}; do
  if docker exec "$prefix-temporal" temporal operator cluster health --address "$prefix-temporal:7233" >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 2
done
if [ "$ready" != true ]; then
  docker logs "$prefix-temporal" --tail 45 >&2
  exit 1
fi

cat > "$config" <<ENV
DATABASE_URL=postgresql://fixture:fixture@$prefix-db:5432/postiz
REDIS_URL=redis://$prefix-redis:6379
TEMPORAL_ADDRESS=$prefix-temporal:7233
TEMPORAL_NAMESPACE=default
MAIN_URL=https://fixture.example.test
FRONTEND_URL=https://fixture.example.test
NEXT_PUBLIC_BACKEND_URL=https://fixture.example.test/api
BACKEND_INTERNAL_URL=http://127.0.0.1:3000
STORAGE_PROVIDER=local
UPLOAD_DIRECTORY=/uploads
NEXT_PUBLIC_UPLOAD_DIRECTORY=/uploads
SUPDANCE_SAAS_MODE=true
SUPDANCE_DURABLE_SCHEDULING=true
SUPDANCE_SUPPORT_EMAIL=support@example.test
SUPDANCE_TERMS_URL=https://fixture.example.test/terms
SUPDANCE_PRIVACY_URL=https://fixture.example.test/privacy
SUPDANCE_SOURCE_URL=https://github.com/Blacklake-Go/go
JWT_SECRET=$(openssl rand -hex 32)
ENCRYPTION_PROVIDER=local
ENCRYPTION_KEY=$(openssl rand -base64 32)
EMAIL_PROVIDER=resend
EMAIL_FROM_ADDRESS=login@example.test
EMAIL_FROM_NAME=Image fixture
RESEND_API_KEY=re_fixture
STRIPE_PUBLISHABLE_KEY=pk_test_fixture
STRIPE_SECRET_KEY=sk_test_fixture
STRIPE_SIGNING_KEY=whsec_fixture
ENV

smoke_script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

wait_for_runtime() {
  for _ in {1..60}; do
    if docker exec "$prefix-app" node -e '
      const pages = [
        [5000, "/pricing?period=YEARLY", "SupDance GO"],
        [5000, "/api/auth/can-register", "\"register\":"],
        [3002, "/health/status", "\"status\":\"ok\""],
      ];
      Promise.all(pages.map(async ([port, path, expected]) => {
        const response = await fetch("http://127.0.0.1:" + port + path, {
          redirect: "manual", signal: AbortSignal.timeout(3000),
        });
        if (!response.ok || !(await response.text()).includes(expected)) {
          throw new Error(path + " failed with status " + response.status);
        }
      })).catch(() => process.exit(1));
    ' && docker exec "$prefix-temporal" temporal workflow describe \
        --address "$prefix-temporal:7233" --workflow-id supdance-post-dispatch >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  docker exec "$prefix-app" pm2 logs --lines 45 --nostream >&2 || true
  docker logs "$prefix-app" --tail 220 >&2
  return 1
}

docker run -d --network "$prefix" --name "$prefix-app" --env-file "$config" "$image" >/dev/null
wait_for_runtime
docker exec "$prefix-temporal" temporal operator search-attribute list -o json \
  --address "$prefix-temporal:7233" --namespace default |
  docker exec -i "$prefix-app" node -e '
    const { customAttributes } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    for (const name of ["organizationId", "postId"]) {
      if (customAttributes[name] !== "INDEXED_VALUE_TYPE_TEXT") {
        throw new Error("Missing or incompatible Temporal search attribute: " + name);
      }
    }
  '
printf '%s\n' "Production image served pricing, auth and worker health and registered the dispatcher and search attributes."

docker exec -i -w /app "$prefix-app" node - seed < "$smoke_script_dir/smoke-recovery.cjs"
docker exec "$prefix-db" sh -ec '
  set -o pipefail
  createdb -w -U fixture postiz_restored
  pg_dump -w -U fixture --format=custom postiz |
    pg_restore -w -U fixture --dbname=postiz_restored --no-owner --no-privileges --single-transaction
'
docker rm -f "$prefix-app" >/dev/null
docker run -d --network "$prefix" --name "$prefix-app" --env-file "$config" \
  -e "DATABASE_URL=postgresql://fixture:fixture@$prefix-db:5432/postiz_restored" "$image" >/dev/null
wait_for_runtime
docker exec -i -w /app "$prefix-app" node - verify < "$smoke_script_dir/smoke-recovery.cjs"
printf '%s\n' "Restored PostgreSQL archive preserved login, tenant membership, encrypted channel data and pending dispatch."
