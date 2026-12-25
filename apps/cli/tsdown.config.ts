import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig } from 'tsdown'

/** 번들에 코드가 들어간 외부 패키지의 라이선스 전문을 모은다. MIT 는 사본에 저작권 표시를 함께 실으라고 한다. */
const thirdPartyLicenses = {
  name: 'third-party-licenses',
  generateBundle(this: { emitFile(file: { type: 'asset'; fileName: string; source: string }): void }, _: unknown, bundle: object) {
    const dirs = new Set<string>()
    for (const chunk of Object.values(bundle) as { modules?: object }[]) {
      for (const id of Object.keys(chunk.modules ?? {})) {
        const dir = /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/.exec(id)?.[0]
        if (dir) dirs.add(dir)
      }
    }
    const notices = [...dirs].map((dir) => {
      const { name, version, license } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, string>
      const file = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f))
      if (!file) throw new Error(`${name} 에 라이선스 파일이 없다`)
      return `${name}@${version} (${license})\n\n${readFileSync(join(dir, file), 'utf8').trim()}\n`
    })
    const source = `mintage.mjs includes code from these packages.\n\n${notices.sort().join(`\n${'-'.repeat(72)}\n\n`)}`
    this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-LICENSES.txt', source })
  },
}

// npm 패키지는 런타임 의존성이 없다: @mintage/core/light·commander·zod 를 모두 한 파일에 넣고 node 내장만 밖에 둔다.
export default defineConfig({
  entry: { mintage: 'src/main.ts' },
  format: 'esm',
  platform: 'node',
  target: 'node24',
  outDir: 'dist',
  fixedExtension: true,
  dts: false,
  clean: true,
  // 묶어도 되는 외부 패키지를 못박는다. 렌더러(sharp 등)가 딸려 들어오면 빌드가 실패한다.
  deps: { onlyBundle: ['commander', 'zod'] },
  plugins: [thirdPartyLicenses],
})
