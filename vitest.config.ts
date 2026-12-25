import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'core',
          include: ['packages/*/test/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          // 이 둘만 PostgreSQL 을 쓴다. core 와 web 의 시험은 Docker 없이 돈다.
          name: 'server',
          include: ['apps/{cli,server}/test/**/*.test.ts'],
          // 시험마다 DB 를 만든다. 다른 작업으로 바쁜 컴퓨터에서 5초를 넘길 수 있다.
          testTimeout: 20_000,
          globalSetup: ['apps/server/test/global-setup.ts'],
        },
      },
      {
        extends: true,
        // jsdom 은 apps/web 의 개발 의존성이라 루트를 그 폴더로 둬야 찾는다.
        root: 'apps/web',
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['test/**/*.test.{ts,tsx}'],
          setupFiles: ['test/setup.ts'],
        },
      },
    ],
  },
})
