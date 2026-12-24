// jsdom 에는 matchMedia 가 없다. 시험은 넓은 화면으로 본다.
window.matchMedia = (media) =>
  ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList
