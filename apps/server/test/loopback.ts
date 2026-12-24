import { vi } from 'vitest'

type NodeServer = typeof import('@hono/node-server')

/**
 * 서버를 127.0.0.1 에만 여는 @hono/node-server. start() 를 포트 0 으로 띄우는 시험이 vi.mock 으로 바꿔 끼운다.
 * 서버는 모든 주소(::)에 여는데, 그렇게 받은 빈 포트는 다른 프로그램이 127.0.0.1 에 이미 연 번호일 수 있다(macOS).
 * 오류 없이 열리고, 127.0.0.1 로 부른 시험에는 그 프로그램이 답한다.
 */
const actual = await vi.importActual<NodeServer>('@hono/node-server')

export const serve: NodeServer['serve'] = (options, onListen) => actual.serve({ ...options, hostname: '127.0.0.1' }, onListen)
