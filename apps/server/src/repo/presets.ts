import { builtinPresets, CUSTOM_PRESET_PREFIX, mergeRegistry, toPreset } from '@mintage/core'
import type { PresetDef, PresetRegistry, PresetUser } from '@mintage/core'
import type { Db } from '../db.ts'
import * as configs from './configs.ts'
import * as projects from './projects.ts'

export type StoredPreset = { name: string; version: number; json: string }

export function list(db: Db): StoredPreset[] {
  return db.prepare('SELECT name, version, json FROM custom_presets ORDER BY name').all() as StoredPreset[]
}

export function get(db: Db, name: string): StoredPreset | null {
  const r = db.prepare('SELECT name, version, json FROM custom_presets WHERE name = ?').get(name) as StoredPreset | undefined
  return r ?? null
}

/** 판 1 로 만든다. 이미 있으면 false. */
export function insert(db: Db, name: string, json: string): boolean {
  const r = db
    .prepare('INSERT OR IGNORE INTO custom_presets (name, version, json, updated_at) VALUES (?, 1, ?, ?)')
    .run(name, json, new Date().toISOString())
  return r.changes === 1
}

/** 판이 expectedVersion 일 때만 고치고 새 판을 돌려준다. 판이 다르면 null. */
export function update(db: Db, name: string, json: string, expectedVersion: number): number | null {
  const r = db
    .prepare('UPDATE custom_presets SET version = version + 1, json = ?, updated_at = ? WHERE name = ? AND version = ? RETURNING version')
    .get(json, new Date().toISOString(), name, expectedVersion) as { version: number } | undefined
  return r?.version ?? null
}

/** 판이 expectedVersion 일 때만 지운다. */
export function remove(db: Db, name: string, expectedVersion: number): boolean {
  return db.prepare('DELETE FROM custom_presets WHERE name = ? AND version = ?').run(name, expectedVersion).changes === 1
}

/** 내장 + rows 의 사용자 프리셋. json 은 저장 전에 검증했으므로 다시 검증하지 않는다. */
export function registryOf(rows: StoredPreset[]): PresetRegistry {
  return mergeRegistry(
    builtinPresets,
    rows.map((r) => toPreset(r.name, JSON.parse(r.json) as PresetDef, r.version)),
  )
}

/** 내장 + 사용자 프리셋. 서버의 모든 설정 검증·전개가 이것을 쓴다. 요청마다 DB 에서 합친다(캐시하지 않는다). */
export function presetRegistry(db: Db): PresetRegistry {
  return registryOf(list(db))
}

export const customId = (name: string): string => CUSTOM_PRESET_PREFIX + name

/** 프리셋 id → 그것을 쓰는 프로필. 모든 프로젝트의 현재 설정 판을 한 번씩 읽는다. */
export function usersByPreset(db: Db): Map<string, PresetUser[]> {
  const users = new Map<string, PresetUser[]>()
  for (const project of projects.list(db)) {
    const stored = configs.current(db, project)
    if (!stored) continue
    // 저장된 설정은 검증을 지났다. 그래도 모양이 어긋난 판 때문에 목록 전체가 실패하지 않게 preset 만 본다.
    const profiles = (JSON.parse(stored.json) as { profiles?: Record<string, { preset?: unknown }> }).profiles ?? {}
    for (const [profile, p] of Object.entries(profiles)) {
      if (typeof p?.preset !== 'string') continue
      const list = users.get(p.preset) ?? []
      list.push({ project, profile })
      users.set(p.preset, list)
    }
  }
  return users
}

/** 모든 프로젝트의 현재 설정 판에서 이 프리셋을 쓰는 프로필. */
export function usedBy(db: Db, id: string): PresetUser[] {
  return usersByPreset(db).get(id) ?? []
}
