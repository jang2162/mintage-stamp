// satori 의 타입 선언이 react 를 가져오지만 코어는 React 없이 { type, props } 객체를 넘긴다.
// @types/react 를 들이지 않으려고 satori 가 쓰는 이름만 선언한다.
declare module 'react' {
  export type ReactNode = unknown
}
