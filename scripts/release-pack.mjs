/**
 * 공개할 묶음을 `temp/release/` 에 만들고, 그 파일을 열어 보고 빈 폴더에 설치해 실행한다.
 *
 * CI 와 손으로 하는 공개가 이것을 함께 쓴다. 올리는 것은 여기서 나온 `.tgz` 그대로다. `npm publish <폴더>` 는 쓰지 않는다.
 * `npm` 은 매니페스트의 `workspace:*` 를 바꾸지 않은 채 올린다.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'

const REPO = resolve(import.meta.dirname, '..')
const CLI = join(REPO, 'apps/cli')
const OUT = join(REPO, 'temp/release')
const FILES = ['LICENSE', 'README.md', 'dist/THIRD-PARTY-LICENSES.txt', 'dist/mintage.mjs', 'package.json']

const source = JSON.parse(readFileSync(join(CLI, 'package.json'), 'utf8'))
const problems = []
const expect = (ok, problem) => {
  if (!ok) problems.push(problem)
}

rmSync(OUT, { recursive: true, force: true })
execFileSync('pnpm', ['pack', '--pack-destination', OUT], { cwd: CLI, stdio: ['ignore', 'ignore', 'inherit'] })
const tarball = join(OUT, `${source.name}-${source.version}.tgz`)
if (!existsSync(tarball)) throw new Error(`${relative(REPO, tarball)} 이 없다. 만들어진 것: ${readdirSync(OUT).join(', ')}`)

const work = mkdtempSync(join(tmpdir(), 'mintage-release-'))
try {
  execFileSync('tar', ['-xzf', tarball, '-C', work])
  const root = join(work, 'package')
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .sort()
  expect(files.join() === FILES.join(), `든 파일이 다르다: ${files.join(', ')}`)

  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  expect(manifest.name === 'mintage-stamp', `이름이 '${manifest.name}' 이다`)
  expect(manifest.version === source.version, `버전이 '${manifest.version}' 이다`)
  expect(!manifest.private, 'private 패키지다')
  expect(manifest.license === 'MIT', `라이선스가 '${manifest.license}' 이다`)
  // Trusted Publishing 과 출처 증명이 이 주소를 빌드한 저장소와 견준다.
  expect(manifest.repository?.url === 'git+https://github.com/jang2162/mintage-stamp.git', 'repository.url 이 다르다')
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    expect(!manifest[field], `런타임 의존성(${field})이 있다`)
  }
  expect(!JSON.stringify(manifest).includes('workspace:'), '매니페스트에 workspace: 가 남았다')

  const bundle = join(root, 'dist/mintage.mjs')
  expect(readFileSync(bundle, 'utf8').startsWith('#!/usr/bin/env node\n'), '실행 파일에 shebang 이 없다')
  expect((statSync(bundle).mode & 0o111) === 0o111, '실행 권한이 없다')
  expect(readFileSync(join(root, 'LICENSE'), 'utf8') === readFileSync(join(REPO, 'LICENSE'), 'utf8'), 'LICENSE 가 루트와 다르다')
  for (const file of files) {
    const text = readFileSync(join(root, file), 'utf8')
    // 서버 코드(렌더러, HTTP 서버, DB), 빌드한 기기의 경로, 토큰과 키.
    const leak =
      /\b(?:sharp|satori|resvg|fontkit)\b|node:(?:sqlite|http)\b|\/(?:Users|home)\/|\b(?:npm_|gh[pousr]_)\w{30,}|-----BEGIN /.exec(text)
    expect(!leak, `${file} 에 들어가면 안 되는 것이 있다: ${leak?.[0].slice(0, 12)}`)
  }

  const app = mkdtempSync(join(work, 'app-'))
  writeFileSync(join(app, 'package.json'), '{"private":true}\n')
  // pnpm 이 넘긴 npm_config_* 를 npm 이 읽지 않게 한다.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toLowerCase().startsWith('npm_config_')))
  const inApp = (command, args) => execFileSync(command, args, { cwd: app, env, encoding: 'utf8' })
  inApp('npm', ['install', '--no-audit', '--no-fund', tarball])
  const bin = join(app, 'node_modules/.bin/mintage')
  const version = inApp(bin, ['--version']).trim()
  expect(version === source.version, `설치한 mintage --version 이 '${version}' 이다`)
  expect(inApp(bin, ['--help']).startsWith('Usage: mintage'), '설치한 mintage --help 가 사용법을 내지 않는다')
} finally {
  rmSync(work, { recursive: true, force: true })
}

if (problems.length > 0) {
  console.error(['묶음이 잘못됐다.', ...problems.map((problem) => `- ${problem}`)].join('\n'))
  process.exit(1)
}
console.log(`${relative(REPO, tarball)}\nsha512-${createHash('sha512').update(readFileSync(tarball)).digest('base64')}`)
