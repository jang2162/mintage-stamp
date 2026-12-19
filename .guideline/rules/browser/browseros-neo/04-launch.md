---
load: reference
when: "BrowserOS neo 가 꺼져 있어 켜야 하거나, MCP 는 답하는데 탭이 열리지 않을 때"
---

# neo 를 켤 때

## 켠 뒤 MCP 가 답할 때까지 기다린다 — 포트는 neo 설정에서 읽는다

```bash
open -g -a "BrowserOS neo"
port=$(plutil -extract ports.proxy raw "$HOME/Library/Application Support/BrowserClaw/.browseros/config.json")
curl -s -o /dev/null -w '%{http_code}\n' --max-time 40 --retry 40 --retry-delay 1 \
  --retry-connrefused "http://127.0.0.1:${port:?neo 설정에서 포트를 읽지 못했다}/mcp"
```

`406` 이 정상 응답이다.

- **Why:** 포트는 머신마다 다를 수 있다. 번호를 박아 두면 다른 머신에서는 켜진 neo 를 40초 기다린 뒤 꺼진 것으로 오판한다.
- **How to apply:** **세션을 열기 전에 켜 둔다.** 앱을 로그인 항목에 넣어 두면 이 조건을 매번 기억하지 않아도 된다.

## MCP 가 406 으로 답해도 창이 없으면 탭을 못 연다

- **Why:** neo 에 창이 하나도 없으면 `tabs action="new"` 가 `No browser window available` 로 실패한다. MCP 는 답하므로 neo 가 멀쩡해 보인다.
- **How to apply:** `windows action="create"` 로 창을 만든다. 그것도 `No profile available` 이면 에이전트가 풀 수 없다 — 사람에게 neo 를 다시 띄우게 하거나, 독립 브라우저로 확인하고 그 사실을 보고서에 적는다.
