import { Module } from '@nestjs/common'
import { DatabaseModule } from '../database/database.module.js'
import { ActivityRepository } from './activity.repository.js'

@Module({
  imports: [DatabaseModule],
  providers: [ActivityRepository],
  exports: [ActivityRepository],
})
export class ActivityModule {}
