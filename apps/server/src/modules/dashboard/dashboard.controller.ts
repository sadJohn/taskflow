import { Controller, Get, UseGuards } from '@nestjs/common'
import {
  type DashboardOverview,
  type DashboardQuery,
  type DeepReadonly,
  dashboardQuerySchema,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { ZodQuery } from '../../common/decorators/zod-param.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import type { SessionUser } from '../auth/auth.service.js'
import { DashboardService } from './dashboard.service.js'

@Controller('dashboard')
@UseGuards(AuthGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get()
  async getOverview(
    @CurrentUser() user: SessionUser,
    @ZodQuery(dashboardQuerySchema) query: DashboardQuery,
  ): Promise<DeepReadonly<DashboardOverview>> {
    return this.dashboardService.getOverview(user.id, query)
  }
}
