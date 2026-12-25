import { builtinPresets, CUSTOM_PRESET_PREFIX, mergeRegistry, toPreset } from '@mintage/core'
import type { PresetDef, PresetRegistry, PresetUser } from '@mintage/core'
import { sql } from 'kysely'
import type { OrgTx } from '../../tenant.ts'
import * as configs from './configs.ts'

/** 사용자 프리셋은 조직의 것이다. 같은 조직의 모든 프로젝트가 나눠 쓰고, 다른 조직은 같은 이름을 따로 가진다. */

export type StoredPreset = { name: string; version: number; json: string }

export function list({ trx }: OrgTx): Promise<StoredPreset[]> {
  return trx.selectFrom('custom_presets').select(['name', 'version', 'json']).orderBy('name').execute()
}

export async function get({ trx }: OrgTx, name: string): Promise<StoredPreset | null> {
  const r = await trx.selectFrom('custom_presets').select(['name', 'version', 'json']).where('name', '=', name).executeTakeFirst()
  return r ?? null
}

/** 판 1 로 만든다. 이미 있으면 false. */
export async function insert(t: OrgTx, name: string, json: string): Promise<boolean> {
  const r = await t.trx
    .insertInto('custom_presets')
    .values({ org_id: t.orgId, name, version: 1, json, updated_at: new Date() })
    .onConflict((c) => c.doNothing())
    .executeTakeFirst()
  return r.numInsertedOrUpdatedRows === 1n
}

/** 판이 expectedVersion 일 때만 고치고 새 판을 돌려준다. 판이 다르면 null. */
export async function update({ trx }: OrgTx, name: string, json: string, expectedVersion: number): Promise<number | null> {
  const r = await trx
    .updateTable('custom_presets')
    .set({ version: sql`version + 1`, json, updated_at: new Date() })
    .where('name', '=', name)
    .where('version', '=', expectedVersion)
    .returning('version')
    .executeTakeFirst()
  return r?.version ?? null
}

/** 판이 expectedVersion 일 때만 지운다. */
export async function remove({ trx }: OrgTx, name: string, expectedVersion: number): Promise<boolean> {
  const r = await trx.deleteFrom('custom_presets').where('name', '=', name).where('version', '=', expectedVersion).executeTakeFirst()
  return r.numDeletedRows === 1n
}

/** 내장 + rows 의 사용자 프리셋. json 은 저장 전에 검증했으므로 다시 검증하지 않는다. */
export function registryOf(rows: StoredPreset[]): PresetRegistry {
  return mergeRegistry(
    builtinPresets,
    rows.map((r) => toPreset(r.name, JSON.parse(r.json) as PresetDef, r.version)),
  )
}

/** 내장 + 조직의 사용자 프리셋. 모든 설정 검증·전개가 이것을 쓴다. 저장할 때는 `lockOrg` 뒤에 읽는다. */
export async function presetRegistry(t: OrgTx): Promise<PresetRegistry> {
  return registryOf(await list(t))
}

export const customId = (name: string): string => CUSTOM_PRESET_PREFIX + name

/** 프리셋 id → 그것을 쓰는 프로필. 조직의 모든 프로젝트의 현재 설정 판을 본다. */
export async function usersByPreset(t: OrgTx): Promise<Map<string, PresetUser[]>> {
  const users = new Map<string, PresetUser[]>()
  for (const { project, json } of await configs.currentAll(t)) {
    // 저장된 설정은 검증을 지났다. 그래도 모양이 어긋난 판 때문에 목록 전체가 실패하지 않게 preset 만 본다.
    const profiles = (JSON.parse(json) as { profiles?: Record<string, { preset?: unknown }> }).profiles ?? {}
    for (const [profile, p] of Object.entries(profiles)) {
      if (typeof p?.preset !== 'string') continue
      const found = users.get(p.preset) ?? []
      found.push({ project, profile })
      users.set(p.preset, found)
    }
  }
  return users
}

/** 조직의 모든 프로젝트의 현재 설정 판에서 이 프리셋을 쓰는 프로필. */
export async function usedBy(t: OrgTx, id: string): Promise<PresetUser[]> {
  return (await usersByPreset(t)).get(id) ?? []
}
