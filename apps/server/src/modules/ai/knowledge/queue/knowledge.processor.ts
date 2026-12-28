import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq'
import { Logger } from '@nestjs/common'
import { type Job, UnrecoverableError } from 'bullmq'
import type { PinoLogger } from 'nestjs-pino'
import {
  resolveJobRequestId,
  runWithLogContext,
} from '../../../../common/logging/request-context.js'
import { withJobTimeout } from '../../../jobs/job-timeout.js'
import type { KnowledgeIngestionService } from '../knowledge-ingestion.service.js'
import {
  KNOWLEDGE_INDEX_JOB_TIMEOUT_MS,
  KNOWLEDGE_JOB_NAMES,
  KNOWLEDGE_QUEUE,
  KNOWLEDGE_WORKER_OPTIONS,
  knowledgeIndexJobPayloadSchema,
} from './knowledge-queue.constants.js'

@Processor(KNOWLEDGE_QUEUE, KNOWLEDGE_WORKER_OPTIONS)
export class KnowledgeProcessor extends WorkerHost {
  private readonly logger = new Logger(KnowledgeProcessor.name)

  constructor(
    private readonly ingestion: KnowledgeIngestionService,
    private readonly pinoLogger: PinoLogger,
  ) {
    super()
  }

  async process(job: Job): Promise<void> {
    return runWithLogContext(this.pinoLogger, resolveJobRequestId(job), () => this.processJob(job))
  }

  private async processJob(job: Job): Promise<void> {
    if (job.name !== KNOWLEDGE_JOB_NAMES.IndexDocument) {
      throw new UnrecoverableError(`未知知识库作业名称: ${job.name}`)
    }

    const parsed = knowledgeIndexJobPayloadSchema.safeParse(job.data)
    if (!parsed.success) {
      throw new UnrecoverableError(`知识库作业负载非法: ${parsed.error.message}`)
    }

    await withJobTimeout(
      this.ingestion.indexDocument(parsed.data.documentId),
      KNOWLEDGE_INDEX_JOB_TIMEOUT_MS,
      'knowledge-index',
    )
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, error: Error): void {
    runWithLogContext(this.pinoLogger, resolveJobRequestId(job), () => {
      this.logger.warn(
        {
          jobId: job.id ?? 'unknown',
          attemptsMade: job.attemptsMade,
          attempts: job.opts.attempts ?? 'unknown',
          err: error,
        },
        '知识库索引作业失败',
      )
    })
  }
}
