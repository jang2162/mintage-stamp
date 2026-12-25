import { accessSync, constants, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ConfigError } from './config.ts'

/**
 * 데이터 폴더를 만들고 쓸 수 있는지 본다. DB 를 건드리기 전에 부른다.
 *
 * 바인드 마운트한 호스트 폴더의 소유자가 컨테이너 사용자와 다르면, 여기서 멈추지 않고는 첫 업로드에서야 드러난다.
 */
export function prepareDataDir(dataDir: string): void {
  // 폴더는 되는데 그 안의 것만 다른 소유자일 수 있다(root 로 푼 백업 등).
  const inner = join(dataDir, 'orgs')
  let target = dataDir
  try {
    mkdirSync(dataDir, { recursive: true })
    accessSync(dataDir, constants.W_OK | constants.X_OK)
    if (existsSync(inner)) accessSync((target = inner), constants.W_OK | constants.X_OK)
  } catch {
    const uid = process.getuid?.() ?? '?'
    const message = `${target}에 쓸 수 없습니다. 프로세스(uid ${uid})에 쓰기 권한을 주세요.`
    const fix = `컨테이너라면 이 폴더에 연결한 호스트 폴더에서 sudo chown -R ${uid} <폴더>를 실행하고 다시 시작하세요.`
    throw new ConfigError([{ key: 'MINTAGE_DATA_DIR', message: `${message} ${fix}` }])
  }
}
