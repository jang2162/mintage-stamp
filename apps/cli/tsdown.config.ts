import { defineConfig } from 'tsdown'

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
})
