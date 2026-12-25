import { ApiRequestError, apiUrl, request, requestList, requestWithEtag, setLoginRedirect, takeReturnPath } from '../src/api.ts'

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
}

let fetchMock: ReturnType<typeof vi.fn>
let redirects: string[]

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  redirects = []
  setLoginRedirect((to) => redirects.push(to))
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function sentHeaders(call: number): Headers {
  return new Headers((fetchMock.mock.calls[call][1] as RequestInit).headers)
}

test('request adds web header on writes', async () => {
  fetchMock.mockResolvedValueOnce(jsonResponse(200, [])).mockResolvedValueOnce(jsonResponse(200, { ok: true }))
  await request('GET', '/projects')
  await request('PUT', '/projects/demo', { body: { a: 1 } })

  const [getUrl, getInit] = fetchMock.mock.calls[0] as [string, RequestInit]
  expect(getUrl).toBe('/api/v1/orgs/default/projects')
  expect(getInit.credentials).toBe('same-origin')
  expect(sentHeaders(0).has('X-Mintage-Client')).toBe(false)

  const [putUrl, putInit] = fetchMock.mock.calls[1] as [string, RequestInit]
  expect(putUrl).toBe('/api/v1/orgs/default/projects/demo')
  expect(putInit.method).toBe('PUT')
  expect(putInit.credentials).toBe('same-origin')
  expect(sentHeaders(1).get('X-Mintage-Client')).toBe('web')
  expect(sentHeaders(1).get('Content-Type')).toBe('application/json')
  expect(putInit.body).toBe('{"a":1}')
})

test('request sends bytes as the body and returns undefined for 204', async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
  const blob = new Blob(['png'], { type: 'image/png' })
  const result = await request('PUT', '/projects/demo/sources/logo', { bytes: blob })
  expect(result).toBeUndefined()
  const init = fetchMock.mock.calls[0][1] as RequestInit
  expect(init.body).toBe(blob)
  expect(sentHeaders(0).get('Content-Type')).toBe('image/png')
  expect(sentHeaders(0).get('X-Mintage-Client')).toBe('web')
})

test('401 redirects to login and remembers path', async () => {
  window.history.replaceState(null, '', '/p/demo/config?tab=json')
  fetchMock.mockResolvedValueOnce(jsonResponse(401, { error: { code: 'unauthorized', message: 'no' } }))

  await expect(request('GET', '/projects/demo')).rejects.toBeInstanceOf(ApiRequestError)
  expect(redirects).toEqual(['/login'])
  expect(takeReturnPath()).toBe('/p/demo/config?tab=json')
  // 한 번 꺼내면 지워진다.
  expect(takeReturnPath()).toBeNull()
})

test('401 from the login request itself does not redirect', async () => {
  window.history.replaceState(null, '', '/login')
  fetchMock.mockResolvedValueOnce(jsonResponse(401, { error: { code: 'unauthorized', message: '관리 토큰이 아니다' } }))
  await expect(request('POST', '/session', { body: { token: 'x', remember: false } })).rejects.toMatchObject({ status: 401 })
  expect(redirects).toEqual([])
})

test('takeReturnPath ignores paths that leave the app', () => {
  sessionStorage.setItem('mintage.returnTo', '//evil.example/x')
  expect(takeReturnPath()).toBeNull()
  sessionStorage.setItem('mintage.returnTo', '/login')
  expect(takeReturnPath()).toBeNull()
})

test('ApiRequestError carries body', async () => {
  const body = {
    error: { code: 'invalid_config', message: '설정이 틀렸다', issues: [{ path: 'profiles.og', message: '없는 프리셋' }] },
    version: 3,
  }
  fetchMock.mockResolvedValueOnce(jsonResponse(422, body))
  const err = await request('PUT', '/projects/demo/config', { body: {} }).catch((e: unknown) => e)
  expect(err).toBeInstanceOf(ApiRequestError)
  const apiErr = err as ApiRequestError
  expect(apiErr.status).toBe(422)
  expect(apiErr.body).toEqual(body)
  expect(apiErr.message).toBe('설정이 틀렸다')
})

test('ApiRequestError wraps a non-JSON failure', async () => {
  fetchMock.mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
  const err = (await request('GET', '/projects').catch((e: unknown) => e)) as ApiRequestError
  expect(err.status).toBe(502)
  expect(err.body.error.code).toBe('http_502')
})

test('requestWithEtag returns the ETag header', async () => {
  fetchMock.mockResolvedValueOnce(jsonResponse(200, { version: 4 }, { ETag: '"v4"' }))
  const { data, etag } = await requestWithEtag<{ version: number }>('/projects/demo/config')
  expect(data.version).toBe(4)
  expect(etag).toBe('"v4"')
})

test('login and tokens are outside the organization, everything else is inside', () => {
  expect(apiUrl('/session')).toBe('/api/v1/session')
  expect(apiUrl('/tokens/abc')).toBe('/api/v1/tokens/abc')
  expect(apiUrl('/projects/tokens')).toBe('/api/v1/orgs/default/projects/tokens')
  expect(apiUrl('/presets?format=table')).toBe('/api/v1/orgs/default/presets?format=table')
})

test('requestList follows nextCursor to the end', async () => {
  fetchMock
    .mockResolvedValueOnce(jsonResponse(200, { data: [1, 2], nextCursor: '5-a b' }))
    .mockResolvedValueOnce(jsonResponse(200, { data: [3], nextCursor: null }))
  expect(await requestList<number>('/projects/demo/assets')).toEqual([1, 2, 3])
  expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
    '/api/v1/orgs/default/projects/demo/assets',
    '/api/v1/orgs/default/projects/demo/assets?cursor=5-a%20b',
  ])
})

test('ApiRequestError reads problem+json into the same shape', async () => {
  const issues = [{ path: 'profiles.og', message: '없는 프리셋' }]
  const problem = {
    type: 'about:blank',
    title: 'Version conflict',
    status: 412,
    code: 'version_conflict',
    requestId: 'r',
    userMessage: '판이 다르다',
  }
  fetchMock.mockResolvedValueOnce(jsonResponse(412, { ...problem, version: 3, issues }, { 'content-type': 'application/problem+json' }))
  const err = (await request('PUT', '/projects/demo/config', { body: {} }).catch((e: unknown) => e)) as ApiRequestError
  expect(err.message).toBe('판이 다르다')
  expect(err.body).toMatchObject({ error: { code: 'version_conflict', message: '판이 다르다', issues }, version: 3 })
})

test('a dropped connection shows our message, a cancelled request does not', async () => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
  await expect(request('GET', '/projects')).rejects.toThrow('서버에 연결하지 못했습니다')

  const abort = new AbortController()
  abort.abort()
  await expect(request('GET', '/projects', { signal: abort.signal })).rejects.toThrow('Failed to fetch')
})
