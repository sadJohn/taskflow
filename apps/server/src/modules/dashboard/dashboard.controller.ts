import { Controller, Get, UseGuards } from '@nestjs/common'
import {
  type DashboardProjects,
  type DashboardSummaryQuery,
  type DashboardSummaryResponse,
  type DashboardTrendQuery,
  type DashboardTrendResponse,
  type DashboardUpcomingResponse,
  type DeepReadonly,
  dashboardSummaryQuerySchema,
  dashboardTrendQuerySchema,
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

  @Get('summary')
  async getSummary(
    @CurrentUser() user: SessionUser,
    @ZodQuery(dashboardSummaryQuerySchema) query: DashboardSummaryQuery,
  ): Promise<DeepReadonly<DashboardSummaryResponse>> {
    return this.dashboardService.getSummary(user.id, query)
  }

  @Get('trends')
  async getTrends(
    @CurrentUser() user: SessionUser,
    @ZodQuery(dashboardTrendQuerySchema) query: DashboardTrendQuery,
  ): Promise<DeepReadonly<DashboardTrendResponse>> {
    return this.dashboardService.getTrends(user.id, query)
  }

  @Get('projects')
  async getProjects(@CurrentUser() user: SessionUser): Promise<DeepReadonly<DashboardProjects>> {
    return this.dashboardService.getProjects(user.id)
  }

  @Get('upcoming')
  async getUpcoming(
    @CurrentUser() user: SessionUser,
  ): Promise<DeepReadonly<DashboardUpcomingResponse>> {
    return this.dashboardService.getUpcoming(user.id)
  }
}
