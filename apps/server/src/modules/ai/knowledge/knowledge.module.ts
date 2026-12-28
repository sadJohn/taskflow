import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module.js'
import { KnowledgeRepository } from './knowledge.repository.js'
import { KnowledgeService } from './knowledge.service.js'
import { KnowledgeIngestionService } from './knowledge-ingestion.service.js'
import { KnowledgeQueryRewriter } from './knowledge-query-rewriter.js'

@Module({
  imports: [DatabaseModule],
  providers: [
    KnowledgeRepository,
    KnowledgeIngestionService,
    KnowledgeQueryRewriter,
    KnowledgeService,
  ],
  exports: [
    KnowledgeRepository,
    KnowledgeIngestionService,
    KnowledgeQueryRewriter,
    KnowledgeService,
  ],
})
export class KnowledgeModule {}
