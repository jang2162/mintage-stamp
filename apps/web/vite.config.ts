import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// 개발 서버는 API 를 로컬 서버로 넘긴다. Host 를 바꾸지 않아야(changeOrigin 없음) 서버의 Origin 검사가 개발 주소를 자기 출처로 본다.
const target = `http://127.0.0.1:${process.env.MINTAGE_DEV_API_PORT ?? 8080}`

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // 서버 CSP(font-src 'self')가 data: 글꼴을 막는다. 작은 자산도 파일로 낸다.
  build: { assetsInlineLimit: 0 },
  server: {
    proxy: {
      '/api': target,
      '/llms.txt': target,
    },
  },
})
