# Glossary

Use one name for one thing in every document. Screen names follow the web admin, which is in Korean.

| English | 한국어 | Meaning |
| --- | --- | --- |
| source | 원본 | An image you upload, such as a logo or a screenshot |
| slot | 슬롯 | The name a source is stored under, such as `logo` |
| output | 산출물 | What the server renders for one combination of profile, shot, device and locale |
| preset | 프리셋 | The sizes and formats a channel requires, such as `web/og` |
| profile | 프로필 | A named use of a preset in a project |
| template | 템플릿 | The layout an output is drawn with |
| shot | 장 | One image in a profile that has several, such as App Store screenshots |
| locale | 언어 | A language code, such as `en` or `ko` |
| device | 기기 | A device size in a preset, such as `iphone-6.9` |
| project | 프로젝트 | The unit on the server that owns sources, a configuration, templates and outputs |
| project configuration | 프로젝트 설정 | The locales and profiles of a project, kept on the server |
| version | 버전 | The number that goes up each time a configuration, template or source changes |
| lock file | 잠금 파일 | `mintage-lock.json`, the record of downloaded files |
| account | 계정 | The username and password a person signs in with |
| admin token | 관리자 토큰 | The operator's token up to 0.2.x, `MINTAGE_ADMIN_TOKEN` |
| setup link | 설정 링크 | The link in a new server's log that creates the first account |
| recovery link | 복구 링크 | The link that sets a new password |
| second factor | 2단계 인증 | What a person proves after the password: an authenticator app or a passkey |
| authenticator app | 인증 앱 | The app that shows a 6-digit code |
| passkey | 패스키 | A device that signs a person in with a fingerprint, a face or a PIN |
| recovery code | 복구 코드 | A code that replaces the second factor once |
| web admin | 웹 관리 화면 | The screens at the server's address |
| repository | 저장소 | The Git repository that holds `mintage.json` |
