import { writeFileSync } from 'node:fs'
import { renderConfigDocs, renderEnvExample } from '@sillplate/config'
import { schema } from './config.ts'

/** 설정 스키마에서 만드는 파일. 손으로 고치지 않고 `pnpm gen:config` 로 다시 만든다. */
export function configFiles(): { path: URL; text: string }[] {
  return [
    { path: new URL('../.env.example', import.meta.url), text: renderEnvExample(schema) },
    {
      path: new URL('../../../docs/guides/configuration.md', import.meta.url),
      text: renderConfigDocs(schema, '서버가 읽는 환경 변수'),
    },
  ]
}

if (import.meta.main) for (const { path, text } of configFiles()) writeFileSync(path, text)
