import { defineConfig } from 'vitest/config'

/** Capturebound 에 올릴 이 앱의 화면을 찍는다. 시험이 아니다. `pnpm captures` 가 웹을 묶은 뒤 돌린다. */
export default defineConfig({
  test: {
    globals: true,
    include: ['apps/web/e2e/captures.ts'],
    globalSetup: ['apps/server/test/global-setup.ts'],
    testTimeout: 180_000,
    // 에이전트가 돌리면 vitest 가 통과한 시험의 출력을 숨긴다. 웹 캡처의 경고가 거기 있다.
    reporters: ['default'],
  },
})
