import type { Job } from 'bullmq'
import { UnrecoverableError } from 'bullmq'
import type { PinoLogger } from 'nestjs-pino'
import { describe, expect, it, vi } from 'vitest'
import type { KnowledgeIngestionService } from '../../../src/modules/ai/knowledge/knowledge-ingestion.service.js'
import { KnowledgeProcessor } from '../../../src/modules/ai/knowledge/queue/knowledge.processor.js'
import { KNOWLEDGE_JOB_NAMES } from '../../../src/modules/ai/knowledge/queue/knowledge-queue.constants.js'

const ingestion = { indexDocument: vi.fn() }
const pinoLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  setContext: vi.fn(),
  runInContext: (fn: () => unknown) => fn(),
}

function createProcessor(): KnowledgeProcessor {
  return new KnowledgeProcessor(
    ingestion as unknown as KnowledgeIngestionService,
    pinoLogger as unknown as PinoLogger,
  )
}

describe('KnowledgeProcessor', () => {
  it('校验通过后调用索引服务', async () => {
    ingestion.indexDocument.mockResolvedValue(undefined)
    const job = {
      name: KNOWLEDGE_JOB_NAMES.IndexDocument,
      data: { documentId: 'd1' },
    } as unknown as Job
    await createProcessor().process(job)
    expect(ingestion.indexDocument).toHaveBeenCalledWith('d1')
  })

  it('未知作业名或非法负载抛出 UnrecoverableError', async () => {
    const unknown = { name: 'other', data: {} } as unknown as Job
    await expect(createProcessor().process(unknown)).rejects.toBeInstanceOf(UnrecoverableError)
    const bad = { name: KNOWLEDGE_JOB_NAMES.IndexDocument, data: {} } as unknown as Job
    await expect(createProcessor().process(bad)).rejects.toBeInstanceOf(UnrecoverableError)
  })
})
