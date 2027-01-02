import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import { and, asc, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export interface MeProfileRow {
  id: string
  email: string
  name: string
  image: string | null
  hasPassword: boolean
}

export interface MeUserRow {
  id: string
  email: string
  name: string
  image: string | null
}

@Injectable()
export class MeRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async findProfileById(userId: string): Promise<MeProfileRow | null> {
    const [userRow] = await this.db
      .select({
        id: schema.user.id,
        email: schema.user.email,
        name: schema.user.name,
        image: schema.user.image,
      })
      .from(schema.user)
      .where(eq(schema.user.id, userId))
      .limit(1)
    if (!userRow) return null

    const [accountRow] = await this.db
      .select({ id: schema.account.id })
      .from(schema.account)
      .where(
        and(
          eq(schema.account.userId, userId),
          eq(schema.account.providerId, 'credential'),
          isNotNull(schema.account.password),
        ),
      )
      .limit(1)
    return { ...userRow, hasPassword: accountRow !== undefined }
  }

  async findById(userId: string): Promise<MeUserRow | null> {
    const [row] = await this.db
      .select({
        id: schema.user.id,
        email: schema.user.email,
        name: schema.user.name,
        image: schema.user.image,
      })
      .from(schema.user)
      .where(eq(schema.user.id, userId))
      .limit(1)
    return row ?? null
  }

  async updateName(userId: string, name: string): Promise<boolean> {
    const rows = await this.db
      .update(schema.user)
      .set({ name })
      .where(eq(schema.user.id, userId))
      .returning({ id: schema.user.id })
    return rows.length > 0
  }

  async updateImage(userId: string, image: string | null): Promise<boolean> {
    const rows = await this.db
      .update(schema.user)
      .set({ image })
      .where(eq(schema.user.id, userId))
      .returning({ id: schema.user.id })
    return rows.length > 0
  }

  async listUsersByIds(userIds: string[]): Promise<MeUserRow[]> {
    if (userIds.length === 0) return []
    return this.db
      .select({
        id: schema.user.id,
        email: schema.user.email,
        name: schema.user.name,
        image: schema.user.image,
      })
      .from(schema.user)
      .where(inArray(schema.user.id, userIds))
  }

  async listCoMemberIds(userId: string, executor: DbExecutor = this.db): Promise<string[]> {
    const userProjectIds = this.db
      .select({ projectId: schema.projectMember.projectId })
      .from(schema.projectMember)
      .where(eq(schema.projectMember.userId, userId))
    const rows = await executor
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

  async isOrganizationOwner(userId: string, executor: DbExecutor = this.db): Promise<boolean> {
    const [row] = await executor
      .select({ userId: schema.organizationMember.userId })
      .from(schema.organizationMember)
      .where(
        and(
          eq(schema.organizationMember.userId, userId),
          eq(schema.organizationMember.role, 'owner'),
        ),
      )
      .limit(1)
    return row !== undefined
  }

  async ownsOrganizationProject(userId: string, executor: DbExecutor = this.db): Promise<boolean> {
    const [row] = await executor
      .select({ id: schema.project.id })
      .from(schema.project)
      .where(and(eq(schema.project.ownerId, userId), isNotNull(schema.project.orgId)))
      .limit(1)
    return row !== undefined
  }

  /**
   * 注销事务内锁定与归属校验相关的行，串行化并发转让/移除。
   * 全局锁序：organization（按 id 排序）→ project（按 id 排序）；项目侧事务不获取 organization 锁，故无环。
   */
  async lockOwnershipRowsForUser(userId: string, executor: DbExecutor): Promise<void> {
    const userOrgIds = this.db
      .select({ orgId: schema.organizationMember.orgId })
      .from(schema.organizationMember)
      .where(eq(schema.organizationMember.userId, userId))

    await executor
      .select({ id: schema.organization.id })
      .from(schema.organization)
      .where(inArray(schema.organization.id, userOrgIds))
      .orderBy(asc(schema.organization.id))
      .for('update')

    // 项目行使用 FOR NO KEY UPDATE：与项目所有权转让/移除成员互斥，且不阻塞任务写入 activity 的 FK KEY SHARE 锁
    await executor
      .select({ id: schema.project.id })
      .from(schema.project)
      .where(
        and(
          isNotNull(schema.project.orgId),
          or(eq(schema.project.ownerId, userId), inArray(schema.project.orgId, userOrgIds)),
        ),
      )
      .orderBy(asc(schema.project.id))
      .for('no key update')
  }

  /**
   * 清理用户个人任务（project_id 为空）：数据库 CHECK 约束要求个人任务必须有创建者，
   * 必须先于删除用户执行，否则删除用户会因置空 user_id 违反约束而失败。
   * 任务下的评论、附件等由外键级联清理。
   */
  async deletePersonalTasks(userId: string, executor: DbExecutor = this.db): Promise<void> {
    await executor
      .delete(schema.task)
      .where(and(isNull(schema.task.projectId), eq(schema.task.userId, userId)))
  }

  async deleteById(userId: string, executor: DbExecutor = this.db): Promise<boolean> {
    const rows = await executor
      .delete(schema.user)
      .where(eq(schema.user.id, userId))
      .returning({ id: schema.user.id })
    return rows.length > 0
  }
}
