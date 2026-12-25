# 0.1.0 서버를 PostgreSQL 로 옮기기

0.1.0(SQLite)으로 도는 서버를 0.2.0(PostgreSQL)으로 올리는 절차다. 옮기는 일이 끝나면 이 문서째 지운다. 아래 명령은 0.1.0 의 표본으로 모두 돌려 봤다. 운영 서버에서는 돌리지 않았다.

> **0.1.0 으로 되돌리면 옮긴 뒤에 바꾼 것(원본, 설정, 템플릿, 토큰)을 잃는다.** 되옮기는 도구는 없다. 운영 서버를 옮기기 전에 주인에게 이것을 다시 확인한다. 그래서 아래 확인은 **옮긴 날에 끝낸다.**

## 옮긴 날의 확인 목록

- [ ] 옮기기 전에 서버를 멈추고 `DATA_HOST_DIR` 전체를 다른 디스크에 복사했다. 하드 링크는 백업이 아니다.
- [ ] `migrate` 의 로그에서 12개 테이블이 모두 `일치` 다. 줄 수가 짐작과 맞는다.
- [ ] `migrate` 의 로그에 `blobs 폴더에 없습니다` 경고가 없다. 있으면 적힌 해시를 백업에서 찾아본다. 옮기면서 잃은 것이 아니라 전부터 없던 파일이다.
- [ ] `mintage` 의 로그에 `[reconcile]` 줄이 없다. 옮긴 뒤 새로 만들 작업이 0개라는 뜻이다. 옮기기 전에 밀려 있던 작업이 있으면 그 수만큼은 나온다.
- [ ] `/ready` 가 200 이다. 웹에 다시 로그인하지 않아도 들어가진다.
- [ ] 프로젝트마다 산출물 목록이 보이고, 아무거나 하나를 내려받을 수 있다.
- [ ] 저장소 하나에서 `mintage status` 와 `mintage pull` 이 바뀐 것 없음으로 끝난다. CLI 는 0.1.0 그대로 둔다.
- [ ] 원본 하나를 올려 산출물이 새로 만들어진다.
- [ ] 아래 순서로 첫 백업을 떴고, 다른 DB 에 풀어 줄 수를 봤다.
- [ ] 되돌릴지 정했다. 이 뒤로는 되돌리면 잃는 것이 쌓인다.

## 백업의 순서

**DB 를 먼저 뜨고 폴더를 나중에 복사한다.** 파일은 DB 에 적히기 전에 쓰이고 지워지지 않는다. 이 순서면 서버를 멈추지 않아도 덤프가 가리키는 파일이 모두 있다. 거꾸로 하면 덤프에는 있는데 복사본에 없는 파일이 생길 수 있다.

1. `docker compose exec -T postgres pg_dump -U postgres -Fc mintage > mintage.dump`
2. `DATA_HOST_DIR` 전체를 복사한다.

복원하는 명령은 `docs/manual/ko/how-to/deploy-server.md` 의 「백업하기」 에 있다. 덤프에는 역할이 없어 먼저 만들어야 한다.

## Komodo 에서 할 일

서버의 실제 값은 보지 않고 썼다. 순서대로 한다.

| 순서 | 할 일 | 하지 않으면 |
| --- | --- | --- |
| 1 | **`main` 에 병합하기 전에** Stack 의 Webhook 과 자동 갱신(Poll, Auto Update)을 끈다 | 준비 전에 배포가 돈다. 비밀번호가 없어 compose 가 시작하지 않는다 |
| 2 | Komodo Variables 에 Secret 을 둘 만든다. 값은 각각 `openssl rand -hex 24`. 이름 예: `MINTAGE_POSTGRES_PASSWORD`, `MINTAGE_APP_DB_PASSWORD` | |
| 3 | Stack Environment 에 두 줄을 더한다: `POSTGRES_PASSWORD=[[MINTAGE_POSTGRES_PASSWORD]]`, `MINTAGE_APP_DB_PASSWORD=[[MINTAGE_APP_DB_PASSWORD]]` | compose 가 `… is required` 로 멈춘다 |
| 4 | Environment 에 `PUBLIC_URL=<지금의 MINTAGE_PUBLIC_URL 과 같은 값>` 을 더한다. **`MINTAGE_PUBLIC_URL` 은 지우지 않는다.** 되돌릴 때 0.1.0 이 읽는다 | 더하지 않아도 뜬다. 1.0.0 부터 필요하다 |
| 5 | 서버의 override 파일에서 `mintage` 의 `networks` 에 `default` 를 넣는다. `volumes` 를 바꿔 두었으면 `migrate` 에도 똑같이 적는다. 고친 모양은 `docs/guides/deploy.md` 의 「서버에 두는 override 파일」 | 서버가 `postgres` 를 못 찾아 뜨지 않는다(`getaddrinfo ENOTFOUND postgres`) |
| 6 | Stack 설정의 Ignore Services 에 `migrate`, `grant` 를 넣는다 | 할 일을 마치고 끝난 컨테이너 때문에 Stack 이 비정상으로 보일 수 있다 |
| 7 | 병합하고, Stack 을 **멈춘 뒤** `DATA_HOST_DIR` 을 다른 디스크에 복사한다 | 옮기는 동안 옛 서버가 쓴 것을 잃는다. 새 서버가 알아채고 멈추기는 한다 |
| 8 | Deploy 한다. `migrate` → `grant` → `mintage` 의 순서로 저절로 돈다 | |
| 9 | 프록시가 컨테이너에 바로 닿으면 대상 포트를 8080 에서 3000 으로 바꾼다. 바로 못 바꾸면 override 의 `mintage` 에 `environment: { PORT: 8080 }` 을 준다. 호스트 포트(`MINTAGE_PORT`)로 닿으면 할 일이 없다 | 프록시가 502 를 낸다 |
| 10 | 위의 확인 목록을 끝내고, 1번에서 끈 것을 되돌린다 | |

- **Stack 이름을 바꾸지 않는다.** 볼륨 이름의 앞부분이라 바꾸면 빈 PostgreSQL 로 뜬다. 이때는 `sqlite-import.json` 을 보고 서버가 스스로 멈춘다.
- 서버의 Docker Compose 가 2.24.4 이상인지 먼저 본다(`docker compose version`).
- 앱은 처음부터 권한이 적은 로그인(`mintage_app`)으로 뜬다. 사람이 SQL 을 칠 일은 없다.
- `migrate` 가 실패하면 서버는 뜨지 않는다. PostgreSQL 에 반만 옮겨진 것이 없고 옛 파일은 그대로다. 로그의 까닭을 고치고 다시 Deploy 하거나 되돌린다.

## 옮기기 전에 미리 보기

서버를 멈추지 않고도 옮길 수 있는지 볼 수 있다. 새 코드를 받은 아무 폴더에서 이미지를 만들고, 데이터 폴더를 읽기 전용으로 붙인다.

```bash
docker build -t mintage-stamp:check .
docker run --rm -v "<DATA_HOST_DIR>:/data:ro" -e PUBLIC_URL=http://localhost \
  -e MINTAGE_ADMIN_TOKEN=00000000000000000000000000000000 mintage-stamp:check sqlite check
```

테이블마다의 줄 수와 해시가 나오고 `가져올 수 있습니다.` 로 끝나면 된다. 서버가 쓰는 중이면 `파일을 읽는 동안 내용이 변경됐습니다` 가 나올 수 있다. 다시 돌린다.

## 되돌리기

1. **먼저 DB 를 뜬다**(「백업의 순서」 1번). 옮긴 뒤에 바꾼 것은 이 덤프에만 있다.
2. Stack 을 멈춘다. 가리키는 커밋을 `88654fe`(0.1.0)로 바꾸고 Deploy 한다. 옮기기 직전의 자료로 바로 뜬다.
3. 프록시 포트를 3000 으로 바꿨으면 8080 으로 되돌린다. override 의 `default` 네트워크는 남아 있어도 된다.

`postgres`, `migrate`, `grant` 컨테이너가 남았다는 경고(orphan)가 나온다. 그대로 두면 된다. 볼륨은 지우지 않는다.

## 되돌렸다가 다시 올리기

그냥 올리면 `migrate` 가 SQLite 가 바뀐 것을 보고 멈춘다. 처음부터 다시 옮긴다.

1. Stack 을 멈추고 `DATA_HOST_DIR` 과 DB 를 백업한다.
2. 컨테이너를 지우고(`docker compose down`, Komodo 면 Destroy) PostgreSQL 볼륨(`<Stack 이름>_pgdata`)을 지운다.
3. `DATA_HOST_DIR` 의 `sqlite-import.json` 을 지운다. `mintage.sqlite` 와 `blobs/`, `orgs/` 는 지우지 않는다.
4. 새 버전으로 Deploy 한다. 되돌려 쓰는 동안 더한 것까지 옮겨진다.

## 자리 잡은 뒤

`DATA_HOST_DIR` 의 `mintage.sqlite`, `mintage.sqlite-wal`, `mintage.sqlite-shm`, `blobs/` 는 새 서버가 쓰지 않는다. 백업이 있으면 사람이 옮기거나 지운다. 하드 링크라 `blobs/` 를 지워도 `orgs/` 의 파일은 남는다. `orgs/` 와 `sqlite-import.json` 은 지우지 않는다.
