import { Module } from '@nestjs/common'
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js'
import { CacheModule } from '../cache/cache.module.js'
import { DatabaseModule } from '../database/database.module.js'
import { MeController } from './me.controller.js'
import { MeRepository } from './me.repository.js'
import { MeService } from './me.service.js'

@Module({
  imports: [DatabaseModule, CacheModule],
  controllers: [MeController],
  providers: [MeRepository, MeService, RateLimitGuard],
})
export class MeModule {}
