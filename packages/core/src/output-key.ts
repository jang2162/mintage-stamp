/** 산출물 하나를 가리키는 키. 가벼운 진입점도 쓰므로 의존이 없어야 한다. */
export type OutputKey = { profile: string; shot: string | null; device: string | null; locale: string | null }

export function outputKeyId(key: OutputKey): string {
  return [key.profile, key.shot ?? '-', key.device ?? '-', key.locale ?? '-'].join('/')
}
