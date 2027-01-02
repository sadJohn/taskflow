import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import type { ProjectRole } from '@repo/shared'
import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export interface ProjectMemberRow {
  projectId: string
  userId: string
  email: string
  name: string
  image: string | null
  role: ProjectRole
  joinedAt: Date
}

export interface ProjectUserRow {
  id: string
  name: string
  email: string
  image: string | null
}

@Injectable()
export class ProjectMemberRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async listByProject(projectId: string): Promise<ProjectMemberRow[]> {
    return this.db
      .select({
        projectId: schema.projectMember.projectId,
        userId: schema.projectMember.userId,
        email: schema.user.email,
        name: schema.user.name,
        image: schema.user.image,
        role: schema.projectMember.role,
        joinedAt: schema.projectMember.joinedAt,
      })
      .from(schema.projectMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.projectMember.userId))
      .where(eq(schema.projectMember.projectId, projectId))
      .orderBy(asc(schema.projectMember.joinedAt), asc(schema.projectMember.userId))
  }

  async listUserIdsByProject(projectId: string): Promise<string[]> {
    const rows = await this.db
      .select({ userId: schema.projectMember.userId })
      .from(schema.projectMember)
      .where(eq(schema.projectMember.projectId, projectId))
    return rows.map((row) => row.userId)
  }

  async findUserByEmail(
    email: string,
    executor: DbExecutor = this.db,
  ): Promise<ProjectUserRow | null> {
    const [row] = await executor
      .select({
        id: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
        image: schema.user.image,
      })
      .from(schema.user)
      .where(eq(schema.user.email, email))
      .limit(1)
    return row ?? null
  }

  async addMember(
    projectId: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<{ projectId: string; userId: string; role: ProjectRole; joinedAt: Date } | null> {
    // 复合主键冲突时静默跳过，天然防止并发重复添加
    const [row] = await executor
      .insert(schema.projectMember)
      .values({ projectId, userId, role: 'member' })
      .onConflictDoNothing()
      .returning({
        projectId: schema.projectMember.projectId,
        userId: schema.projectMember.userId,
        role: schema.projectMember.role,
        joinedAt: schema.projectMember.joinedAt,
      })
    return row ?? null
  }

  async removeMember(projectId: string, userId: string, executor?: DbExecutor): Promise<boolean> {
    const removeInTx = async (tx: DbExecutor): Promise<boolean> => {
      // 全局锁序：project（调用方已锁）→ task → project_member；先锁任务行再删成员行，与组织清理保持一致
      await tx
        .select({ id: schema.task.id })
        .from(schema.task)
        .where(eq(schema.task.projectId, projectId))
        .orderBy(asc(schema.task.projectId), asc(schema.task.id))
        .for('update')
      const deleted = await tx
        .delete(schema.projectMember)
        .where(
          and(
            eq(schema.projectMember.projectId, projectId),
            eq(schema.projectMember.userId, userId),
          ),
        )
        .returning({ userId: schema.projectMember.userId })
      if (deleted.length === 0) return false
      // 移出成员时同步取消其在本项目任务中的负责人，同一事务内保证一致性
      await tx
        .update(schema.task)
        .set({ assigneeId: null, updatedAt: new Date() })
        .where(and(eq(schema.task.projectId, projectId), eq(schema.task.assigneeId, userId)))
      return true
    }
    if (executor) {
      return removeInTx(executor)
    }
    return this.db.transaction(removeInTx)
  }

  async findMemberRole(
    projectId: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<ProjectRole | null> {
    const [row] = await executor
      .select({ role: schema.projectMember.role })
      .from(schema.projectMember)
      .where(
        and(eq(schema.projectMember.projectId, projectId), eq(schema.projectMember.userId, userId)),
      )
      .limit(1)
    return row?.role ?? null
  }

  async transferOwnership(
    projectId: string,
    fromUserId: string,
    toUserId: string,
    executor: DbExecutor,
  ): Promise<void> {
    // 先降级旧 owner 再提升新 owner，保证任一时刻只有一个 owner
    await executor
      .update(schema.projectMember)
      .set({ role: 'member' })
      .where(
        and(
          eq(schema.projectMember.projectId, projectId),
          eq(schema.projectMember.userId, fromUserId),
          eq(schema.projectMember.role, 'owner'),
        ),
      )
    await executor
      .update(schema.projectMember)
      .set({ role: 'owner' })
      .where(
        and(
          eq(schema.projectMember.projectId, projectId),
          eq(schema.projectMember.userId, toUserId),
        ),
      )
  }

  /** 单条 SQL 查出与用户同项目的其他成员（去重、排除本人），用于在线状态 watcher 计算 */
  async listCoMemberUserIds(userId: string): Promise<string[]> {
    const userProjectIds = this.db
      .select({ projectId: schema.projectMember.projectId })
      .from(schema.projectMember)
      .where(eq(schema.projectMember.userId, userId))
    const rows = await this.db
      .selectDistinct({ userId: schema.projectMember.userId })
      .from(schema.projectMember)
      .where(
        and(
          ne(schema.projectMember.userId, userId),
          inArray(schema.projectMember.projectId, userProjectIds),
        ),
      )
    return rows.map((row) => row.userId)
  }
}
