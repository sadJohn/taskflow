import { Inject, Injectable, Logger } from '@nestjs/common'
import type { Queue } from 'bullmq'
import { DEFAULT_JOB_OPTIONS } from '../../../jobs/jobs.constants.js'
import type { KnowledgeEnqueuer } from './knowledge-enqueuer.js'
import { KNOWLEDGE_JOB_NAMES, KNOWLEDGE_PRODUCER_QUEUE } from './knowledge-queue.constants.js'

@Injectable()
export class KnowledgeQueueService implements KnowledgeEnqueuer {
  private readonly logger = new Logger(KnowledgeQueueService.name)

  constructor(@Inject(KNOWLEDGE_PRODUCER_QUEUE) private readonly queue: Queue) {}

  async enqueueIndex(documentId: string): Promise<boolean> {
    try {
      await this.queue.add(KNOWLEDGE_JOB_NAMES.IndexDocument, { documentId }, DEFAULT_JOB_OPTIONS)
      return true
    } catch (error) {
      // 入队失败不阻断主流程，调用方会降级为请求内同步索引
      this.logger.warn(
        {
          documentId,
          err: error instanceof Error ? error : new Error(String(error)),
        },
        '知识文档索引入队失败',
      )
      return false
    }
  }
}
