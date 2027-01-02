import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { compareMigrationStatus, getMigrationStatus } from '../src/migration-status.js'
import { getTestDatabaseUrl } from './helpers/test-env.js'

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url))

describe('compareMigrationStatus', () => {
  it('识别待执行、本地缺失与内容漂移', () => {
    const status = compareMigrationStatus(
      [
        { name: 'm1', hash: 'new-hash' },
        { name: 'm2', hash: 'h2' },
      ],
      [
        { name: 'm1', hash: 'old-hash', appliedAt: null },
        { name: 'm0', hash: 'h0', appliedAt: null },
      ],
    )
    expect(status.pending).toEqual(['m2'])
    expect(status.missing).toEqual(['m0'])
    expect(status.drifted).toEqual(['m1'])
  })
})

describe('getMigrationStatus', () => {
  it('读取测试库状态：本地迁移全部已应用', async () => {
    const status = await getMigrationStatus(getTestDatabaseUrl(), migrationsFolder)
    const migrationNames = [
      '20261218152023_easy_hydra',
      '20261218173934_demonic_thena',
      '20261219090956_minor_diamondback',
      '20261219095304_cold_banshee',
      '20261219121156_true_impossible_man',
      '20261219123917_safe_captain_flint',
      '20261220043124_heavy_old_lace',
      '20261220062414_tense_blink',
      '20261220085717_overjoyed_risque',
      '20261220130722_fresh_gressill',
      '20261228025034_fancy_vance_astro',
      '20261228043341_ai_assistant',
      '20261229015223_notification_cursor_index',
      '20261229081912_task_search_trgm',
      '20270101020128_clammy_silver_sable',
      '20270101024655_activity_cursor_index',
      '20270101131328_faithful_johnny_storm',
      '20270102044919_task_completed_at',
      '20270102064005_organizations',
      '20270102070527_durable_creator_refs',
      '20270102124232_project_member_one_owner',
      '20270102143843_notification_membership_events',
    ]
    expect(status.local.map((item) => item.name)).toEqual(migrationNames)
    expect(status.applied.map((item) => item.name)).toEqual(migrationNames)
    expect(status.pending).toEqual([])
    expect(status.missing).toEqual([])
    expect(status.drifted).toEqual([])
  })

  it('识别新增待执行迁移与已应用迁移内容漂移', async () => {
    const tempFolder = mkdtempSync(join(tmpdir(), 'taskflow-status-'))
    try {
      cpSync(migrationsFolder, tempFolder, { recursive: true })
      mkdirSync(join(tempFolder, '20990101000000_future'))
      writeFileSync(join(tempFolder, '20990101000000_future', 'migration.sql'), 'SELECT 1;')
      const originalSql = readFileSync(
        join(migrationsFolder, '20261218152023_easy_hydra', 'migration.sql'),
        'utf8',
      )
      writeFileSync(
        join(tempFolder, '20261218152023_easy_hydra', 'migration.sql'),
        `${originalSql}\n-- drifted\n`,
      )
      const status = await getMigrationStatus(getTestDatabaseUrl(), tempFolder)
      expect(status.pending).toEqual(['20990101000000_future'])
      expect(status.drifted).toEqual(['20261218152023_easy_hydra'])
    } finally {
      rmSync(tempFolder, { recursive: true, force: true })
    }
  })
})
