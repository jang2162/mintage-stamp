/**
 * 이 앱의 화면을 찍어 `temp/captures/` 에 둔다. 폴더 안의 경로가 Capturebound 의 화면 키다(`docs/guides/captures.md`).
 *
 * 코드가 같으면 그림도 같아야 한다. 조금이라도 다르면 고치지 않은 화면이 새 버전으로 올라간다.
 * 그래서 서버와 브라우저의 시계를 세우고, 포트를 열지 않고 요청을 이 프로세스의 앱에 바로 넘긴다.
 * 자료는 모두 지어낸 것이다. 올린 캡처는 지울 수 없다.
 */
import { createHmac } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { Auth } from '@sillplate/auth'
import { saveWebCapture } from 'capturebound/web'
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright'
import { onTestFinished, vi } from 'vitest'

import { createApp } from '../../server/src/app.ts'
import { BlobStorage } from '../../server/src/blobs.ts'
import { loadConfig } from '../../server/src/config.ts'
import { createLogin } from '../../server/src/login.ts'
import { JobQueue } from '../../server/src/worker.ts'
import { serverDb } from '../../server/test/pg.ts'

const OUT = fileURLToPath(new URL('../../../temp/captures', import.meta.url))
const WEB = fileURLToPath(new URL('../dist', import.meta.url))
const ORIGIN = 'https://stamp.example.com'
const SECRET = 'example-cookie-secret-not-real-0000000000'
const KEYS = `example:${Buffer.alloc(32, 1).toString('base64')}`
const ADMIN = 'example-admin-token-not-real-0000000000'
const ACCOUNT = { organizationName: '책방 디자인 팀', username: 'mina', password: 'example password not real' }
const PROFILES: Record<string, BrowserContextOptions> = {
  'desktop-1440': { viewport: { width: 1440, height: 900 } },
  'mobile-390': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
}
/** 자료의 첫 시각과 화면을 보는 시각 */
const SEEDED = Date.parse('2026-01-05T01:00:00Z')
const NOW = Date.parse('2026-01-06T03:00:00Z')

/** 이 글이 나왔다. */
const text = (value: string) => (page: Page) => page.getByText(value, { exact: true }).first().waitFor()

/**
 * 화면 키, 주소, 다 읽었다는 표시. 키는 한 번 올리면 바꾸지 않는다. 이름은 `capturebound.yaml` 에 적는다.
 *
 * 표시는 그 화면의 요청이 모두 끝나야 나오는 것으로 고른다. 제목은 불러오는 중에도 있고, `networkidle` 은 요청 사이가
 * 0.5초만 벌어져도 지나간다. 그러면 불러오는 중인 화면이 찍히고도 성공으로 끝난다.
 */
const SHOTS: [key: string, path: string, ready: (page: Page) => Promise<unknown>][] = [
  ['projects', '/', text('rainlog')],
  ['presets', '/presets', text('custom/blog-cover')],
  ['tokens', '/tokens', text('디자인 노트북')],
  ['security', '/security', text('iPhone')],
  // 로그인한 지 오래된 세션이라 바꾸기 전에 묻는다.
  [
    'security@confirm',
    '/security',
    async (page) => {
      await page.getByRole('button', { name: '새로 발급' }).click()
      await page.getByRole('dialog').getByRole('button', { name: '새로 발급' }).click()
      const dialog = page.getByRole('dialog', { name: '본인 확인' })
      await dialog.waitFor()
      // 좁은 화면에서는 react-aria 가 화면 키보드를 0.6초까지 기다렸다가 창을 보인다. 그동안은 투명하다.
      await page.waitForFunction((el) => el!.checkVisibility({ opacityProperty: true }), await dialog.elementHandle())
    },
  ],
  ['project/overview', '/p/bookshop', text('favicon/-/-/-')],
  ['project/sources', '/p/bookshop/sources', text('screen-list')],
  // 버전 기록은 설정이 나온 뒤에 읽는다.
  ['project/config', '/p/bookshop/config', text('v1')],
  ['project/outputs', '/p/bookshop/outputs', text('favicon/-/-/-')],
  ['project/outputs@empty', '/p/new-app/outputs', text('산출물이 없습니다')],
  // 카드의 그림은 산출물 목록까지 와야 나온다.
  ['project/templates', '/p/bookshop/templates', (page) => page.getByAltText('builtin/og-basic').waitFor()],
  // 서버가 그린 미리보기는 0.5초 뒤에 부른다. 좁은 화면에서는 숨은 탭에 있다. 누락된 항목과 캔버스의 글꼴도 따로 읽는다.
  [
    'project/template-editor',
    '/p/bookshop/templates/store-frame/edit',
    (page) =>
      Promise.all([
        page.getByAltText('미리보기').waitFor({ state: 'attached' }),
        text('문구 title')(page),
        page.waitForFunction(() => [...document.fonts].some((font) => font.family.includes('Pretendard') && font.status === 'loaded')),
      ]),
  ],
  ['project/connect', '/p/bookshop/connect', text('mintage.json 미리보기')],
]

/** 로그인하기 전의 화면. 서버의 상태마다 앱을 따로 띄운다. */
type Gate = { key: string; app: App; path: string; ready: (page: Page) => Promise<unknown> }

type App = ReturnType<typeof createApp>

/** 인증 앱의 키와 복구 코드는 난수다. 화면에는 지어낸 값을 보여 찍을 때마다 같은 그림이 나오게 한다. */
const EXAMPLE_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const EXAMPLE_CODES = [
  '7KQ2M-9TX4C-HB6RN',
  '3WYPD-J81VE-5QGZA',
  'R2N7C-XK04H-TM9SB',
  'D6FPV-3ZQ8W-Y1JKG',
  '9HBAT-W5M2X-C7RNE',
  'K4VZJ-0PD6Q-8SGYF',
  'X1CMR-E9T3H-2NWKB',
  'Q8YGD-7AVJ5-F0PZS',
  '5TNWE-B6KXC-M3HRQ',
  'Z0JSF-4GYP2-V9DTA',
]

/** admin 을 주면 0.2.x 에서 막 올린 서버, 아니면 새로 설치한 서버다. */
async function startApp(
  opts: { admin?: string } = {},
): Promise<{ app: App; queue: JobQueue; auth: Auth; pool: Awaited<ReturnType<typeof serverDb>>['pg']['pool'] }> {
  const data = await mkdtemp(join(tmpdir(), 'mintage-captures-'))
  onTestFinished(() => rm(data, { recursive: true, force: true }))
  const config = loadConfig({ AUTH_SECRET: SECRET, SECRET_ENCRYPTION_KEYS: KEYS, PUBLIC_URL: ORIGIN, MINTAGE_WEB_DIR: WEB })
  const db = await serverDb(opts)
  const blobs = new BlobStorage(data)
  // 하나씩 만들어야 끝나는 순서가 늘 같다.
  const queue = new JobQueue({ db, blobs, concurrency: 1 })
  await queue.start()
  onTestFinished(() => queue.stop())
  const auth = createLogin(config, db.pg)
  return { app: createApp({ config, db, blobs, queue, auth }), queue, auth, pool: db.pg.pool }
}

const logo = (back: string, front: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" rx="112" fill="${back}"/><path d="M116 150c56-22 104-16 140 16 36-32 84-38 140-16v212c-56-22-104-16-140 16-36-32-84-38-140-16z" fill="${front}"/><path d="M256 166v212" stroke="${back}" stroke-width="20"/></svg>`

const phone = (back: string, accent: string, rows: number[]) => {
  const items = rows.map((width, i) => {
    const y = 300 + i * 170
    return `<rect x="40" y="${y}" width="580" height="146" rx="28" fill="#fff"/><circle cx="106" cy="${y + 73}" r="34" fill="${accent}"/><rect x="164" y="${y + 40}" width="${width}" height="26" rx="8" fill="#374151"/><rect x="164" y="${y + 84}" width="${width * 0.7}" height="20" rx="8" fill="#9ca3af"/>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 660 1434" width="660" height="1434"><rect width="660" height="1434" fill="${back}"/><rect x="40" y="110" width="280" height="44" rx="12" fill="#1f2937"/><rect x="40" y="190" width="580" height="72" rx="24" fill="#e5e7eb"/>${items.join('')}</svg>`
}

async function seed(app: App, queue: JobQueue) {
  let at = SEEDED
  const call = async (method: string, path: string, body?: string | object, headers: Record<string, string> = {}, token = ADMIN) => {
    vi.setSystemTime((at += 7 * 60_000))
    const isJson = typeof body === 'object'
    const res = await app.request(`/api/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(isJson ? { 'content-type': 'application/json' } : {}), ...headers },
      body: isJson ? JSON.stringify(body) : body,
    })
    const text = await res.text()
    if (!res.ok) throw new Error(`준비하지 못했다: ${method} ${path} ${res.status} ${text}`)
    await queue.drain()
    return text ? JSON.parse(text) : undefined
  }
  const create = { 'If-None-Match': '*' }
  const source = (project: string, slot: string, svg: string, locale = '*') =>
    call('PUT', `/projects/${project}/sources/${slot}?locale=${encodeURIComponent(locale)}`, svg)
  const config = (project: string, version: number, value: object) =>
    call('PUT', `/projects/${project}/config`, value, { 'If-Match': `"v${version}"` })

  for (const project of ['bookshop', 'pocket-atlas', 'rainlog', 'new-app']) await call('PUT', `/projects/${project}`)
  await source('pocket-atlas', 'logo', logo('#1d4ed8', '#dbeafe'))
  await config('pocket-atlas', 1, {
    locales: ['en'],
    defaultLocale: 'en',
    profiles: { logo: { preset: 'logo' }, og: { preset: 'web/og', vars: { title: 'Pocket Atlas' } } },
  })
  await source('rainlog', 'logo', logo('#7c3aed', '#ede9fe'))
  await config('rainlog', 1, {
    locales: ['ko'],
    defaultLocale: 'ko',
    profiles: { og: { preset: 'web/og', vars: { title: '오늘의 비' } } },
  })

  await source('bookshop', 'logo', logo('#0f766e', '#ccfbf1'))
  await source('bookshop', 'logo', logo('#7c2d12', '#fed7aa'))
  await source('bookshop', 'screen-home', phone('#f3f4f6', '#ea580c', [300, 240, 330, 260, 290, 220]), 'ko')
  await source('bookshop', 'screen-home', phone('#f3f4f6', '#0ea5e9', [260, 330, 240, 290, 220, 300]), 'en')
  await source('bookshop', 'screen-list', phone('#fff7ed', '#f59e0b', [220, 300, 260, 330, 240, 290]))
  const frame = await call('GET', '/templates/builtin/appstore-frame')
  frame.layers[0].fill = '#fed7aa'
  frame.layers[1].color = '#431407'
  await call('PUT', '/projects/bookshop/templates/store-frame', frame, create)
  const web = {
    favicon: { preset: 'favicon', sources: { icon: 'logo' } },
    og: { preset: 'web/og', template: 'builtin/og-basic', vars: { title: { ko: '골목 끝 작은 책방', en: 'A small bookshop' } } },
  }
  const locales = { locales: ['ko', 'en'], defaultLocale: 'ko' }
  await config('bookshop', 1, { ...locales, profiles: web })
  const shots = [
    { id: 'home', sources: { screen: 'screen-home' }, vars: { title: { ko: '이번 주에 들어온 책', en: 'New this week' } } },
    // 영어 문구가 없어 산출물 하나가 실패한다.
    { id: 'list', sources: { screen: 'screen-list' }, vars: { title: { ko: '서가에서 바로 찾기' } } },
  ]
  const appstore = { preset: 'appstore', devices: ['iphone-6.9'], template: 'project/store-frame', shots }
  await config('bookshop', 2, { ...locales, profiles: { ...web, appstore } })

  const outputs = [{ name: 'cover', width: 1600, height: 900, format: 'jpeg', alpha: false }]
  await call(
    'PUT',
    '/presets/custom/blog-cover',
    { title: '블로그 표지', localized: true, defaultTemplate: 'builtin/og-basic', outputs },
    create,
  )
  await call('POST', '/tokens', { name: 'bookshop CI', scope: 'read', project: 'bookshop' })
  const { token } = await call('POST', '/tokens', { name: '디자인 노트북', scope: 'push' })
  await call('GET', '/projects', undefined, {}, token)
}

/**
 * 브라우저에서 돈다. `Date` 만 세운다. `page.clock` 은 `performance` 의 기록까지 비워, 웹 캡처가 글꼴을 읽은 적 없는
 * 것으로 보고 뺀다.
 */
function fixDate(now: number) {
  const Real = Date
  globalThis.Date = class extends Real {
    constructor(...args: unknown[]) {
      super(...((args.length ? args : [now]) as [number]))
    }
    static override now() {
      return now
    }
  } as DateConstructor
}

/** 새로 설치한 서버와, 0.2.x 에서 막 올린 서버와, 이미 쓰는 서버의 로그인 전 화면. */
async function gates(used: { app: App; auth: Auth }): Promise<Gate[]> {
  const label = (name: string) => (page: Page) => page.getByLabel(name, { exact: true }).waitFor()
  const fresh = await startApp()
  const upgraded = await startApp({ admin: ADMIN })
  const lines: string[] = []
  await fresh.auth.announceSetup((line) => lines.push(line))
  const key = lines.join('\n').match(/#(\S+)/)![1]!
  const late = await startApp()
  const expired: string[] = []
  await late.auth.announceSetup((line) => expired.push(line))
  await late.pool.query(`UPDATE core.instance SET setup_key_expires_at = now() - interval '1 hour'`)
  const link = new URL((await used.auth.createRecoveryLink(ACCOUNT.username)).url)
  return [
    { key: 'login', app: used.app, path: '/login', ready: label('비밀번호') },
    { key: 'setup', app: fresh.app, path: `/setup#${key}`, ready: label('조직 이름') },
    { key: 'setup@key', app: fresh.app, path: '/setup', ready: label('설정 키') },
    {
      key: 'setup@expired',
      app: late.app,
      path: `/setup#${expired.join('\n').match(/#(\S+)/)![1]}`,
      ready: text('설정 키가 만료되었습니다'),
    },
    { key: 'setup@upgraded', app: upgraded.app, path: '/setup', ready: label('현재 관리자 토큰') },
    { key: 'recover', app: used.app, path: `/recover${link.hash}`, ready: label('새 비밀번호') },
  ]
}

/** 인증 앱이 지금 보일 코드. 서버의 시계도 세워 두었다. */
function appCode(secret: string): string {
  const bits = Array.from(secret, (c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(NOW / 30_000)))
  const mac = createHmac('sha1', key).update(counter).digest()
  return String((mac.readUInt32BE(mac.at(-1)! & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

const signIn = async (page: Page) => {
  await page.getByLabel('사용자 이름 또는 이메일').fill(ACCOUNT.username)
  await page.getByLabel('비밀번호', { exact: true }).fill(ACCOUNT.password)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
}

/** 로그인과 첫 설정을 걸어가며 찍는다. 서버의 상태를 바꾸므로 폭마다 새 서버를 띄운다. */
async function walk(browser: Browser, used: App, options: BrowserContextOptions, shoot: (page: Page, key: string) => Promise<void>) {
  const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name }).waitFor()

  const known = await open(browser, used, options, undefined)
  await known.goto('/login')
  await signIn(known)
  await heading(known, '2단계 인증')
  await shoot(known, 'login@code')
  await known.getByRole('button', { name: '복구 코드로 로그인' }).click()
  await known.getByLabel('복구 코드').waitFor()
  await shoot(known, 'login@recovery-code')
  await known.context().close()

  const required = await startApp()
  await required.auth.createAdmin(ACCOUNT)
  await required.auth.setSignInPolicy('password_and_second_factor')
  const page = await open(browser, required.app, options, undefined)
  await page.goto('/login')
  await signIn(page)
  await heading(page, '2단계 인증 등록')
  await shoot(page, 'login@enroll')
  const secret = page.waitForResponse('**/api/auth/totp/setup').then((res) => res.headers()['x-real-secret']!)
  await page.getByRole('button', { name: /인증 앱/ }).click()
  await heading(page, '인증 앱 등록')
  await shoot(page, 'login@totp')
  await page.getByLabel('1번째 자리').click()
  await page.keyboard.type(appCode(await secret))
  await page.getByRole('button', { name: '등록' }).click()
  await heading(page, '복구 코드')
  await shoot(page, 'login@recovery-codes')
  await page.context().close()

  const fresh = await startApp()
  const lines: string[] = []
  await fresh.auth.announceSetup((line) => lines.push(line))
  const first = await open(browser, fresh.app, options, undefined)
  await first.goto(`/setup#${lines.join('\n').match(/#(\S+)/)![1]}`)
  await first.getByLabel('조직 이름').fill(ACCOUNT.organizationName)
  await first.getByLabel('사용자 이름').fill(ACCOUNT.username)
  await first.locator('input[type="password"]').fill(ACCOUNT.password)
  await first.getByRole('button', { name: '설정 완료' }).click()
  await heading(first, '패스키 등록')
  await shoot(first, 'setup@passkey')
  await first.context().close()
}

/** 난수를 지어낸 값으로 바꾼다. 진짜 키는 머리말로 남겨 코드를 만드는 데 쓴다. */
function withExamples(body: Buffer, headers: Record<string, string>): Buffer {
  if (!headers['content-type']?.includes('json')) return body
  const json = JSON.parse(body.toString() || 'null') as { secret?: string; uri?: string; recoveryCodes?: string[] } | null
  if (json?.secret && json.uri) {
    headers['x-real-secret'] = json.secret
    json.uri = json.uri.replace(json.secret, EXAMPLE_SECRET)
    json.secret = EXAMPLE_SECRET
  } else if (json?.recoveryCodes) {
    json.recoveryCodes = EXAMPLE_CODES
  } else return body
  return Buffer.from(JSON.stringify(json))
}

/** 요청을 앱에 바로 넘기는 탭. 바깥으로 나가는 요청은 막는다. */
async function open(browser: Browser, app: App, options: BrowserContextOptions, session: string | undefined): Promise<Page> {
  const context = await browser.newContext({
    ...options,
    baseURL: ORIGIN,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    reducedMotion: 'reduce',
  })
  await context.route('**/*', async (route) => {
    const request = route.request()
    if (new URL(request.url()).origin !== ORIGIN) return route.abort()
    const res = await app.request(request.url(), {
      method: request.method(),
      headers: { ...(await request.allHeaders()), ...(session ? { cookie: session } : {}) },
      body: request.postDataBuffer() as BodyInit | null,
    })
    const sent = Object.fromEntries([...res.headers].filter(([name]) => name !== 'set-cookie'))
    // 쿠키가 여럿이면 줄을 나눠 적어야 브라우저가 하나씩 받는다.
    const cookies = res.headers.getSetCookie()
    if (cookies.length > 0) sent['set-cookie'] = cookies.join('\n')
    const body = withExamples(Buffer.from(await res.arrayBuffer()), sent)
    await route.fulfill({ status: res.status, headers: sent, body })
  })
  const page = await context.newPage()
  await page.addInitScript(fixDate, NOW)
  return page
}

/** 그림과 글꼴이 다 오고 움직임이 멎은 뒤에 찍고, 같은 화면을 HTML 한 장(웹 캡처)으로 옆에 둔다. */
async function snap(page: Page, path: string) {
  await page.waitForLoadState('networkidle')
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(Array.from(document.images, (image) => image.decode().catch(() => undefined)))
  })
  await mkdir(dirname(path), { recursive: true })
  await page.screenshot({ path, animations: 'disabled', fullPage: true })
  await saveWebCapture(page, path)
}

/** 쓰는 사람의 계정. 인증 앱, 쓰고 남은 복구 코드, 패스키 둘이 있고, 로그인한 지 한 시간이 지났다. */
async function protect({ app, pool }: Awaited<ReturnType<typeof startApp>>, cookie: string) {
  const post = async (path: string, body?: object) => {
    const res = await app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify(body ?? {}),
    })
    if (!res.ok) throw new Error(`준비하지 못했다: ${path} ${await res.text()}`)
    return (await res.json()) as { secret: string; state: string }
  }
  const { secret, state } = await post('/api/auth/totp/setup')
  await post('/api/auth/totp', { state, code: appCode(secret) })
  await pool.query(`UPDATE core.totp SET created_at = '2026-01-05T02:00:00Z'`)
  await pool.query('DELETE FROM core.recovery_code WHERE code_hash IN (SELECT code_hash FROM core.recovery_code LIMIT 2)')
  await pool.query(
    `INSERT INTO core.passkey (id, user_id, credential_id, public_key, counter, rp_id, name, created_at, last_used_at)
     SELECT gen_random_uuid(), u.id, v.name, '\\x00', 0, 'stamp.example.com', v.name, v.created::timestamptz, v.used::timestamptz
     FROM core."user" u, (VALUES ('Mac', '2026-01-05T02:01:00Z', '2026-01-06T00:12:00Z'), ('iPhone', '2026-01-05T02:02:00Z', '2026-01-05T09:40:00Z')) v (name, created, used)`,
  )
  await pool.query(`UPDATE core.session SET confirmed_at = '2026-01-06T02:00:00Z'`)
}

test('captures', async () => {
  await rm(OUT, { recursive: true, force: true })
  vi.useFakeTimers({ toFake: ['Date'], now: SEEDED })
  onTestFinished(() => void vi.useRealTimers())
  const used = await startApp({ admin: ADMIN })
  const { app } = used
  await seed(app, used.queue)
  vi.setSystemTime(NOW)
  const entered = await app.request('/api/auth/setup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ previousToken: ADMIN, ...ACCOUNT }),
  })
  if (!entered.ok) throw new Error(`로그인하지 못했다: ${await entered.text()}`)
  const session = entered.headers
    .getSetCookie()
    .map((line) => line.split(';')[0]!)
    .join('; ')
  await protect(used, session)
  const before = await gates(used)

  // 바뀐 자리만 다시 그리면 그림이 오는 순서에 따라 가장자리의 색이 1~2 달라진다.
  const browser = await chromium.launch({ args: ['--disable-partial-raster', '--num-raster-threads=1', '--disable-gpu'] })
  onTestFinished(() => browser.close())
  await Promise.all(
    Object.entries(PROFILES).map(async ([profile, options]) => {
      for (const [key, path, ready] of SHOTS) {
        const page = await open(browser, app, options, session)
        await page.goto(path)
        await ready(page)
        await snap(page, `${OUT}/${key}~${profile}.png`)
        await page.context().close()
      }
      for (const { key, app: target, path, ready } of before) {
        const page = await open(browser, target, options, undefined)
        await page.goto(path)
        await ready(page)
        await snap(page, `${OUT}/${key}~${profile}.png`)
        await page.context().close()
      }
      await walk(browser, app, options, (page, key) => snap(page, `${OUT}/${key}~${profile}.png`))
    }),
  )
})
