# 계획 3(CLI)으로 넘긴 일

계획 1·2 의 최종 리뷰가 CLI 몫으로 넘긴 것이다. 계획 3 을 쓸 때 반영하고, 반영했으면 이 문서를 지운다.

- **출력 경로가 레포 루트를 가리키는 경우를 막는다.** 빈 `out` 이나 `.` 은 서버 검증을 통과하고 레포 루트 자체를 가리킨다. CLI 는 레포 루트·디렉터리를 파일 쓰기 대상으로 받지 않고, 파일 삭제를 재귀로 하지 않는다.
- **잠금 파일에는 `filesFingerprint` 를 적는다.** `OutputInfo.fingerprint` 는 목표 지문이고, 받은 `files` 를 만든 지문은 `filesFingerprint` 다. 둘은 `status === 'done'` 일 때만 같다.
- **`push` 가 덮기 전 차이는 파싱한 값으로 견준다.** `GET /api/v1/projects/:p/manifest` 는 다시 직렬화한 JSON 을 돌려주므로 텍스트 비교는 소음이 난다.
- **`mintage.json` 의 `$schema` 키를 허용한다.** 지금 매니페스트 검증은 엄격해서 모르는 키를 거부한다. CLI 가 JSON 스키마를 낼 때 `$schema` 를 허용 키로 더한다.
- **`filesFingerprint` 열이 생기기 전에 만든 개발용 DB 는 지운다.** 배포 전이라 마이그레이션을 두지 않았다(스키마 `user_version` 1).
