import { Module } from '@nestjs/common'
import { CacheModule } from '../cache/cache.module.js'
import { DatabaseModule } from '../database/database.module.js'
import { MeController } from './me.controller.js'
import { MeRepository } from './me.repository.js'
import { MeService } from './me.service.js'
import { UsersController } from './users.controller.js'

@Module({
  imports: [DatabaseModule, CacheModule],
  controllers: [MeController, UsersController],
  providers: [MeRepository, MeService],
})
export class MeModule {}
