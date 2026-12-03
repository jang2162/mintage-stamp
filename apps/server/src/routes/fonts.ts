import { parseFontFile } from '@mintage/core'
import type { FontInfo } from '@mintage/core'
import { Hono } from 'hono'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import * as fontsRepo from '../repo/fonts.ts'
import { bundledFonts } from '../reconcile.ts'
import { bodyBytes, reconcileEveryProject, uploadLimit, writeDeps } from './common.ts'

/** 글꼴 패밀리 이름. 템플릿이 이 이름으로 가리키므로 공백을 허용한다. */
const FONT_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,127}$/

export function fontRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  // 번들 글꼴 다음 올린 글꼴.
  app.get('/api/v1/fonts', requireScope('read', 'global-read'), async (c) => {
    const info = (f: { name: string; weight: number; style: string; hash: string }, builtin: boolean): FontInfo => ({
      name: f.name,
      weight: f.weight,
      style: f.style,
      hash: f.hash,
      builtin,
    })
    const uploaded = fontsRepo.list(c.get('deps').db)
    return c.json([...(await bundledFonts()).map((f) => info(f, true)), ...uploaded.map((f) => info(f, false))])
  })

  // weight·style 을 생략하면 폰트 파일(OS/2)의 값을 쓴다.
  app.put('/api/v1/fonts/:name', requireScope('admin', 'global-write'), uploadLimit, async (c) => {
    const name = c.req.param('name')
    if (!FONT_NAME.test(name)) return apiError(c, 400, 'invalid_request', `글꼴 이름이 올바르지 않다: ${name}`)
    const rawWeight = c.req.query('weight')
    if (rawWeight !== undefined && !/^[1-9]00$/.test(rawWeight)) {
      return apiError(c, 400, 'invalid_request', `weight 는 100–900 의 100 단위여야 한다: ${rawWeight}`)
    }
    const rawStyle = c.req.query('style')
    if (rawStyle !== undefined && rawStyle !== 'normal' && rawStyle !== 'italic') {
      return apiError(c, 400, 'invalid_request', `style 은 normal 또는 italic 이어야 한다: ${rawStyle}`)
    }

    const bytes = await bodyBytes(c)
    let face
    try {
      face = parseFontFile(name, bytes)
    } catch (e) {
      // woff2 와 읽지 못하는 파일 모두 형식 문제로 돌려준다.
      return apiError(c, 415, 'unsupported_media', `ttf·otf·woff 만 받는다: ${e instanceof Error ? e.message : String(e)}`)
    }
    const { db, blobs } = writeDeps(c)
    const font = {
      name,
      weight: rawWeight !== undefined ? Number(rawWeight) : face.weight,
      style: rawStyle ?? face.style,
      hash: blobs.put(bytes),
    }
    fontsRepo.put(db, font)
    // 폰트 해시는 모든 프로젝트의 지문에 든다. 프로젝트별로 격리해 재조정한다.
    const results = await reconcileEveryProject(c)
    return c.json({
      ...font,
      projects: results.map((r) => ('error' in r ? { project: r.project, ok: false } : { project: r.project, ok: true, ...r.result })),
    })
  })
  return app
}
