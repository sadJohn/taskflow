import type { Queue } from 'bullmq'
import { describe, expect, it, vi } from 'vitest'
import { KNOWLEDGE_JOB_NAMES } from '../../../src/modules/ai/knowledge/queue/knowledge-queue.constants.js'
import { KnowledgeQueueService } from '../../../src/modules/ai/knowledge/queue/knowledge-queue.service.js'

describe('KnowledgeQueueService', () => {
  it('入队知识索引任务并返回 true', async () => {
    const add = vi.fn().mockResolvedValue({})
    const service = new KnowledgeQueueService({ add } as unknown as Queue)
    await expect(service.enqueueIndex('d1')).resolves.toBe(true)
    expect(add).toHaveBeenCalledWith(
      KNOWLEDGE_JOB_NAMES.IndexDocument,
      { documentId: 'd1' },
      expect.objectContaining({ attempts: 3 }),
    )
  })

  it('Redis 不可用时返回 false 不抛出', async () => {
    const add = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))
    const service = new KnowledgeQueueService({ add } as unknown as Queue)
    await expect(service.enqueueIndex('d1')).resolves.toBe(false)
  })
})
