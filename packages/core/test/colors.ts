// 색 문법 테스트가 함께 쓰는 표본. 렌더러가 fetch 하게 만들 수 있는 값(url·var·image-set·줄바꿈·세미콜론 주입)과 정상 색.
export const GOOD_COLORS = [
  '#fff',
  '#ffff',
  '#0f172a',
  '#0f172a80',
  'rgb(1, 2, 3)',
  'rgba(1,2,3,0.5)',
  'rgb(1 2 3 / 50%)',
  'hsl(120, 50%, 50%)',
  'hsla(120deg 50% 50% / .5)',
  'red',
  'Transparent',
  'rebeccapurple',
]

export const BAD_COLORS = [
  'url(http://example.com/x)',
  'var(--brand)',
  'image-set("http://example.com/x" 1x)',
  'red 0%), url(http://example.com/x',
  'red;background:url(http://example.com/x)',
  'red\nbackground-image:url(http://example.com/x)',
  'rgb(calc(1), 2, 3)',
  'expression(alert(1))',
  '#ggg',
  ' red',
  'currentcolor',
  '',
]
