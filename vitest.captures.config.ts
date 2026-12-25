import { defineConfig } from 'vitest/config'

/** Capturebound 에 올릴 이 앱의 화면을 찍는다. 시험이 아니다. `pnpm captures` 가 웹을 묶은 뒤 돌린다. */
export default defineConfig({
  test: {
    globals: true,
    include: ['apps/web/e2e/captures.ts'],
    globalSetup: ['apps/server/test/global-setup.ts'],
    testTimeout: 180_000,
  },
})
