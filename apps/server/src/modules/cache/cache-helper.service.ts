import { Injectable, Logger } from '@nestjs/common'
import { DashboardCacheService } from './dashboard-cache.service.js'
import { TaskCacheService } from './task-cache.service.js'

/**
 * 统一失效用户的任务与仪表盘缓存。
 *
 * organization / project 等业务服务共用此逻辑：并发失效两类缓存，
 * 失败仅记录告警，不阻断主业务流程。
 */
@Injectable()
export class CacheHelperService {
  private readonly logger = new Logger(CacheHelperService.name)

  constructor(
    private readonly taskCache: TaskCacheService,
    private readonly dashboardCache: DashboardCacheService,
  ) {}

  async invalidateUsers(userIds: string[]): Promise<void> {
    try {
      await Promise.all([
        this.taskCache.invalidateUsers(userIds),
        this.dashboardCache.invalidateUsers(userIds),
      ])
    } catch (error) {
      this.logger.warn(
        { userIds, err: error instanceof Error ? error : new Error(String(error)) },
        '任务与仪表盘缓存失效失败',
      )
    }
  }
}
