import { Module } from '@nestjs/common'
import { ActivityModule } from '../activities/activity.module.js'
import { CacheModule } from '../cache/cache.module.js'
import { DatabaseModule } from '../database/database.module.js'
import { IdempotencyModule } from '../idempotency/idempotency.module.js'
import { NotificationsModule } from '../notifications/notifications.module.js'
import { OrganizationModule } from '../organizations/organization.module.js'
import { ProjectController } from './project.controller.js'
import { ProjectRepository } from './project.repository.js'
import { ProjectService } from './project.service.js'
import { ProjectMemberRepository } from './project-member.repository.js'

@Module({
  imports: [
    DatabaseModule,
    ActivityModule,
    CacheModule,
    IdempotencyModule,
    NotificationsModule,
    OrganizationModule,
  ],
  controllers: [ProjectController],
  providers: [ProjectRepository, ProjectMemberRepository, ProjectService],
  exports: [ProjectService, ProjectMemberRepository],
})
export class ProjectModule {}
