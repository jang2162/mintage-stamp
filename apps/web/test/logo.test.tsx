import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { render } from '@testing-library/react'

import { Logo } from '../src/layout/Logo.tsx'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')

test('logo mark is decorative next to the written name', () => {
  const { container } = render(<Logo size="sm" />)
  expect(container.textContent).toBe('mintage-stamp')
  const svg = container.querySelector('svg')!
  expect(svg.getAttribute('aria-hidden')).toBe('true')
  expect(svg.getAttribute('aria-label')).toBeNull()
})

test('index.html icons exist in public', () => {
  const links = [...readFileSync(join(web, 'index.html'), 'utf8').matchAll(/<link rel="(icon|apple-touch-icon)" href="([^"]+)"/g)]
  expect(links.map((m) => m[2])).toEqual(['/favicon.ico', '/favicon.svg', '/apple-touch-icon.png'])
  for (const [, , href] of links) expect(existsSync(join(web, 'public', href)), href).toBe(true)
})

test('index.html body points agents at llms.txt without running scripts', () => {
  const html = readFileSync(join(web, 'index.html'), 'utf8')
  expect(html.slice(html.indexOf('<body>')).replace(/<!--[^]*?-->|<[^>]*>/g, '')).toContain('/llms.txt')
})

test('the image build copies public', () => {
  // 빠지면 빌드는 성공하고 서버가 아이콘 주소에 index.html 을 200 으로 돌려줘 조용히 깨진다.
  expect(readFileSync(resolve(web, '../../Dockerfile'), 'utf8')).toMatch(/^COPY apps\/web\/public apps\/web\/public$/m)
})
