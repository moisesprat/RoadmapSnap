#!/bin/sh
# Run any command against a local, migrated test database.
#
#   sh packages/api/scripts/with-test-db.sh npm test -w @roadmapsnap/api
#   sh packages/api/scripts/with-test-db.sh node --test packages/api/tests/rbac.test.js
#
# This mirrors .github/workflows/api-ci.yml for local runs (postgres:16 on 5432, database
# roadmapsnap_test, a NOSUPERUSER roadmapsnap_app role that RLS depends on). It is not used by CI.
# Variables that are already set in the environment are left alone.
set -eu

CONTAINER=roadmapsnap-test-pg
IMAGE=postgres:16
DB_PORT=5432

if [ "$#" -eq 0 ]; then
  echo "with-test-db: usage: with-test-db.sh <command> [args...]" >&2
  exit 2
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "with-test-db: docker is required" >&2
  exit 1
fi

if docker ps -a --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
    docker start "$CONTAINER" >/dev/null || {
      echo "with-test-db: could not start $CONTAINER; is port $DB_PORT in use by another process?" >&2
      exit 1
    }
  fi
else
  docker run -d --name "$CONTAINER" \
    -e POSTGRES_PASSWORD=postgres \
    -e POSTGRES_DB=roadmapsnap_test \
    -p "$DB_PORT:5432" "$IMAGE" >/dev/null || {
    echo "with-test-db: could not start $IMAGE on port $DB_PORT; is port $DB_PORT in use by another process?" >&2
    docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
    exit 1
  }
fi

# Poll over TCP: during first-time initialisation the entrypoint runs a temporary server that
# listens on the unix socket only, so a socket check would report ready too early.
tries=0
until docker exec "$CONTAINER" pg_isready -h 127.0.0.1 -U postgres -d roadmapsnap_test >/dev/null 2>&1; do
  tries=$((tries + 1))
  if [ "$tries" -ge 30 ]; then
    echo "with-test-db: $CONTAINER did not become ready within 30 s" >&2
    exit 1
  fi
  sleep 1
done

has_role=$(docker exec "$CONTAINER" psql -U postgres -d roadmapsnap_test -tAc \
  "SELECT 1 FROM pg_roles WHERE rolname = 'roadmapsnap_app'")
if [ "$has_role" != "1" ]; then
  docker exec "$CONTAINER" psql -U postgres -d roadmapsnap_test -c \
    "CREATE ROLE roadmapsnap_app WITH LOGIN PASSWORD 'apppassword' NOSUPERUSER" >/dev/null
fi

export NODE_ENV="${NODE_ENV:-test}"
export DATABASE_URL="${DATABASE_URL:-postgresql://postgres:postgres@localhost:$DB_PORT/roadmapsnap_test}"
export TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgresql://postgres:postgres@localhost:$DB_PORT/roadmapsnap_test}"
export APP_DATABASE_URL="${APP_DATABASE_URL:-postgresql://roadmapsnap_app:apppassword@localhost:$DB_PORT/roadmapsnap_test}"
export AUTH0_DOMAIN="${AUTH0_DOMAIN:-placeholder.auth0.com}"
export AUTH0_AUDIENCE="${AUTH0_AUDIENCE:-http://localhost:4000}"
export PORT="${PORT:-4000}"

npm run migrate -w @roadmapsnap/api

exec "$@"
