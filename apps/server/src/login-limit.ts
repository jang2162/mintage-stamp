/**
 * 로그인 실패를 IP 별로 센다. 창(windowMs) 안의 실패가 max 번이면 그 뒤 시도는 막는다.
 * 메모리에만 둔다 — 혼자 쓰는 서버라 재시작 때 풀려도 된다.
 */
export class LoginLimiter {
  private readonly failures = new Map<string, number[]>()

  private readonly max: number
  private readonly windowMs: number

  constructor(max = 10, windowMs = 60_000) {
    this.max = max
    this.windowMs = windowMs
  }

  blocked(ip: string, now: number = Date.now()): boolean {
    return this.recent(ip, now).length >= this.max
  }

  fail(ip: string, now: number = Date.now()): void {
    // 한 IP 를 기록할 때 창 밖으로 나간 다른 IP 도 치워, 지나간 공격 IP 가 메모리에 쌓이지 않게 한다.
    for (const key of this.failures.keys()) this.recent(key, now)
    const list = this.failures.get(ip) ?? []
    list.push(now)
    this.failures.set(ip, list)
  }

  private recent(ip: string, now: number): number[] {
    const list = (this.failures.get(ip) ?? []).filter((t) => now - t < this.windowMs)
    if (list.length === 0) this.failures.delete(ip)
    else this.failures.set(ip, list)
    return list
  }
}
