import type { NestWorkerOptions } from '@nestjs/bullmq'
import { z } from 'zod'

export const KNOWLEDGE_QUEUE = 'taskflow-knowledge'

export const KNOWLEDGE_PRODUCER_QUEUE = Symbol('KNOWLEDGE_PRODUCER_QUEUE')

export const KNOWLEDGE_JOB_NAMES = {
  IndexDocument: 'index-knowledge-document',
} as const

// Embedding 调用可能较慢，独立放宽超时而非沿用默认 30s
export const KNOWLEDGE_INDEX_JOB_TIMEOUT_MS = 120_000

export const KNOWLEDGE_WORKER_OPTIONS = {
  concurrency: 2,
  lockDuration: 120_000,
  stalledInterval: 30_000,
  maxStalledCount: 1,
} satisfies NestWorkerOptions

export const knowledgeIndexJobPayloadSchema = z.object({ documentId: z.string().min(1) })
