import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// 개발 서버는 API 를 로컬 서버로 넘긴다. Host 를 바꾸지 않아야(changeOrigin 없음) 서버의 Origin 검사가 개발 주소를 자기 출처로 본다.
const target = `http://127.0.0.1:${process.env.MINTAGE_DEV_API_PORT ?? 3000}`

/**
 * 파비콘 묶음에서 뿌리에 낼 파일. 묶음의 나머지는 앱 아이콘까지 작은 크기 전용 마크로 그린 것이라 내지 않는다(`docs/guides/icons.md`).
 * 묶을 때만 낸다. 개발 서버에는 `public/` 의 `favicon.svg` 가 있다.
 */
export const FAVICONS = ['favicon.ico', 'favicon-96x96.png']

function favicons(): Plugin {
  return {
    name: 'favicons',
    apply: 'build',
    async generateBundle() {
      for (const fileName of FAVICONS) {
        this.emitFile({ type: 'asset', fileName, source: await readFile(join(import.meta.dirname, 'brand/favicon', fileName)) })
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), favicons()],
  // 서버 CSP(font-src 'self')가 data: 글꼴을 막는다. 작은 자산도 파일로 낸다.
  build: { assetsInlineLimit: 0 },
  server: {
    proxy: {
      '/api': target,
      '/llms.txt': target,
    },
  },
})
