export const SECRET = 'test-auth-secret-0123456789abcdef'
const KEYS = `k1:${Buffer.alloc(32, 7).toString('base64')}`

/** 서버를 띄우는 시험이 주는 비밀 둘. */
export const SECRETS = { AUTH_SECRET: SECRET, SECRET_ENCRYPTION_KEYS: KEYS }
