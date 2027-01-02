import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type { DbExecutor } from '@repo/db'
import type { NotificationJobPayload } from '@repo/shared'
import { NotificationOutboxService } from './outbox/notification-outbox.service.js'

/**
 * 所有权变更与成员变更类业务通知的统一入口。
 * 业务事务内通过 stage 将事件写入 notification_outbox，事务提交后 publish 即时投递；
 * 投递失败由 outbox-relay 定时补偿，避免成员/所有权历史事件丢失。
 */
@Injectable()
export class OwnershipNotifier {
  constructor(private readonly outbox: NotificationOutboxService) {}

  /** 项目所有权转让：通知新 owner。 */
  stageProjectOwnershipTransferred(
    executor: DbExecutor,
    recipientId: string,
    projectId: string,
    projectTitle: string,
    actorId: string,
  ): Promise<string> {
    return this.stage(executor, recipientId, 'project_ownership_transferred', projectId, {
      projectTitle,
      actorId,
    })
  }

  /** 组织所有权转让：通知新 owner。 */
  stageOrganizationOwnershipTransferred(
    executor: DbExecutor,
    recipientId: string,
    orgId: string,
    organizationName: string,
    actorId: string,
  ): Promise<string> {
    return this.stage(executor, recipientId, 'organization_ownership_transferred', orgId, {
      organizationName,
      actorId,
    })
  }

  /** 成员加入组织（邀请被接受）：通知组织 owner。 */
  stageOrganizationMemberJoined(
    executor: DbExecutor,
    recipientId: string,
    orgId: string,
    organizationName: string,
    actorId: string,
  ): Promise<string> {
    return this.stage(executor, recipientId, 'organization_member_joined', orgId, {
      organizationName,
      actorId,
    })
  }

  /** 成员退出组织：通知组织 owner。 */
  stageOrganizationMemberLeft(
    executor: DbExecutor,
    recipientId: string,
    orgId: string,
    organizationName: string,
    actorId: string,
  ): Promise<string> {
    return this.stage(executor, recipientId, 'organization_member_left', orgId, {
      organizationName,
      actorId,
    })
  }

  /** 成员被移出组织：通知被移除者（含名下被清空负责人的任务数）。 */
  stageOrganizationMemberRemoved(
    executor: DbExecutor,
    recipientId: string,
    orgId: string,
    organizationName: string,
    unassignedCount: number,
  ): Promise<string> {
    return this.stage(executor, recipientId, 'organization_member_removed', orgId, {
      organizationName,
      unassignedCount,
    })
  }

  /** 被添加为项目成员：通知新成员。 */
  stageProjectMemberAdded(
    executor: DbExecutor,
    recipientId: string,
    projectId: string,
    projectTitle: string,
    actorId: string,
  ): Promise<string> {
    return this.stage(executor, recipientId, 'project_member_added', projectId, {
      projectTitle,
      actorId,
    })
  }

  /** 被移出项目成员：通知被移除者。 */
  stageProjectMemberRemoved(
    executor: DbExecutor,
    recipientId: string,
    projectId: string,
    projectTitle: string,
    actorId: string,
  ): Promise<string> {
    return this.stage(executor, recipientId, 'project_member_removed', projectId, {
      projectTitle,
      actorId,
    })
  }

  /** 事务提交后的即时发布尝试；失败仅告警，由 outbox-relay 补偿 */
  async publish(ids: string[]): Promise<void> {
    await this.outbox.publish(ids)
  }

  private stage(
    executor: DbExecutor,
    recipientId: string,
    type: NotificationJobPayload['type'],
    entityId: string,
    data: NotificationJobPayload['data'],
  ): Promise<string> {
    // 事件 id 在事务内生成并随 Outbox 行持久化，即时发布与 relay 补发共享同一幂等键
    return this.outbox.stage(executor, {
      recipientId,
      type,
      taskId: null,
      dedupeKey: `${type}:${entityId}:${randomUUID()}`,
      data,
    })
  }
}
