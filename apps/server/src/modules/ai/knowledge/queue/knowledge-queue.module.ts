import { BullModule } from '@nestjs/bullmq'
import { type DynamicModule, Module } from '@nestjs/common'
import { Queue } from 'bullmq'
import { env } from '../../../../config/env.js'
import { parseBullProducerConnection } from '../../../jobs/bull-connection.js'
import { KnowledgeModule } from '../knowledge.module.js'
import { KnowledgeProcessor } from './knowledge.processor.js'
import { disabledKnowledgeEnqueuer, KNOWLEDGE_ENQUEUER } from './knowledge-enqueuer.js'
import { KNOWLEDGE_PRODUCER_QUEUE, KNOWLEDGE_QUEUE } from './knowledge-queue.constants.js'
import { KnowledgeQueueService } from './knowledge-queue.service.js'

@Module({})
// biome-ignore lint/complexity/noStaticOnlyClass: NestJS 动态模块需通过类上的静态 register() 条件注册
export class KnowledgeQueueModule {
  static register(): DynamicModule {
    const redisUrl = env.REDIS_URL
    if (!redisUrl) {
      return {
        global: true,
        module: KnowledgeQueueModule,
        imports: [KnowledgeModule],
        providers: [{ provide: KNOWLEDGE_ENQUEUER, useValue: disabledKnowledgeEnqueuer }],
        exports: [KNOWLEDGE_ENQUEUER],
      }
    }

    return {
      global: true,
      module: KnowledgeQueueModule,
      imports: [BullModule.registerQueue({ name: KNOWLEDGE_QUEUE }), KnowledgeModule],
      providers: [
        {
          provide: KNOWLEDGE_PRODUCER_QUEUE,
          useFactory: () =>
            new Queue(KNOWLEDGE_QUEUE, {
              connection: parseBullProducerConnection(redisUrl),
            }),
        },
        KnowledgeQueueService,
        KnowledgeProcessor,
        { provide: KNOWLEDGE_ENQUEUER, useExisting: KnowledgeQueueService },
      ],
      exports: [KNOWLEDGE_ENQUEUER],
    }
  }
}
