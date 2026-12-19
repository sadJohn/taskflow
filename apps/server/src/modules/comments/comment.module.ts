import { Module } from '@nestjs/common'
import { ActivityModule } from '../activities/activity.module.js'
import { DatabaseModule } from '../database/database.module.js'
import { TaskModule } from '../tasks/task.module.js'
import { CommentController } from './comment.controller.js'
import { CommentRepository } from './comment.repository.js'
import { CommentService } from './comment.service.js'

@Module({
  imports: [DatabaseModule, TaskModule, ActivityModule],
  controllers: [CommentController],
  providers: [CommentRepository, CommentService],
})
export class CommentModule {}
