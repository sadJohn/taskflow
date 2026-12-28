import { Module } from '@nestjs/common'
import { AdminGuard } from '../../../common/guards/admin.guard.js'
import { RateLimitGuard } from '../../../common/guards/rate-limit.guard.js'
import { DatabaseModule } from '../../database/database.module.js'
import { KnowledgeAdminController } from './knowledge.controller.js'
import { KnowledgeRepository } from './knowledge.repository.js'
import { KnowledgeService } from './knowledge.service.js'
import { KnowledgeIngestionService } from './knowledge-ingestion.service.js'
import { KnowledgeQueryRewriter } from './knowledge-query-rewriter.js'

@Module({
  imports: [DatabaseModule],
  controllers: [KnowledgeAdminController],
  providers: [
    KnowledgeRepository,
    KnowledgeIngestionService,
    KnowledgeQueryRewriter,
    KnowledgeService,
    AdminGuard,
    RateLimitGuard,
  ],
  exports: [
    KnowledgeRepository,
    KnowledgeIngestionService,
    KnowledgeQueryRewriter,
    KnowledgeService,
  ],
})
export class KnowledgeModule {}
