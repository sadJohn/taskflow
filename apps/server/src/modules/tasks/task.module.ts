import { Module } from '@nestjs/common'
import { ActivityModule } from '../activities/activity.module.js'
import { CacheModule } from '../cache/cache.module.js'
import { DatabaseModule } from '../database/database.module.js'
import { IdempotencyModule } from '../idempotency/idempotency.module.js'
import { ProjectModule } from '../projects/project.module.js'
import { TaskController } from './task.controller.js'
import { TaskRepository } from './task.repository.js'
import { TaskService } from './task.service.js'
import { TaskAttachmentController } from './task-attachment.controller.js'
import { TaskAttachmentRepository } from './task-attachment.repository.js'
import { TaskAttachmentService } from './task-attachment.service.js'
import { TaskImageController } from './task-image.controller.js'
import { TaskImageService } from './task-image.service.js'

@Module({
  imports: [DatabaseModule, ProjectModule, ActivityModule, CacheModule, IdempotencyModule],
  controllers: [TaskController, TaskImageController, TaskAttachmentController],
  providers: [
    TaskRepository,
    TaskService,
    TaskImageService,
    TaskAttachmentRepository,
    TaskAttachmentService,
  ],
  exports: [TaskService],
})
export class TaskModule {}
