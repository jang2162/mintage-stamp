#!/bin/sh
# 이미지와 compose.yaml 을 확인한다. 0.1.0 의 표본을 옮기며 뜨고, 핵심 기능이 한 바퀴 돌고, 올리기 전 백업이 복원되는지 본다.
#
#   sh scripts/image-check.sh
#
# 자기 이름(mintage-image-check)의 컨테이너와 볼륨만 만들고, 끝나면 치운다.
set -eu
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=mintage-image-check
export AUTH_SECRET=fixture-cookie-secret-0123456789abcdef
export SECRET_ENCRYPTION_KEYS=k1:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=
export MINTAGE_PORT="${MINTAGE_PORT:-18473}"
export PUBLIC_URL="http://127.0.0.1:$MINTAGE_PORT"
# 주소에 그대로 넣으면 깨지는 글자를 일부러 쓴다.
export POSTGRES_PASSWORD='p@/:#x%7'
mkdir -p temp
DATA_HOST_DIR="$(mktemp -d "$PWD/temp/image-check.XXXXXX")"
export DATA_HOST_DIR
compose() { docker compose -f compose.yaml "$@"; }

cleanup() {
  code=$?
  [ "$code" = 0 ] || compose logs --tail 50 || true
  compose down -v --remove-orphans >/dev/null 2>&1 || true
  # 컨테이너 사용자(1000)가 만든 파일은 호스트 사용자가 못 지울 수 있다.
  docker run --rm -u 0 -v "$DATA_HOST_DIR:/x" --entrypoint sh mintage-stamp:local -c 'rm -rf /x/*' >/dev/null 2>&1 || true
  rm -rf "$DATA_HOST_DIR"
  exit "$code"
}
trap cleanup EXIT

fixture=apps/server/test/fixtures/0.1.0
cp -R "$fixture/clean/mintage.sqlite" "$fixture/blobs" "$DATA_HOST_DIR/"
compose build --quiet migrate
docker run --rm -u 0 -v "$DATA_HOST_DIR:/x" --entrypoint chown mintage-stamp:local -R 1000 /x

compose up -d --wait
same=$(compose logs --no-log-prefix migrate | grep -c '일치$')
[ "$same" = 12 ] || { echo "일치한 테이블이 $same 개다(12개여야 한다)"; exit 1; }
if compose logs --no-log-prefix mintage | grep -F '[reconcile]'; then
  echo '옮긴 뒤 첫 기동에서 작업이 생겼다'
  exit 1
fi
compose logs --no-log-prefix backup | grep -F 'DB가 비어 있어' || { echo '빈 DB 에서 backup 이 그냥 지나가지 않았다'; exit 1; }
[ "$(compose exec -T mintage id -u)" = 1000 ] || { echo '컨테이너가 UID 1000 이 아니다'; exit 1; }
if compose exec -T mintage ls /app/node_modules/.pnpm | grep -E '^(vitest|jsdom|react-dom|rolldown)@'; then
  echo '이미지에 개발 도구가 들어 있다(.pnpmfile.cjs)'
  exit 1
fi
curl -fsS "$PUBLIC_URL/health" "$PUBLIC_URL/ready" "$PUBLIC_URL/api/config"
echo
# 표본의 관리자 토큰이다. 환경 변수로 주지 않았는데도 통해야 한다. 옮긴 뒤 90일 동안 더 받는다.
MINTAGE_TOKEN=fixture-admin-token-0123456789abcdef node scripts/core-loop.mjs "$PUBLIC_URL" "$@"

# 올리기 전 백업. 이 서버는 이미 올라가 있으므로 아직 올리지 않은 DB 를 따로 만들어 본다.
backup() { compose run --rm --no-deps -T "$@"; }
in_db() { compose exec -T postgres psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d "$1" -c "$2"; }
dump=/backups/before-0.3.0.dump
backup backup | grep -F '이미 적용되어'
in_db postgres 'CREATE DATABASE older'
in_db older 'CREATE TABLE public.projects AS SELECT 1 AS n'
backup -e PGDATABASE=older backup | grep -F '백업했습니다'
in_db older 'UPDATE public.projects SET n = 2'
backup -e PGDATABASE=older backup | grep -F '백업했습니다'
in_db postgres 'CREATE DATABASE restored'
backup --entrypoint pg_restore backup --exit-on-error -d restored "$dump"
[ "$(in_db restored 'SELECT n FROM public.projects')" = 2 ] || { echo '다시 시도하기 전의 DB 가 백업에 담겼다'; exit 1; }
[ "$(backup --entrypoint sh backup -c 'stat -c "%a %n" /backups/*')" = "600 $dump" ] || { echo '백업 폴더에 다른 파일이 있거나 남이 읽을 수 있다'; exit 1; }
if backup -e PGDATABASE=older -e PGPASSWORD=wrong backup; then
  echo '접속하지 못했는데 backup 이 성공으로 끝났다'
  exit 1
fi
