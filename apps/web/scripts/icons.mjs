// public/ 의 favicon.ico 와 apple-touch-icon.png 를 SVG 원본에서 만든다. 원본을 바꾸면 `pnpm --filter @mintage/web icons` 로 다시 만든다.
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

// sharp 는 core 의 의존성이다. 아이콘을 다시 만들 때만 쓰므로 웹 이미지 빌드가 설치하는 의존성에 더하지 않는다.
const sharp = createRequire(new URL('../../../packages/core/package.json', import.meta.url))('sharp')

const path = (rel) => fileURLToPath(new URL(`../${rel}`, import.meta.url))

// 원본의 viewBox 는 96 이다. 목표 크기의 밀도로 그려야 확대·축소로 흐려지지 않는다.
const png = (svg, size) =>
  sharp(path(svg), { density: (72 * size) / 96 })
    .resize(size, size)
    .png()
    .toBuffer()

/** PNG 를 그대로 담는 ICO: 헤더 6바이트, 칸마다 16바이트 항목, 그 뒤에 PNG 들. */
function ico(entries) {
  const header = Buffer.alloc(6 + 16 * entries.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)
  let offset = header.length
  entries.forEach(({ size, bytes }, i) => {
    const at = 6 + 16 * i
    header.writeUInt8(size, at)
    header.writeUInt8(size, at + 1)
    header.writeUInt16LE(1, at + 4)
    header.writeUInt16LE(32, at + 6)
    header.writeUInt32LE(bytes.length, at + 8)
    header.writeUInt32LE(offset, at + 12)
    offset += bytes.length
  })
  return Buffer.concat([header, ...entries.map((e) => e.bytes)])
}

// favicon.svg 는 32px 이하 전용 마크라 ICO 에는 16·32 만 담는다.
const small = await Promise.all([16, 32].map(async (size) => ({ size, bytes: await png('public/favicon.svg', size) })))
writeFileSync(path('public/favicon.ico'), ico(small))
// 모서리는 iOS 가 깎으므로 꽉 찬 사각형 원본을 쓴다.
writeFileSync(path('public/apple-touch-icon.png'), await png('brand/app-icon-square.svg', 180))
