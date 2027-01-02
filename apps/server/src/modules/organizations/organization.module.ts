import { Module } from '@nestjs/common'
import { CacheModule } from '../cache/cache.module.js'
import { DatabaseModule } from '../database/database.module.js'
import { NotificationsModule } from '../notifications/notifications.module.js'
import { OrganizationController } from './organization.controller.js'
import { OrganizationRepository } from './organization.repository.js'
import { OrganizationService } from './organization.service.js'
import { OrganizationInvitationRepository } from './organization-invitation.repository.js'
import { OrganizationMemberRepository } from './organization-member.repository.js'

@Module({
  imports: [DatabaseModule, CacheModule, NotificationsModule],
  controllers: [OrganizationController],
  providers: [
    OrganizationRepository,
    OrganizationMemberRepository,
    OrganizationInvitationRepository,
    OrganizationService,
  ],
  exports: [OrganizationService],
})
export class OrganizationModule {}
