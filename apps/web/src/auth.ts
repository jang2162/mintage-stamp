import { createAuthClient } from '@sillplate/auth/react'
import type { SessionUser } from '@sillplate/auth/react'

/** 로그인, 첫 설정, 복구의 요청. 나머지 API 는 `api.ts` 다. */
export const auth = createAuthClient()

/** 값은 로그인한 사람이고, 로그인하지 않았으면 null 이다. */
export const SESSION_QUERY = ['session'] as const
export type Session = SessionUser | null
