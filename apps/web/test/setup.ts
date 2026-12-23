// jsdom 에는 matchMedia 가 없다. 시험은 넓은 화면으로 보고, 좁은 화면은 시험이 직접 바꿔 끼운다.
export const matchMediaStub = (matches: boolean) => (media: string) =>
  ({ matches, media, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList

window.matchMedia = matchMediaStub(false)
