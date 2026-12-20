import { Module } from '@nestjs/common'
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js'
import { ActivityModule } from '../activities/activity.module.js'
import { CacheModule } from '../cache/cache.module.js'
import { DatabaseModule } from '../database/database.module.js'
import { IdempotencyModule } from '../idempotency/idempotency.module.js'
import { ProjectController } from './project.controller.js'
import { ProjectRepository } from './project.repository.js'
import { ProjectService } from './project.service.js'
import { ProjectMemberRepository } from './project-member.repository.js'

@Module({
  imports: [DatabaseModule, ActivityModule, CacheModule, IdempotencyModule],
  controllers: [ProjectController],
  providers: [ProjectRepository, ProjectMemberRepository, ProjectService, RateLimitGuard],
  exports: [ProjectService],
})
export class ProjectModule {}
