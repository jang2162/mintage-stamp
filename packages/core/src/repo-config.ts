import { z } from 'zod'
import type { Localized } from './locale.ts'
import { ConfigError, localizedString, PROJECT_PATTERN, SLOT_PATTERN, SLOT_RULE, zodIssues } from './project-config.ts'
import type { ConfigIssue } from './project-config.ts'

/**
 * 레포의 mintage.json. 그 레포에만 해당하는 것만 둔다 — 프로필 정의는 서버의 프로젝트 설정이 갖는다.
 * 토큰 자리는 일부러 없다(레포에 커밋되면 안 된다). 모르는 키는 거부하므로 token 을 적으면 실패한다.
 */
export type RepoConfig = {
  server: string
  project: string
  capture?: string
  /** 원본 자리 이름 → 레포 기준 파일 경로(언어별이면 언어 → 경로) */
  sources: Record<string, Localized<string>>
  /** 프로필 이름 → 받을 경로. `/` 로 끝나면 디렉터리, 아니면 자리표시자 틀(resolveOutputPath). 적지 않은 프로필은 받지 않는다. */
  outputs: Record<string, string>
}

const repoConfigSchema = z.strictObject({
  $schema: z.string().optional(),
  server: z.string(),
  project: z.string().regex(PROJECT_PATTERN, '영문 소문자, 숫자, 하이픈(-)만 63자까지 쓸 수 있습니다'),
  capture: z.string().optional(),
  sources: z.record(z.string(), localizedString).default({}),
  outputs: z.record(z.string(), z.string()).default({}),
})

/**
 * CLI 가 그 경로의 파일을 읽고 쓰고 지우는 레포 기준 경로다. 레포 밖을 가리킬 수 있는 꼴이면 이유를, 아니면 undefined.
 * 운영체제마다 달리 읽히는 꼴(\ 구분자, 드라이브 문자)도 막는다.
 */
export function repoPathProblem(path: string): string | undefined {
  if (path.startsWith('/')) return '절대 경로'
  if (/^[A-Za-z]:/.test(path)) return '드라이브 문자'
  if (path.includes('\\')) return '\\ 구분자'
  if (path.split('/').includes('..')) return '.. 세그먼트'
  return undefined
}

function crossCheck(c: RepoConfig): ConfigIssue[] {
  const issues: ConfigIssue[] = []
  const add = (path: string, message: string) => issues.push({ path, message })
  const checkPath = (path: string, value: string) => {
    const problem = repoPathProblem(value)
    if (problem) add(path, `저장소 안의 상대 경로여야 합니다(${problem}): ${value}`)
  }

  for (const [slot, value] of Object.entries(c.sources)) {
    if (!SLOT_PATTERN.test(slot)) {
      add(`sources.${slot}`, `원본 이름이 올바르지 않습니다(${SLOT_RULE}): ${slot}`)
      continue
    }
    if (typeof value === 'string') checkPath(`sources.${slot}`, value)
    else for (const [l, path] of Object.entries(value)) checkPath(`sources.${slot}.${l}`, path)
  }

  for (const [profile, value] of Object.entries(c.outputs)) {
    if (!SLOT_PATTERN.test(profile)) add(`outputs.${profile}`, `프로필 이름이 올바르지 않습니다(${SLOT_RULE}): ${profile}`)
    else checkPath(`outputs.${profile}`, value)
  }
  return issues
}

export function parseRepoConfig(json: unknown): RepoConfig {
  const parsed = repoConfigSchema.safeParse(json)
  if (!parsed.success) throw new ConfigError(zodIssues(parsed.error), 'mintage.json ')
  const { $schema: _schema, ...c } = parsed.data
  const issues = crossCheck(c)
  if (issues.length > 0) throw new ConfigError(issues, 'mintage.json ')
  return c
}
