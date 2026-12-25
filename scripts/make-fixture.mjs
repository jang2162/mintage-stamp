/**
 * 0.1.0 서버로 지어낸 자료를 만들어 `apps/server/test/fixtures/0.1.0/` 에 남긴다. 업그레이드 시험이 이것을 옮긴다.
 *
 * 0.1.0 의 서버 코드가 있어야 한다. 다시 만들려면 `v0.1.0` 태그를 따로 체크아웃해 의존성을 설치하고 그 경로를 준다.
 *
 *   node scripts/make-fixture.mjs <v0.1.0 체크아웃>
 *
 * - `clean/mintage.sqlite`: 정상 종료한 서버의 DB
 * - `killed/mintage.sqlite`, `-wal`: 생성 도중에 강제로 꺼진 서버의 DB. 마지막 저장은 `-wal` 에만 있다
 * - `blobs/`: 두 DB 가 함께 쓰는 파일
 * - `tokens.json`: 지어낸 토큰의 원문. DB 에는 해시만 있다
 */
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const checkout = process.argv[2]
if (!checkout) throw new Error('사용법: node scripts/make-fixture.mjs <v0.1.0 체크아웃>')
const OLD = resolve(checkout)
const OUT = resolve(import.meta.dirname, '../apps/server/test/fixtures/0.1.0')
const FIX = join(OLD, 'packages/core/test/fixtures')
const { start } = await import(pathToFileURL(join(OLD, 'apps/server/src/main.ts')).href)

const ADMIN = 'fixture-admin-token-0123456789abcdef'
const work = mkdtempSync(join(tmpdir(), 'mintage-fixture-'))
const env = { MINTAGE_ADMIN_TOKEN: ADMIN, MINTAGE_PUBLIC_URL: 'http://localhost', MINTAGE_DATA_DIR: work, MINTAGE_WORKERS: '1' }
const image = (name) => readFileSync(join(FIX, 'images', name))

let server
async function call(method, path, body, { headers = {}, token = ADMIN, expect = [200, 201, 204] } = {}) {
  const raw = body instanceof Uint8Array
  const res = await fetch(`${server.url}/api/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...headers },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  })
  const text = await res.text()
  if (!expect.includes(res.status)) throw new Error(`${method} ${path}: ${res.status} ${text}`)
  return text ? JSON.parse(text) : null
}
const settle = async (p) => {
  while (!(await call('GET', `/projects/${p}/jobs?wait=60`)).done);
}

server = await start(env, { port: 0 })

// 글꼴과 프리셋: 모든 프로젝트가 나눠 쓴다. 대문자와 기호가 섞인 이름은 정렬 순서를 보려는 것이다.
const woff = readFileSync(join(FIX, 'fonts/inter-latin-400-normal.woff'))
await call('PUT', '/fonts/inter.x', woff)
await call('PUT', '/fonts/Inter?weight=700&style=italic', woff)
await call('PUT', '/fonts/Inter-B', woff)
const card = (title, width) => ({ title, localized: true, outputs: [{ name: 'card', width, height: 40, format: 'png', alpha: false }] })
await call('PUT', '/presets/custom/card', card('카드', 64), { headers: { 'If-None-Match': '*' } })
await call('PUT', '/presets/custom/card', card('카드 2', 80), { headers: { 'If-Match': '"v1"' } })
await call('PUT', '/presets/custom/Unused_x', card('안 쓰는 것', 32), { headers: { 'If-None-Match': '*' } })

for (const p of ['tote-notes', 'tote', 'tote0']) await call('PUT', `/projects/${p}`)
const tokens = {
  admin: ADMIN,
  push: (await call('POST', '/tokens', { name: '모든 프로젝트', scope: 'push' })).token,
  read: (await call('POST', '/tokens', { name: 'O\'Brien "읽기"\n둘째 줄', scope: 'read', project: 'tote-notes' })).token,
}
const gone = await call('POST', '/tokens', { name: '폐기한 토큰', scope: 'push', project: 'tote' })
tokens.revoked = gone.token

// 두 프로젝트가 같은 그림을 쓴다.
for (const p of ['tote-notes', 'tote']) await call('PUT', `/projects/${p}/sources/logo`, image('logo.svg'), { token: tokens.push })
await call('PUT', '/projects/tote-notes/sources/logo', image('logo.png'), { token: tokens.push })
await call('PUT', '/projects/tote-notes/sources/logo?locale=ko', image('wide.png'), { token: tokens.push })
await call('PUT', '/projects/tote-notes/sources/Logo.alt', image('wide.png'), { token: tokens.push })
await call('PUT', '/projects/tote-notes/sources/logo-2', image('logo.svg'), { token: tokens.push })
await call('GET', '/projects/tote-notes/sources', undefined, { token: tokens.read })

const asset = await call('PUT', '/projects/tote-notes/assets', image('logo.png'))
await call('PUT', '/projects/tote-notes/assets', image('wide.png'))
const template = (fill) => ({
  layers: [
    { type: 'rect', fill },
    { type: 'image', asset: asset.hash, x: 2, y: 2, w: 20, h: 20, fit: 'contain' },
    {
      type: 'text',
      var: 'title',
      x: 24,
      y: 6,
      w: 54,
      font: 'Pretendard',
      size: 12,
      weight: 700,
      color: '#111111',
      align: 'left',
      maxLines: 1,
    },
  ],
})
await call('PUT', '/projects/tote-notes/templates/card', template('#ffffff'), { headers: { 'If-None-Match': '*' }, token: tokens.push })
await call('PUT', '/projects/tote-notes/templates/card', template('#ffeecc'), { headers: { 'If-Match': '"v1"' } })
await call('POST', '/projects/tote-notes/templates/card/revert', { version: 1, ifMatch: '"v2"' })
await call('PUT', '/projects/tote-notes/templates/Card-b', template('#000000'), { headers: { 'If-None-Match': '*' } })

const config = {
  locales: ['ko', 'en'],
  defaultLocale: 'ko',
  profiles: {
    card: { preset: 'custom/card', template: 'project/card', vars: { title: { ko: '한눈에 "정리"', en: 'Tidy \\ up' } } },
    'card-raw': { preset: 'custom', template: 'project/card', size: [48, 24], vars: { title: 'A' } },
    Broken: { preset: 'github/social-preview', sources: { logo: 'missing' }, vars: { title: '없는 원본' } },
  },
}
await call('PUT', '/projects/tote-notes/config', config, { headers: { 'If-Match': '"v1"' }, token: tokens.push })
const toteConfig = {
  ...config,
  profiles: {
    icon: { preset: 'custom', size: [16, 16], template: 'builtin/og-basic', vars: { title: 'T' } },
    // 색이 아닌 값이라 생성이 실패한다.
    bad: {
      preset: 'custom',
      size: [16, 16],
      template: 'builtin/banner-basic',
      vars: { title: 'T', 'brand.background': 'url(x)', 'brand.foreground': '#fff' },
    },
  },
}
await call('PUT', '/projects/tote/config', toteConfig, { headers: { 'If-Match': '"v1"' }, token: gone.token })
await call('DELETE', `/tokens/${gone.id}`)
await settle('tote-notes')
await settle('tote')
const login = await fetch(`${server.url}/api/v1/session`, { method: 'POST', body: JSON.stringify({ token: ADMIN, remember: true }) })
tokens.session = /mintage_session=([^;]+)/.exec(login.headers.get('set-cookie'))[1]
await server.close()

// 같은 시각에 올린 원본. 0.1.0 은 이때 나중에 넣은 것을 먼저 보인다. HTTP 로는 같은 밀리초를 맞추기 어려워 시각만 맞춘다.
const db = new DatabaseSync(join(work, 'mintage.sqlite'))
db.exec(
  `UPDATE sources SET created_at = (SELECT MIN(created_at) FROM sources WHERE project = 'tote-notes') WHERE project = 'tote-notes' AND slot = 'logo'`,
)
// 세션이 시험할 때 끝나 있지 않게 한다.
db.exec(`UPDATE sessions SET expires_at = '2099-01-01T00:00:00.000Z'`)
db.close()

rmSync(OUT, { recursive: true, force: true })
for (const dir of ['clean', 'killed']) mkdirSync(join(OUT, dir), { recursive: true })
copyFileSync(join(work, 'mintage.sqlite'), join(OUT, 'clean/mintage.sqlite'))

// 생성이 끝나지 않는 서버에 새 원본을 올리고, 닫지 않은 채 파일을 복사한다.
server = await start(env, { port: 0, generate: () => new Promise(() => {}) })
await call('PUT', '/projects/tote/sources/logo', image('logo.png'))
await call('PUT', '/projects/tote-notes/templates/card', template('#ccffee'), { headers: { 'If-Match': '"v3"' } })
await call('PUT', '/projects/tote-notes/templates/card', template('#eeccff'), { headers: { 'If-Match': '"v4"' } })
for (const s of ['', '-wal']) copyFileSync(join(work, `mintage.sqlite${s}`), join(OUT, `killed/mintage.sqlite${s}`))
cpSync(join(work, 'blobs'), join(OUT, 'blobs'), { recursive: true })
writeFileSync(join(OUT, 'tokens.json'), `${JSON.stringify(tokens, null, 2)}\n`)
rmSync(work, { recursive: true, force: true })
console.log(`${OUT} 에 표본을 만들었다`)
process.exit(0)
