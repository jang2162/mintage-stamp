#!/bin/sh
# 이미지와 compose.yaml 을 확인한다. 0.1.0 의 표본을 옮기며 뜨고, 핵심 기능이 한 바퀴 도는지 본다.
#
#   sh scripts/image-check.sh
#
# 자기 이름(mintage-image-check)의 컨테이너와 볼륨만 만들고, 끝나면 치운다.
set -eu
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=mintage-image-check
export MINTAGE_ADMIN_TOKEN=fixture-admin-token-0123456789abcdef
export MINTAGE_PORT="${MINTAGE_PORT:-18473}"
export PUBLIC_URL="http://127.0.0.1:$MINTAGE_PORT"
# 주소에 그대로 넣으면 깨지는 글자를 일부러 쓴다.
export POSTGRES_PASSWORD='p@/:#x%7' MINTAGE_APP_DB_PASSWORD='q@/:#y%8'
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
[ "$(compose exec -T mintage id -u)" = 1000 ] || { echo '컨테이너가 UID 1000 이 아니다'; exit 1; }
curl -fsS "$PUBLIC_URL/health" "$PUBLIC_URL/ready" "$PUBLIC_URL/api/config"
echo
node scripts/core-loop.mjs "$PUBLIC_URL" "$@"
