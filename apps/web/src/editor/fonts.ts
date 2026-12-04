import type { FontInfo } from '@mintage/core/light'

import { apiUrl } from '../api.ts'

// 해시가 같으면 같은 파일이라 한 번만 등록한다. 실패하면 지워서 다음에 다시 받는다.
const loading = new Map<string, Promise<boolean>>()

/**
 * 서버 렌더러와 같은 글꼴 파일을 브라우저에 등록한다(FontFace). 이름·굵기·기울임은 서버 목록 그대로라
 * 캔버스의 font-family 가 렌더러와 같은 면을 고른다. 받지 못한 글꼴은 던지지 않고 그 이름을 돌려준다 — 캔버스는
 * 대체 글꼴로 그리며 경고만 띄우고, 서버 미리보기가 정답이다. 해시가 없는 글꼴은 받을 주소가 없어 건너뛴다.
 */
export async function ensureFonts(families: FontInfo[]): Promise<string[]> {
  const jobs: { name: string; job: Promise<boolean> }[] = []
  for (const font of families) {
    const hash = font.hash
    if (hash === null) continue
    let job = loading.get(hash)
    if (!job) {
      const face = new FontFace(font.name, `url("${apiUrl(`/fonts/${hash}/file`)}")`, {
        weight: String(font.weight),
        style: font.style,
      })
      document.fonts.add(face)
      job = face.load().then(
        () => true,
        () => {
          document.fonts.delete(face)
          loading.delete(hash)
          return false
        },
      )
      loading.set(hash, job)
    }
    jobs.push({ name: font.name, job })
  }
  const loaded = await Promise.all(jobs.map((j) => j.job))
  return [...new Set(jobs.filter((_, i) => !loaded[i]).map((j) => j.name))]
}
