// fontkit 3 은 타입을 싣지 않는다. 코어가 쓰는 부분만 선언한다.
declare module 'fontkit' {
  export interface Font {
    familyName: string
    italicAngle: number
    'OS/2'?: { usWeightClass: number; fsSelection: { italic: boolean; oblique: boolean } }
    hasGlyphForCodePoint(codePoint: number): boolean
  }
  export function create(buffer: Uint8Array, postscriptName?: string): Font
}
