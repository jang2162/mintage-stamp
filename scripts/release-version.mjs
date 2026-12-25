/**
 * 릴리스 전 검사. `release.yml` 이 긴 검사보다 먼저 돌린다. 버전의 원천은 `apps/cli/package.json` 이다.
 *
 * 태그, 버전, `CHANGELOG.md` 의 첫 절이 같은가. 태그 커밋이 `main` 에 있는가. npm 에 이미 있는 버전이 아닌가.
 *
 * 환경 변수 `REHEARSAL=true` 는 태그가 없는 연습이다. 이미 공개한 버전이나 날짜 없는 CHANGELOG 를 알리기만 한다.
 * GitHub Actions 에서는 `version`, `published` 를 출력으로 내고, 그 버전의 CHANGELOG 절을 `release-notes.md` 로 쓴다.
 */
import { spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const REPO = resolve(import.meta.dirname, '..')
const run = (command, args) => spawnSync(command, args, { cwd: REPO, encoding: 'utf8' })

const isRehearsal = process.env.REHEARSAL === 'true'
const { name, version } = JSON.parse(readFileSync(resolve(REPO, 'apps/cli/package.json'), 'utf8'))
const problems = []
const notices = []

// prerelease 를 받지 않는다. 내려면 여기와 `release.yml` 의 게시 명령에 `--tag next` 를 함께 넣는다.
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
  problems.push(`apps/cli/package.json 의 버전 '${version}' 이 X.Y.Z 꼴이 아니다`)
}

if (!isRehearsal) {
  const tag = process.env.GITHUB_REF_NAME ?? ''
  if (tag !== `v${version}`) problems.push(`태그는 '${tag}' 인데 apps/cli/package.json 은 '${version}' 이다`)
  // 리뷰를 거치지 않은 브랜치의 커밋에 태그만 달아 공개하지 못하게 한다.
  const ancestor = run('git', ['merge-base', '--is-ancestor', 'HEAD', 'origin/main'])
  if (ancestor.status === 1) problems.push('태그를 단 커밋이 main 에 없다')
  else if (ancestor.status !== 0) problems.push(`main 과 견주지 못했다: ${ancestor.stderr.trim()}`)
}

const [, first = ''] = readFileSync(resolve(REPO, 'CHANGELOG.md'), 'utf8').split(/^## /m)
const heading = first.split('\n', 1)[0].trim()
if (heading.split(' ')[0] !== version) {
  problems.push(`CHANGELOG.md 의 첫 절이 '${heading}' 이다. '## ${version} - <날짜>' 여야 한다`)
} else if (!/^\S+ - \d{4}-\d{2}-\d{2}$/.test(heading)) {
  const message = `CHANGELOG.md 의 '## ${heading}' 에 공개 날짜가 없다`
  if (isRehearsal) notices.push(message)
  else problems.push(message)
}

// 「없음」은 E404 뿐이다. 네트워크 오류를 없음으로 읽으면 안 된다.
const found = run('npm', ['view', `${name}@${version}`, 'version'])
const isPublished = found.status === 0 && found.stdout.trim() !== ''
if (isPublished && isRehearsal) notices.push(`${name}@${version} 은 이미 공개돼 있다`)
else if (isPublished) problems.push(`${name}@${version} 은 npm 에 이미 있다`)
else if (found.status !== 0 && !found.stderr.includes('E404')) {
  problems.push(`npm 에 이미 있는지 묻지 못했다: ${found.stderr.trim()}`)
}

for (const notice of notices) console.log(`::notice::${notice}`)
if (problems.length > 0) {
  console.error(['배포를 멈춘다.', ...problems.map((problem) => `- ${problem}`)].join('\n'))
  process.exit(1)
}

const summary = isRehearsal
  ? `${name}@${version} 배포 연습. npm 에 아무것도 올리지 않는다.`
  : `${name}@${version} 배포. 검사를 통과하면 npm 에 바로 공개한다.`
console.log(summary)
if (process.env.GITHUB_ACTIONS === 'true') {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)
  appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\npublished=${isPublished}\n`)
  writeFileSync(resolve(REPO, 'release-notes.md'), `${first.slice(first.indexOf('\n')).trim()}\n`)
}
