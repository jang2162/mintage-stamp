export type ImageType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG = [0xff, 0xd8, 0xff]

const startsWith = (b: Uint8Array, sig: number[], at = 0): boolean => sig.every((v, i) => b[at + i] === v)
const ascii = (s: string): number[] => [...s].map((ch) => ch.charCodeAt(0))

/** SVG 를 찾을 때 보는 앞부분 크기. XML 선언과 주석이 길어도 이 안에 <svg 가 있어야 한다. */
const SVG_HEAD = 4096

/**
 * 바이트만 보고 이미지 형식을 정한다. 요청의 Content-Type 은 믿지 않는다.
 * SVG 는 BOM·공백·XML 선언·주석을 건너뛴 뒤 처음 나오는 것이 <svg 일 때만 인정한다(DOCTYPE 은 받지 않는다).
 */
export function sniffImage(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, PNG)) return 'image/png'
  if (startsWith(bytes, JPEG)) return 'image/jpeg'
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp'

  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, SVG_HEAD))
  let rest = head.replace(/^﻿/, '')
  for (;;) {
    rest = rest.trimStart()
    if (rest.startsWith('<?xml')) {
      const end = rest.indexOf('?>')
      if (end < 0) return null
      rest = rest.slice(end + 2)
    } else if (rest.startsWith('<!--')) {
      const end = rest.indexOf('-->')
      if (end < 0) return null
      rest = rest.slice(end + 3)
    } else break
  }
  return /^<svg[\s>/]/.test(rest) ? 'image/svg+xml' : null
}
