import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { dropScopedTestDatabase, loadScopedTestDatabaseUrl } from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('ai_schema')
const { db, pool } = createDatabase(databaseUrl)

beforeAll(async () => {
  await dropScopedTestDatabase(databaseUrl)
  const adminUrl = new URL(databaseUrl)
  adminUrl.pathname = '/postgres'
  const admin = createDatabase(adminUrl.toString())
  await admin.db.execute(sql.raw(`CREATE DATABASE "${new URL(databaseUrl).pathname.slice(1)}"`))
  await admin.pool.end()
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('AI 数据表迁移', () => {
  it('启用 vector 扩展并创建 vector(1536) 列与 HNSW 余弦索引', async () => {
    const ext = await pool.query<{ extname: string }>(
      "SELECT extname FROM pg_extension WHERE extname = 'vector'",
    )
    expect(ext.rows).toHaveLength(1)
    const index = await pool.query<{ indexdef: string }>(
      "SELECT indexdef FROM pg_indexes WHERE indexname = 'ai_knowledge_chunk_embedding_hnsw_idx'",
    )
    expect(index.rows[0]?.indexdef).toContain('USING hnsw')
    expect(index.rows[0]?.indexdef).toContain('vector_cosine_ops')
    const column = await pool.query<{ type: string }>(`
      SELECT format_type(atttypid, atttypmod) AS type
      FROM pg_attribute
      WHERE attrelid = 'ai_knowledge_chunk'::regclass AND attname = 'embedding'
    `)
    expect(column.rows[0]?.type).toBe('vector(1536)')
  })

  it('管理员注销后知识文档保留且 created_by 置空', async () => {
    await db
      .insert(schema.user)
      .values({ id: 'admin-1', name: 'Admin', email: 'admin@example.com' })
    await db.insert(schema.aiKnowledgeDocument).values({
      title: '手册',
      fileName: 'manual.md',
      mimeType: 'text/markdown',
      sizeBytes: 12,
      sourceText: '# 标题',
      createdBy: 'admin-1',
    })
    await db.delete(schema.user).where(sql`id = 'admin-1'`)
    const rows = await db.select().from(schema.aiKnowledgeDocument)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.createdBy).toBeNull()
  })
})
