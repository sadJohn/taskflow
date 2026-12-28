import { fileURLToPath } from 'node:url'
import { createDatabase, type Database, schema } from '@repo/db'
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { KnowledgeRepository } from '../../src/modules/ai/knowledge/knowledge.repository.js'
import { dropScopedTestDatabase, loadScopedTestDatabaseUrl } from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('ai_knowledge')
let db: Database
let pool: ReturnType<typeof createDatabase>['pool']

function unitVector(index: number): number[] {
  const vector = Array.from({ length: 1536 }, () => 0)
  vector[index] = 1
  return vector
}

async function insertDocument(
  db: Database,
  id: string,
  status: 'pending' | 'ready' | 'failed',
  title: string,
) {
  await db.insert(schema.aiKnowledgeDocument).values({
    id,
    title,
    fileName: `${id}.md`,
    mimeType: 'text/markdown',
    sizeBytes: 10,
    sourceText: '内容',
    status,
  })
}

beforeAll(async () => {
  await dropScopedTestDatabase(databaseUrl)
  const adminUrl = new URL(databaseUrl)
  adminUrl.pathname = '/postgres'
  const admin = createDatabase(adminUrl.toString())
  await admin.db.execute(sql.raw(`CREATE DATABASE "${new URL(databaseUrl).pathname.slice(1)}"`))
  await admin.pool.end()
  ;({ db, pool } = createDatabase(databaseUrl))
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "ai_knowledge_chunk", "ai_knowledge_document" CASCADE`)
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('KnowledgeRepository.searchReadyChunks', () => {
  it('只检索 ready 文档，按余弦距离升序并过滤超过阈值的分块', async () => {
    await insertDocument(db, 'd-ready', 'ready', '就绪手册')
    await insertDocument(db, 'd-failed', 'failed', '失败文档')
    await db.insert(schema.aiKnowledgeChunk).values([
      { documentId: 'd-ready', chunkIndex: 0, content: '最相关', embedding: unitVector(0) },
      { documentId: 'd-ready', chunkIndex: 1, content: '较相关', embedding: unitVector(1) },
      { documentId: 'd-failed', chunkIndex: 0, content: '失败文档分块', embedding: unitVector(0) },
    ])
    const repository = new KnowledgeRepository(db)
    const hits = await repository.searchReadyChunks(unitVector(0), { limit: 5, maxDistance: 0.75 })
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ title: '就绪手册', content: '最相关' })
    expect(hits[0]?.score).toBeCloseTo(1, 5)

    // 仅保留前 3 维参与相似度测试，避免 1536 维构造多向量成本
    const hitsNear = await repository.searchReadyChunks(unitVector(0), { limit: 5, maxDistance: 1 })
    expect(hitsNear.map((hit) => hit.content)).toEqual(['最相关', '较相关'])
  })
})
