/**
 * 떠 있는 서버에서 핵심 기능을 한 바퀴 돈다. 옛 주소(`/api/v1/…`)만 쓰므로 0.1.0 과 그 뒤의 서버에서 똑같이 돌아야 한다.
 *
 *   MINTAGE_TOKEN=… node scripts/core-loop.mjs <서버 주소> [mintage 실행 파일]
 *
 * 토큰은 모든 프로젝트를 다루는 `admin` 범위여야 한다. 토큰을 발급하고 폐기하는 단계가 있으면 이전 관리자 토큰이어야 한다.
 * 둘째 인자를 주면 그 CLI 로도 연결, 올리기, 받기, 설정, 프리셋, 템플릿을 돌린다. 이름이 겹치지 않는 프로젝트를 만들고 끝나면 지운다.
 * 자료가 바뀌므로 운영 서버에 돌리지 않는다.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const [server, cli] = process.argv.slice(2)
const admin = process.env.MINTAGE_TOKEN
if (!server || !admin) throw new Error('사용법: MINTAGE_TOKEN=… node scripts/core-loop.mjs <서버 주소> [mintage 실행 파일]')

const LOGO = resolve(import.meta.dirname, '../packages/core/test/fixtures/images/logo.svg')
const id = `loop-${randomBytes(4).toString('hex')}`
let steps = 0
const ok = (what) => console.log(`ok ${++steps} ${what}`)

async function call(method, path, { body, token = admin, headers = {}, status = 200 } = {}) {
  const res = await fetch(`${server}/api/v1${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined || body instanceof Uint8Array ? body : JSON.stringify(body),
  })
  const bytes = Buffer.from(await res.arrayBuffer())
  assert.equal(res.status, status, `${method} ${path}: ${bytes.toString().slice(0, 300)}`)
  const json = res.headers.get('content-type')?.includes('json') ? JSON.parse(bytes.toString()) : null
  return { json, bytes, headers: res.headers }
}
const settle = async (project, token) => {
  for (let i = 0; i < 5; i++) {
    const { json } = await call('GET', `/projects/${project}/jobs?wait=60`, { token })
    if (json.done) return json
  }
  throw new Error('생성이 끝나지 않는다')
}
const config = (size) => ({
  locales: ['en'],
  defaultLocale: 'en',
  profiles: { mark: { preset: 'custom', size, template: 'builtin/og-basic', vars: { title: 'Loop' } } },
})

const work = mkdtempSync(join(tmpdir(), 'mintage-loop-'))
const made = []
try {
  const { json: health } = await call('GET', '/health', { token: null })
  assert.equal(health.api, 1)
  ok(`서버 ${health.version}`)

  await call('PUT', `/projects/${id}`)
  made.push(id)
  const { token } = (await call('POST', '/tokens', { body: { name: id, scope: 'push', project: id }, status: 201 })).json
  await call('GET', '/projects', { token, status: 403 })
  await call('GET', `/projects/${id}`, { token: 'ms_wrong', status: 401 })
  ok('프로젝트와 토큰')

  await call('PUT', `/projects/${id}/sources/logo`, { body: readFileSync(LOGO), token, status: 201 })
  await call('PUT', `/projects/${id}/sources/logo`, { body: readFileSync(LOGO), token, status: 200 })
  await call('PUT', `/projects/${id}/config`, { body: config([64, 32]), token, headers: { 'If-Match': '"v1"' } })
  const stale = await call('PUT', `/projects/${id}/config`, { body: config([1, 1]), token, headers: { 'If-Match': '"v1"' }, status: 412 })
  assert.equal(stale.json.version, 2)
  assert.deepEqual(await settle(id, token), { pending: 0, failed: [], done: true })
  const [out] = (await call('GET', `/projects/${id}/outputs`, { token })).json
  const file = await call('GET', `/projects/${id}/blobs/${out.files[0].hash}`, { token })
  assert.equal(createHash('sha256').update(file.bytes).digest('hex'), out.files[0].hash)
  ok('올리기, 설정, 생성, 받기')

  if (cli) {
    const repo = join(work, 'repo')
    const run = async (...args) => {
      const env = { PATH: process.env.PATH, HOME: work, XDG_CONFIG_HOME: join(work, 'config'), MINTAGE_TOKEN: admin }
      const { stdout } = await promisify(execFile)(cli, args, { cwd: repo, env })
      return stdout
    }
    await promisify(execFile)('git', ['init', '-q', repo])
    copyFileSync(LOGO, join(repo, 'logo.svg'))
    const project = `${id}-cli`
    made.push(project)
    await run('init', '--server', server, '--project', project)
    const manifest = JSON.parse(readFileSync(join(repo, 'mintage.json'), 'utf8'))
    writeFileSync(
      join(repo, 'mintage.json'),
      JSON.stringify({ ...manifest, sources: { logo: 'logo.svg' }, outputs: { mark: 'out/{name}.png' } }),
    )
    await run('config', 'get', '--out', 'config.json')
    const saved = JSON.parse(readFileSync(join(repo, 'config.json'), 'utf8'))
    writeFileSync(join(repo, 'config.json'), JSON.stringify({ ...saved, config: config([40, 20]) }))
    await run('config', 'set', 'config.json')
    const synced = JSON.parse(await run('sync', '--json'))
    assert.equal(synced.pull.downloaded.length, 1)
    ok('CLI: init, config, sync')

    writeFileSync(
      join(repo, 'preset.json'),
      JSON.stringify({
        preset: { title: 'Loop', localized: false, outputs: [{ name: 'a', width: 8, height: 8, format: 'png', alpha: false }] },
      }),
    )
    await run('preset', 'put', id, 'preset.json')
    assert.match(await run('presets'), new RegExp(`custom/${id}`))
    await run('preset', 'get', `custom/${id}`)
    await run('preset', 'rm', id)
    writeFileSync(join(repo, 'template.json'), JSON.stringify({ layers: [{ type: 'rect', fill: '#ffffff' }] }))
    await run('template', 'put', 'plain', 'template.json')
    await run('pull')
    await run('status')
    ok('CLI: preset, template, pull, status')
  }
} finally {
  for (const p of made) await call('DELETE', `/projects/${p}`, { body: { confirm: p }, status: 204 }).catch((e) => console.error(String(e)))
  rmSync(work, { recursive: true, force: true })
}
console.log(`${steps}단계 통과`)
