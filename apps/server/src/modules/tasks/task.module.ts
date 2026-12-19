import { Module } from '@nestjs/common'
import { DatabaseModule } from '../database/database.module.js'
import { ProjectModule } from '../projects/project.module.js'
import { TaskController } from './task.controller.js'
import { TaskRepository } from './task.repository.js'
import { TaskService } from './task.service.js'

@Module({
  imports: [DatabaseModule, ProjectModule],
  controllers: [TaskController],
  providers: [TaskRepository, TaskService],
})
export class TaskModule {}
