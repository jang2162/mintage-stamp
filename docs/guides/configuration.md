# 서버가 읽는 환경 변수

| 변수 | 필수 | 기본값 | 시크릿 | 공개 | 설명 |
| --- | --- | --- | --- | --- | --- |
| `DEPLOYMENT_MODE` | 아니오 | `selfhost` | 아니오 | `deploymentMode` | 배포 형태(selfhost 또는 cloud). 실행 중에 바뀌지 않는다. |
| `PUBLIC_URL` | 예 | - | 아니오 | `publicUrl` | 외부에서 접속하는 주소. 링크·쿠키·OIDC 콜백·웹훅 생성에 쓴다. |
| `HOST` | 아니오 | `0.0.0.0` | 아니오 | 아니오 | 서버가 바인딩할 주소. |
| `PORT` | 아니오 | `3000` | 아니오 | 아니오 | 서버가 듣는 포트(1~65535). |
| `TRUST_PROXY` | 아니오 | - | 아니오 | 아니오 | 신뢰할 프록시의 IP·대역(쉼표 구분, `loopback`·`linklocal`·`uniquelocal`도 된다). 실제 클라이언트 IP 판단(감사 로그, rate limit)에 쓴다. 모든 주소(`/0`)와 `true`, 홉 수는 받지 않는다. |
| `LOG_LEVEL` | 아니오 | `info` | 아니오 | 아니오 | 로그 수준(fatal, error, warn, info, debug, trace). |
| `LOG_FORMAT` | 아니오 | `json` | 아니오 | 아니오 | 로그 형식(json 또는 pretty). |
| `TELEMETRY_DISABLED` | 아니오 | `false` | 아니오 | 아니오 | true면 익명 사용 통계 전송을 끈다. |
| `AUTH_SECRET` | 예 | - | 예 | 아니오 | 로그인 쿠키에 서명하는 비밀 키(32글자 이상). 로그인에 쓰는 값이 아니다. 바꾸면 모두 다시 로그인한다. 만들기: `openssl rand -base64 32` |
| `SECRET_ENCRYPTION_KEYS` | 예 | - | 예 | 아니오 | DB에 저장하는 비밀값을 암호화하는 키 목록(`id:base64 32바이트`, 쉼표 구분, 첫 키로 암호화). 키 만들기: `echo "k1:$(openssl rand -base64 32)"` |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | 아니오 | - | 아니오 | 아니오 | OTLP 수집기 주소. 비우면 트레이스를 내보내지 않는다. |
| `OTEL_SERVICE_NAME` | 아니오 | - | 아니오 | 아니오 | 트레이스에 표시할 서비스 이름. |
| `DATABASE_URL` | 예 | - | 예 | 아니오 | PostgreSQL 접속 URL. 비밀번호를 담는다. |
| `DATABASE_POOL_MAX` | 아니오 | `10` | 아니오 | 아니오 | DB 연결 풀의 최대 연결 수. |
| `MIGRATE_ON_START` | 아니오 | `false` | 아니오 | 아니오 | true면 시작할 때 마이그레이션을 먼저 실행한다. 기본은 별도 migrate 단계. |
| `MINTAGE_DATA_DIR` | 아니오 | `/data` | 아니오 | 아니오 | 원본과 산출물 파일을 둘 디렉터리. |
| `MINTAGE_WORKERS` | 아니오 | `2` | 아니오 | 아니오 | 동시에 만드는 산출물 수(1~8). |
| `MINTAGE_WEB_DIR` | 아니오 | - | 아니오 | 아니오 | 빌드한 웹 관리 화면의 디렉터리. 비우면 API만 제공한다. 이미지에는 정해져 있다. |
