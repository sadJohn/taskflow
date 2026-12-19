import { Module } from '@nestjs/common'
import { ActivityModule } from '../activities/activity.module.js'
import { DatabaseModule } from '../database/database.module.js'
import { ProjectController } from './project.controller.js'
import { ProjectRepository } from './project.repository.js'
import { ProjectService } from './project.service.js'
import { ProjectMemberRepository } from './project-member.repository.js'

@Module({
  imports: [DatabaseModule, ActivityModule],
  controllers: [ProjectController],
  providers: [ProjectRepository, ProjectMemberRepository, ProjectService],
  exports: [ProjectService],
})
export class ProjectModule {}
