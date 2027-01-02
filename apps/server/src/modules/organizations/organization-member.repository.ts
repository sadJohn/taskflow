import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import type { OrganizationRole } from '@repo/shared'
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export interface OrganizationMemberRow {
  orgId: string
  userId: string
  email: string
  name: string
  image: string | null
  role: OrganizationRole
  joinedAt: Date
}

export type OrganizationMemberRemoval =
  | {
      status: 'removed'
      affectedUserIds: string[]
      /** 被移除者名下被置空负责人的任务数，用于触发移除通知 */
      unassignedTaskCount: number
    }
  | { status: 'owns_projects' }

@Injectable()
export class OrganizationMemberRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async listByOrg(orgId: string): Promise<OrganizationMemberRow[]> {
    return this.db
      .select({
        orgId: schema.organizationMember.orgId,
        userId: schema.organizationMember.userId,
        email: schema.user.email,
        name: schema.user.name,
        image: schema.user.image,
        role: schema.organizationMember.role,
        joinedAt: schema.organizationMember.joinedAt,
      })
      .from(schema.organizationMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.organizationMember.userId))
      .where(eq(schema.organizationMember.orgId, orgId))
      .orderBy(asc(schema.organizationMember.joinedAt), asc(schema.organizationMember.userId))
  }

  async findRole(
    orgId: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<OrganizationRole | null> {
    const [row] = await executor
      .select({ role: schema.organizationMember.role })
      .from(schema.organizationMember)
      .where(
        and(
          eq(schema.organizationMember.orgId, orgId),
          eq(schema.organizationMember.userId, userId),
        ),
      )
      .limit(1)
    return row?.role ?? null
  }

  async findOwnerUserId(orgId: string, executor: DbExecutor = this.db): Promise<string | null> {
    const [row] = await executor
      .select({ userId: schema.organizationMember.userId })
      .from(schema.organizationMember)
      .where(
        and(
          eq(schema.organizationMember.orgId, orgId),
          eq(schema.organizationMember.role, 'owner'),
        ),
      )
      .limit(1)
    return row?.userId ?? null
  }

  async addMember(
    orgId: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<{ joinedAt: Date } | null> {
    // 复合主键冲突时静默跳过，天然防止并发重复加入
    const [row] = await executor
      .insert(schema.organizationMember)
      .values({ orgId, userId, role: 'member' })
      .onConflictDoNothing()
      .returning({ joinedAt: schema.organizationMember.joinedAt })
    return row ?? null
  }

  async removeMember(
    orgId: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<boolean> {
    const rows = await executor
      .delete(schema.organizationMember)
      .where(
        and(
          eq(schema.organizationMember.orgId, orgId),
          eq(schema.organizationMember.userId, userId),
          // 兜底不允许删除 owner 行，保证组织始终保留唯一 owner
          ne(schema.organizationMember.role, 'owner'),
        ),
      )
      .returning({ userId: schema.organizationMember.userId })
    return rows.length > 0
  }

  async transferOwnership(
    orgId: string,
    fromUserId: string,
    toUserId: string,
    executor: DbExecutor,
  ): Promise<void> {
    // 先降级旧 owner 再提升新 owner，避免触发「每组织仅一个 owner」部分唯一索引
    await executor
      .update(schema.organizationMember)
      .set({ role: 'member' })
      .where(
        and(
          eq(schema.organizationMember.orgId, orgId),
          eq(schema.organizationMember.userId, fromUserId),
          eq(schema.organizationMember.role, 'owner'),
        ),
      )
    await executor
      .update(schema.organizationMember)
      .set({ role: 'owner' })
      .where(
        and(
          eq(schema.organizationMember.orgId, orgId),
          eq(schema.organizationMember.userId, toUserId),
        ),
      )
  }

  async countOwnedProjects(
    orgId: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<number> {
    const [row] = await executor
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.project)
      .where(and(eq(schema.project.orgId, orgId), eq(schema.project.ownerId, userId)))
    return Number(row?.total ?? 0)
  }

  /**
   * 将用户移出组织，并清理其在组织内项目中的成员行与任务负责人。
   * 调用方事务需先持有 organization 行锁；本方法按全局锁序继续锁定 project → task → project_member → organization_member。
   * 返回需要失效缓存的用户 id：被移除者本人与受影响项目中的其余成员。
   * 若锁内复核发现成员已拥有组织项目（如并发转让抢先提交），返回 owns_projects 且不做任何修改。
   */
  async removeMemberWithProjectCleanup(
    orgId: string,
    userId: string,
    executor: DbExecutor,
  ): Promise<OrganizationMemberRemoval> {
    // 按 id 顺序以 FOR NO KEY UPDATE 锁定组织下全部项目行，与项目所有权转让/移除成员事务串行化，
    // 同时不阻塞并发任务写入 activity 对 project 的 FK KEY SHARE 锁（避免与任务事务交叉死锁）
    await executor
      .select({ id: schema.project.id })
      .from(schema.project)
      .where(eq(schema.project.orgId, orgId))
      .orderBy(asc(schema.project.id))
      .for('no key update')

    // 锁内复核项目所有权，避免「移除成员」与「项目转让给该成员」交错导致项目无 owner
    if ((await this.countOwnedProjects(orgId, userId, executor)) > 0) {
      return { status: 'owns_projects' }
    }

    const projectRows = await executor
      .selectDistinct({ projectId: schema.projectMember.projectId })
      .from(schema.projectMember)
      .innerJoin(schema.project, eq(schema.project.id, schema.projectMember.projectId))
      .where(and(eq(schema.project.orgId, orgId), eq(schema.projectMember.userId, userId)))
    const projectIds = projectRows.map((row) => row.projectId)

    let remainingUserIds: string[] = []
    let unassignedTaskCount = 0
    if (projectIds.length > 0) {
      // 先按 project_id, id 排序锁定项目任务行，与任务分配/更新事务串行化；否则分配事务可能基于删除前快照通过成员校验后写入负责人
      await executor
        .select({ id: schema.task.id })
        .from(schema.task)
        .where(inArray(schema.task.projectId, projectIds))
        .orderBy(asc(schema.task.projectId), asc(schema.task.id))
        .for('update')

      const unassignedRows = await executor
        .update(schema.task)
        .set({ assigneeId: null, updatedAt: new Date() })
        .where(and(inArray(schema.task.projectId, projectIds), eq(schema.task.assigneeId, userId)))
        .returning({ id: schema.task.id })
      unassignedTaskCount = unassignedRows.length

      const remainingRows = await executor
        .selectDistinct({ userId: schema.projectMember.userId })
        .from(schema.projectMember)
        .where(
          and(
            inArray(schema.projectMember.projectId, projectIds),
            ne(schema.projectMember.userId, userId),
          ),
        )
      remainingUserIds = remainingRows.map((row) => row.userId)

      await executor
        .delete(schema.projectMember)
        .where(
          and(
            inArray(schema.projectMember.projectId, projectIds),
            eq(schema.projectMember.userId, userId),
          ),
        )
    }

    // 兜底禁止删除 owner 行：调用方已在 organization 行锁内校验目标非 owner
    await executor
      .delete(schema.organizationMember)
      .where(
        and(
          eq(schema.organizationMember.orgId, orgId),
          eq(schema.organizationMember.userId, userId),
          ne(schema.organizationMember.role, 'owner'),
        ),
      )

    return {
      status: 'removed',
      affectedUserIds: [...new Set([userId, ...remainingUserIds])],
      unassignedTaskCount,
    }
  }
}
