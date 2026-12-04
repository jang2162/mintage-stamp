import type { FontInfo } from '@mintage/core/light'

import { apiUrl } from '../api.ts'

// 해시가 같으면 같은 파일이라 한 번만 등록한다. 실패하면 지워서 다음에 다시 받는다.
const loading = new Map<string, Promise<void>>()

/**
 * 서버 렌더러와 같은 글꼴 파일을 브라우저에 등록한다(FontFace). 이름·굵기·기울임은 서버 목록 그대로라
 * 캔버스의 font-family 가 렌더러와 같은 면을 고른다. 받지 못한 글꼴은 조용히 넘긴다 — 캔버스는 근사이고
 * 서버 미리보기가 정답이다. 해시가 없는 글꼴은 받을 주소가 없어 건너뛴다.
 */
export async function ensureFonts(families: FontInfo[]): Promise<void> {
  const jobs: Promise<void>[] = []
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
        () => undefined,
        () => {
          document.fonts.delete(face)
          loading.delete(hash)
        },
      )
      loading.set(hash, job)
    }
    jobs.push(job)
  }
  await Promise.all(jobs)
}
