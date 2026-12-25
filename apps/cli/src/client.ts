import { API_LEVEL, readApiError, type HealthResponse, type ListResponse } from '@mintage/core/light'
import { CliError, issueLines } from './errors.ts'

/** 서버 HTTP API 를 부른다. 실패는 모두 CliError(종료 코드 1·2)로 바꾼다. 토큰은 메시지에 넣지 않는다. */
export class ApiClient {
  readonly server: string
  readonly #token: string | null
  readonly #fetch: typeof fetch

  constructor(server: string, token: string | null, fetchImpl: typeof fetch = fetch) {
    this.server = server
    this.#token = token
    this.#fetch = fetchImpl
  }

  /** 서버가 이 CLI 의 상대가 되는지 본다. health 의 api 수준이 다르거나 조직 주소가 없으면(0.1.0) 종료 코드 2. */
  async checkApi(): Promise<HealthResponse> {
    const health = await this.getJson<HealthResponse>('/api/v1/health')
    if (typeof health?.api !== 'number') throw new CliError(1, `${this.server} did not answer like a mintage-stamp server`)
    if (health.api !== API_LEVEL) {
      const hint =
        health.api > API_LEVEL
          ? 'the server is newer; upgrade the mintage-stamp package in this repository'
          : 'the server is older; upgrade the server'
      throw new CliError(2, `API level mismatch: server ${health.api}, CLI ${API_LEVEL}`, hint)
    }
    if (health.orgPaths !== true) {
      throw new CliError(2, `server ${health.version} is too old for this CLI`, 'the server is older; upgrade the server')
    }
    return health
  }

  async getJson<T>(path: string): Promise<T> {
    return this.#json<T>(path, await this.#send('GET', path))
  }

  /** 목록. 서버가 나눠 주면 끝까지 받아 한 배열로 돌려준다. */
  async getList<T>(path: string): Promise<T[]> {
    const items: T[] = []
    let cursor: string | null = null
    do {
      const query: string = cursor === null ? '' : `?cursor=${encodeURIComponent(cursor)}`
      const page: ListResponse<T> = await this.getJson<ListResponse<T>>(path + query)
      // 앞 버전의 서버나 다른 서버면 배열이거나 다른 모양이다.
      if (!Array.isArray(page?.data)) throw new CliError(1, `${this.server}${path} did not answer with a list`, 'check the server version')
      items.push(...page.data)
      cursor = page.nextCursor
    } while (cursor !== null)
    return items
  }

  /** 404 면 null. 그 밖의 실패는 다른 호출과 같이 CliError 다. */
  async getJsonOrNull<T>(path: string): Promise<T | null> {
    const res = await this.#request('GET', path)
    if (res.status === 404) return null
    if (!res.ok) throw await this.#failure('GET', path, res)
    return this.#json<T>(path, res)
  }

  async putJson<T>(path: string, body: unknown): Promise<T> {
    const res = await this.#send('PUT', path, JSON.stringify(body), 'application/json')
    return this.#json<T>(path, res)
  }

  async putBytes<T>(path: string, bytes: Uint8Array, contentType: string): Promise<T> {
    // fetch 는 SharedArrayBuffer 를 받지 않으므로 ArrayBuffer 위의 사본으로 보낸다.
    return this.#json<T>(path, await this.#send('PUT', path, new Uint8Array(bytes), contentType))
  }

  async getText(path: string): Promise<string> {
    return (await this.#send('GET', path)).text()
  }

  /**
   * 상태 코드를 부르는 쪽이 가려야 하는 요청(412·409 등). 응답 본문을 JSON 으로 읽어(아니면 null) 함께 돌려준다.
   * 연결 실패만 여기서 CliError 다. 나머지 실패는 부르는 쪽이 다룬 뒤 failure 로 넘긴다.
   */
  async call(
    method: string,
    path: string,
    opts: { json?: unknown; headers?: Record<string, string> } = {},
  ): Promise<{ status: number; statusText: string; body: unknown }> {
    const body = opts.json === undefined ? undefined : JSON.stringify(opts.json)
    const res = await this.#request(method, path, body, body === undefined ? undefined : 'application/json', opts.headers)
    const text = await res.text()
    let parsed: unknown = null
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      // JSON 이 아닌 본문은 상태 코드만으로 다룬다.
    }
    return { status: res.status, statusText: res.statusText, body: parsed }
  }

  /** call 의 결과 중 부르는 쪽이 따로 다루지 않은 실패를 다른 호출과 같은 CliError 로 바꾼다. */
  failure(method: string, path: string, res: { status: number; statusText: string; body: unknown }): CliError {
    const err = readApiError(res.body)?.error
    const message = err?.message ?? res.statusText
    const where = `${method} ${path}`
    if (res.status === 401) return new CliError(2, `unauthorized: ${message}`, `run mintage login --server ${this.server}`)
    if (res.status === 403) return new CliError(2, `forbidden: ${message} (${where})`, 'use a token with a wider scope')
    if (res.status === 422) {
      const lines = err?.issues?.length ? `\n${issueLines(err.issues)}` : ''
      return new CliError(2, `rejected: ${message}${lines}`)
    }
    return new CliError(1, `server error ${res.status} on ${where}: ${message}`)
  }

  async getBytes(path: string): Promise<Uint8Array> {
    return new Uint8Array(await (await this.#send('GET', path)).arrayBuffer())
  }

  /** 성공 응답의 본문을 JSON 으로 읽는다. 아니면 주소가 다른 웹 서버를 가리키는 것이 가장 흔하다. */
  async #json<T>(path: string, res: Response): Promise<T> {
    const text = await res.text()
    try {
      return JSON.parse(text) as T
    } catch {
      throw new CliError(
        1,
        `${this.server}${path} answered with a body that is not JSON`,
        'check that the address is a mintage-stamp server',
      )
    }
  }

  async #send(method: string, path: string, body?: BodyInit, contentType?: string): Promise<Response> {
    const res = await this.#request(method, path, body, contentType)
    if (!res.ok) throw await this.#failure(method, path, res)
    return res
  }

  async #request(
    method: string,
    path: string,
    body?: BodyInit,
    contentType?: string,
    extra: Record<string, string> = {},
  ): Promise<Response> {
    const headers: Record<string, string> = { ...extra }
    if (this.#token) headers.Authorization = `Bearer ${this.#token}`
    if (contentType) headers['content-type'] = contentType
    let res: Response
    try {
      res = await this.#fetch(`${this.server}${path}`, { method, headers, body })
    } catch (e) {
      const cause = (e as { cause?: { code?: string } }).cause?.code ?? (e as Error).message
      throw new CliError(1, `cannot reach ${this.server} (${cause})`)
    }
    return res
  }

  async #failure(method: string, path: string, res: Response): Promise<CliError> {
    let body: unknown = null
    try {
      body = await res.json()
    } catch {
      // 본문이 서버의 오류 모양이 아니면 상태 코드만으로 알린다.
    }
    return this.failure(method, path, { status: res.status, statusText: res.statusText, body })
  }
}
