import { GUARDS_METADATA } from '@nestjs/common/constants'
import { describe, expect, it, vi } from 'vitest'
import { RATE_LIMIT_METADATA_KEY } from '../../../src/common/decorators/rate-limit.decorator.js'
import { AdminGuard } from '../../../src/common/guards/admin.guard.js'
import { AuthGuard } from '../../../src/common/guards/auth.guard.js'
import { RateLimitGuard } from '../../../src/common/guards/rate-limit.guard.js'
import { KnowledgeAdminController } from '../../../src/modules/ai/knowledge/knowledge.controller.js'
import type { KnowledgeService } from '../../../src/modules/ai/knowledge/knowledge.service.js'

const user = { id: 'admin-1', email: 'admin@example.com', isAdmin: true }

describe('KnowledgeAdminController', () => {
  it('类级使用 AuthGuard 与 AdminGuard 且顺序固定', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, KnowledgeAdminController)
    expect(guards).toEqual([AuthGuard, AdminGuard])
  })

  it('上传与重新索引用 RateLimitGuard 限流 10 次/分钟', () => {
    const upload = Reflect.getMetadata(
      RATE_LIMIT_METADATA_KEY,
      KnowledgeAdminController.prototype.upload,
    )
    const reindex = Reflect.getMetadata(
      RATE_LIMIT_METADATA_KEY,
      KnowledgeAdminController.prototype.reindex,
    )
    expect(upload).toEqual({ name: 'ai-knowledge-upload', limit: 10, windowMs: 60_000 })
    expect(reindex).toEqual({ name: 'ai-knowledge-reindex', limit: 10, windowMs: 60_000 })
    const guards = Reflect.getMetadata(GUARDS_METADATA, KnowledgeAdminController.prototype.upload)
    expect(guards).toEqual([RateLimitGuard])
  })

  it('upload 读取请求流字节并透传 fileName/title 与当前用户', async () => {
    const service = { uploadDocument: vi.fn().mockResolvedValue({ id: 'd1' }) }
    const controller = new KnowledgeAdminController(service as unknown as KnowledgeService)
    const stream = (async function* () {
      yield new TextEncoder().encode('# hello')
    })()
    const request = stream as unknown as object
    await controller.upload(user, request as never, { fileName: 'a.md', title: '标题' })
    expect(service.uploadDocument).toHaveBeenCalledWith({
      createdBy: 'admin-1',
      fileName: 'a.md',
      title: '标题',
      bytes: expect.any(Uint8Array),
    })
  })

  it('list / reindex / remove 委托给服务', async () => {
    const service = {
      listDocuments: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 }),
      reindexDocument: vi.fn().mockResolvedValue({ id: 'd1' }),
      deleteDocument: vi.fn().mockResolvedValue(null),
    }
    const controller = new KnowledgeAdminController(service as unknown as KnowledgeService)
    await controller.list({ page: 1, pageSize: 20 })
    expect(service.listDocuments).toHaveBeenCalledWith({ page: 1, pageSize: 20 })
    await controller.reindex('d1')
    expect(service.reindexDocument).toHaveBeenCalledWith('d1')
    await controller.remove('d1')
    expect(service.deleteDocument).toHaveBeenCalledWith('d1')
  })
})
