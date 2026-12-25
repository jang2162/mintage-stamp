import { loadBundledFonts, parseFontFile } from '@mintage/core'
import type { FontInfo } from '@mintage/core'
import { Hono } from 'hono'
import { requireScope, type AppEnv } from '../auth.ts'
import { apiError, listJson } from '../http/shape.ts'
import { bundledFonts, reconcileOrg } from '../reconcile.ts'
import * as fontsRepo from '../repo/fonts.ts'
import { lockOrg } from '../repo/locks.ts'
import { bodyBytes, uploadLimit } from './common.ts'
import { log } from '../log.ts'

/** 글꼴 패밀리 이름. 템플릿이 이 이름으로 가리키므로 공백을 허용한다. */
const FONT_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,127}$/

const SHA256 = /^[0-9a-f]{64}$/

let bundledData: Promise<Map<string, Uint8Array>> | undefined

/** 번들 글꼴의 해시 → 바이트. 처음 부를 때 한 번 읽어 둔다. 실패한 적재는 남기지 않는다. */
function bundledFontData(): Promise<Map<string, Uint8Array>> {
  if (!bundledData) {
    const p = loadBundledFonts().then((faces) => new Map(faces.map((f) => [f.hash, f.data])))
    p.catch(() => {
      if (bundledData === p) bundledData = undefined
    })
    bundledData = p
  }
  return bundledData
}

/** 글꼴 파일의 앞 네 바이트(sfnt 버전·WOFF 서명)로 정한 content-type. */
function fontContentType(b: Uint8Array): string {
  const tag = String.fromCharCode(...b.subarray(0, 4))
  if (tag === 'wOFF') return 'font/woff'
  if (tag === 'wOF2') return 'font/woff2'
  if (tag === 'OTTO') return 'font/otf'
  if (tag === 'ttcf') return 'font/collection'
  if (tag === 'true' || (b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0)) return 'font/ttf'
  return 'application/octet-stream'
}

export function fontRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  // 번들 글꼴 다음 올린 글꼴.
  app.get('/', requireScope('read', 'global-read'), async (c) => {
    const info = (f: { name: string; weight: number; style: string; hash: string }, builtin: boolean): FontInfo => ({
      name: f.name,
      weight: f.weight,
      style: f.style,
      hash: f.hash,
      builtin,
    })
    const uploaded = await c.get('org').run(fontsRepo.list)
    return listJson(c, [...(await bundledFonts()).map((f) => info(f, true)), ...uploaded.map((f) => info(f, false))])
  })

  // 편집기가 화면에서 같은 글꼴로 그리려고 받는다. 해시 주소라 바뀌지 않는다. 인증이 필요한 응답이라 공용 캐시에는 남기지 않는다(private).
  app.get('/:hash/file', requireScope('read', 'global-read'), async (c) => {
    const hash = c.req.param('hash')
    if (!SHA256.test(hash)) return apiError(c, 400, 'invalid_request', `글꼴 해시가 올바르지 않습니다: ${hash}`)
    let bytes = (await bundledFontData()).get(hash)
    if (!bytes) {
      const { run, blobs } = c.get('org')
      if ((await run(fontsRepo.list)).some((f) => f.hash === hash) && blobs.has(hash)) bytes = blobs.get(hash)
    }
    if (!bytes) return apiError(c, 404, 'not_found', `글꼴 파일이 없습니다: ${hash}`)
    return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
      'content-type': fontContentType(bytes),
      'cache-control': 'private, max-age=31536000, immutable',
      etag: `"${hash}"`,
    })
  })

  // weight·style 을 생략하면 폰트 파일(OS/2)의 값을 쓴다.
  app.put('/:name', requireScope('admin', 'global-write'), uploadLimit, async (c) => {
    const name = c.req.param('name')
    if (!FONT_NAME.test(name)) return apiError(c, 400, 'invalid_request', `글꼴 이름이 올바르지 않습니다: ${name}`)
    const rawWeight = c.req.query('weight')
    if (rawWeight !== undefined && !/^[1-9]00$/.test(rawWeight)) {
      return apiError(c, 400, 'invalid_request', `weight는 100–900 사이의 100 단위여야 합니다: ${rawWeight}`)
    }
    const rawStyle = c.req.query('style')
    if (rawStyle !== undefined && rawStyle !== 'normal' && rawStyle !== 'italic') {
      return apiError(c, 400, 'invalid_request', `style은 normal이나 italic이어야 합니다: ${rawStyle}`)
    }

    const bytes = await bodyBytes(c)
    let face
    try {
      face = parseFontFile(name, bytes)
    } catch (e) {
      // woff2 와 읽지 못하는 파일 모두 형식 문제로 돌려준다.
      return apiError(
        c,
        415,
        'unsupported_media',
        `ttf, otf, woff 파일만 업로드할 수 있습니다: ${e instanceof Error ? e.message : String(e)}`,
      )
    }
    const org = c.get('org')
    const font = {
      name,
      weight: rawWeight !== undefined ? Number(rawWeight) : face.weight,
      style: rawStyle ?? face.style,
      hash: org.blobs.put(bytes),
    }
    await org.run(async (t) => {
      await lockOrg(t, 'exclusive')
      await fontsRepo.put(t, font)
    })
    // 폰트 해시는 조직의 모든 프로젝트의 지문에 든다. 프로젝트별로 격리해 재조정한다.
    const results = await reconcileOrg(org, org.blobs)
    for (const r of results) if ('error' in r) log.error(`[reconcile] ${r.project}: 산출물을 다시 맞추지 못했습니다`, r.error)
    c.get('deps').queue.kick()
    return c.json({
      ...font,
      projects: results.map((r) => ('error' in r ? { project: r.project, ok: false } : { project: r.project, ok: true, ...r.result })),
    })
  })
  return app
}
