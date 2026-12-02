import appstoreFrame from './builtin/appstore-frame.json' with { type: 'json' }
import bannerBasic from './builtin/banner-basic.json' with { type: 'json' }
import ogBasic from './builtin/og-basic.json' with { type: 'json' }
import { parseTemplate } from './schema.ts'
import type { TemplateDoc } from './schema.ts'

export const builtinTemplates: Record<string, TemplateDoc> = {
  'builtin/banner-basic': parseTemplate(bannerBasic),
  'builtin/og-basic': parseTemplate(ogBasic),
  'builtin/appstore-frame': parseTemplate(appstoreFrame),
}
