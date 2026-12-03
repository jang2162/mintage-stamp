import { API_LEVEL, type ApiError, type HealthResponse } from '@mintage/core/light'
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

  /** health 의 api 수준이 이 CLI 와 같은지 본다. 다르면 종료 코드 2. */
  async checkApi(): Promise<HealthResponse> {
    const health = await this.getJson<HealthResponse>('/api/v1/health')
    if (typeof health?.api !== 'number') throw new CliError(1, `${this.server} did not answer like a mintage-stamp server`)
    if (health.api !== API_LEVEL) {
      const hint =
        health.api > API_LEVEL
          ? 'the server is newer; upgrade the CLI (npm i -g mintage-stamp@latest)'
          : 'the server is older; upgrade the server'
      throw new CliError(2, `API level mismatch: server ${health.api}, CLI ${API_LEVEL}`, hint)
    }
    return health
  }

  async getJson<T>(path: string): Promise<T> {
    return (await this.#send('GET', path)).json() as Promise<T>
  }

  /** 404 면 null. 그 밖의 실패는 다른 호출과 같이 CliError 다. */
  async getJsonOrNull<T>(path: string): Promise<T | null> {
    const res = await this.#request('GET', path)
    if (res.status === 404) return null
    if (!res.ok) throw await this.#failure('GET', path, res)
    return res.json() as Promise<T>
  }

  async putJson<T>(path: string, body: unknown): Promise<T> {
    const res = await this.#send('PUT', path, JSON.stringify(body), 'application/json')
    return res.json() as Promise<T>
  }

  async putBytes<T>(path: string, bytes: Uint8Array, contentType: string): Promise<T> {
    // fetch 는 SharedArrayBuffer 를 받지 않으므로 ArrayBuffer 위의 사본으로 보낸다.
    return (await this.#send('PUT', path, new Uint8Array(bytes), contentType)).json() as Promise<T>
  }

  async getBytes(path: string): Promise<Uint8Array> {
    return new Uint8Array(await (await this.#send('GET', path)).arrayBuffer())
  }

  async #send(method: string, path: string, body?: BodyInit, contentType?: string): Promise<Response> {
    const res = await this.#request(method, path, body, contentType)
    if (!res.ok) throw await this.#failure(method, path, res)
    return res
  }

  async #request(method: string, path: string, body?: BodyInit, contentType?: string): Promise<Response> {
    const headers: Record<string, string> = {}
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
    let err: ApiError['error'] | undefined
    try {
      err = ((await res.json()) as ApiError).error
    } catch {
      // 본문이 ApiError 가 아니면 상태 코드만으로 알린다.
    }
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
}
