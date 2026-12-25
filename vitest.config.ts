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
