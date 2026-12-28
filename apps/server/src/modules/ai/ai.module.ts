import { Module } from '@nestjs/common'
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js'
import { DatabaseModule } from '../database/database.module.js'
import { ProjectModule } from '../projects/project.module.js'
import { TaskModule } from '../tasks/task.module.js'
import { AiController } from './ai.controller.js'
import { AiRepository } from './ai.repository.js'
import { AiService } from './ai.service.js'
import { KnowledgeModule } from './knowledge/knowledge.module.js'
import { SupportController } from './support.controller.js'

@Module({
  imports: [DatabaseModule, ProjectModule, TaskModule, KnowledgeModule],
  controllers: [AiController, SupportController],
  providers: [AiRepository, AiService, RateLimitGuard],
})
export class AiModule {}
