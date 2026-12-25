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

test('every icon address in index.html and the manifest has a file', async () => {
  const { FAVICONS } = await import('../vite.config.ts')
  const html = readFileSync(join(web, 'index.html'), 'utf8')
  const links = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon|manifest)" href="([^"]+)"/g)].map((m) => m[1]!)
  expect(links).toEqual(['/favicon.ico', '/favicon-96x96.png', '/favicon.svg', '/apple-touch-icon.png', '/app.webmanifest'])
  const { icons } = JSON.parse(readFileSync(join(web, 'public/app.webmanifest'), 'utf8')) as { icons: { src: string }[] }
  for (const href of [...links, ...icons.map((i) => i.src)]) {
    const dir = FAVICONS.includes(href.slice(1)) ? 'brand/favicon' : 'public'
    expect(existsSync(join(web, dir, href)), href).toBe(true)
  }
})

test('index.html body points agents at llms.txt without running scripts', () => {
  const html = readFileSync(join(web, 'index.html'), 'utf8')
  expect(html.slice(html.indexOf('<body')).replace(/<!--[^]*?-->|<[^>]*>/g, '')).toContain('/llms.txt')
})

test('the image build copies the icons', () => {
  // public 이 빠지면 빌드는 성공하고 서버가 아이콘 주소에 index.html 을 200 으로 돌려줘 조용히 깨진다.
  const dockerfile = readFileSync(resolve(web, '../../Dockerfile'), 'utf8')
  for (const dir of ['public', 'brand/favicon']) expect(dockerfile).toContain(`\nCOPY apps/web/${dir} apps/web/${dir}\n`)
})
