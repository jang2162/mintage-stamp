import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          include: ['packages/*/test/**/*.test.ts', 'apps/{cli,server}/test/**/*.test.ts'],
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
