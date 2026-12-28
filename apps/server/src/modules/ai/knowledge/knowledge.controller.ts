import { Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common'
import type { NodeRequest } from '@nestjs/platform-node'
import {
  type AiKnowledgeDocumentDto,
  type AiKnowledgeDocumentListQuery,
  type AiKnowledgeUploadQuery,
  aiKnowledgeDocumentListQuerySchema,
  aiKnowledgeUploadQuerySchema,
  type Paginated,
} from '@repo/shared'
import { CurrentUser } from '../../../common/decorators/current-user.decorators.js'
import { RateLimit } from '../../../common/decorators/rate-limit.decorator.js'
import { ZodQuery } from '../../../common/decorators/zod-param.decorator.js'
import { AdminGuard } from '../../../common/guards/admin.guard.js'
import { AuthGuard } from '../../../common/guards/auth.guard.js'
import { RateLimitGuard } from '../../../common/guards/rate-limit.guard.js'
import type { SessionUser } from '../../auth/auth.service.js'
import type { KnowledgeService } from './knowledge.service.js'
import { readKnowledgeUploadBody } from './knowledge-file.js'

@Controller('ai/admin/documents')
@UseGuards(AuthGuard, AdminGuard)
export class KnowledgeAdminController {
  constructor(private readonly knowledge: KnowledgeService) {}

  @Get()
  async list(
    @ZodQuery(aiKnowledgeDocumentListQuerySchema) query: AiKnowledgeDocumentListQuery,
  ): Promise<Paginated<AiKnowledgeDocumentDto>> {
    return this.knowledge.listDocuments(query)
  }

  @Post()
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'ai-knowledge-upload', limit: 10, windowMs: 60_000 })
  async upload(
    @CurrentUser() user: SessionUser,
    @Req() request: NodeRequest,
    @ZodQuery(aiKnowledgeUploadQuerySchema) query: AiKnowledgeUploadQuery,
  ): Promise<AiKnowledgeDocumentDto> {
    const bytes = await readKnowledgeUploadBody(request)
    return this.knowledge.uploadDocument({
      createdBy: user.id,
      fileName: query.fileName,
      title: query.title,
      bytes,
    })
  }

  @Post(':id/reindex')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'ai-knowledge-reindex', limit: 10, windowMs: 60_000 })
  async reindex(@Param('id') id: string): Promise<AiKnowledgeDocumentDto> {
    return this.knowledge.reindexDocument(id)
  }

  @Delete(':id')
  async remove(@Param('id') id: string): Promise<null> {
    return this.knowledge.deleteDocument(id)
  }
}
