import { fileURLToPath } from 'node:url'
import { HttpStatus } from '@nestjs/common'
import { createDatabase, schema } from '@repo/db'
import {
  createProjectSchema,
  createTaskSchema,
  dashboardSummaryQuerySchema,
  ErrorCode,
  MessageKey,
  projectListQuerySchema,
  taskListQuerySchema,
} from '@repo/shared'
import { and, eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { BusinessException } from '../../src/common/exceptions/business.exception.js'
import { ActivityRepository } from '../../src/modules/activities/activity.repository.js'
import { CacheService } from '../../src/modules/cache/cache.service.js'
import { CacheHelperService } from '../../src/modules/cache/cache-helper.service.js'
import { SingleflightService } from '../../src/modules/cache/singleflight.service.js'
import { TaskCacheService } from '../../src/modules/cache/task-cache.service.js'
import { DashboardRepository } from '../../src/modules/dashboard/dashboard.repository.js'
import { DashboardService } from '../../src/modules/dashboard/dashboard.service.js'
import { DatabaseTransactionService } from '../../src/modules/database/database-transaction.service.js'
import { IdempotencyRepository } from '../../src/modules/idempotency/idempotency.repository.js'
import { IdempotencyService } from '../../src/modules/idempotency/idempotency.service.js'
import type { NotificationOutboxService } from '../../src/modules/notifications/outbox/notification-outbox.service.js'
import { OrganizationRepository } from '../../src/modules/organizations/organization.repository.js'
import { OrganizationService } from '../../src/modules/organizations/organization.service.js'
import { OrganizationInvitationRepository } from '../../src/modules/organizations/organization-invitation.repository.js'
import { OrganizationMemberRepository } from '../../src/modules/organizations/organization-member.repository.js'
import { ProjectRepository } from '../../src/modules/projects/project.repository.js'
import { ProjectService } from '../../src/modules/projects/project.service.js'
import { ProjectMemberRepository } from '../../src/modules/projects/project-member.repository.js'
import type { RedisService } from '../../src/modules/redis/redis.service.js'
import { TaskRepository } from '../../src/modules/tasks/task.repository.js'
import { TaskService } from '../../src/modules/tasks/task.service.js'
import { TaskAttachmentRepository } from '../../src/modules/tasks/task-attachment.repository.js'
import { createOwnershipNotifier } from '../helpers/ownership-notifier-stub.js'
import { storageStub } from '../helpers/storage-stub.js'
import {
  createDashboardCacheStub,
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('org_gate')
const { db, pool } = createDatabase(databaseUrl)
const transactions = new DatabaseTransactionService(db)
const disabledTaskCache = new TaskCacheService(
  new CacheService(
    { enabled: false, getClient: () => null } as unknown as RedisService,
    new SingleflightService(),
  ),
)
const idempotencyService = new IdempotencyService(new IdempotencyRepository(db), transactions)
const organizations = new OrganizationService(
  new OrganizationRepository(db),
  new OrganizationMemberRepository(db),
  transactions,
  new CacheHelperService(disabledTaskCache, createDashboardCacheStub()),
  storageStub,
  new OrganizationInvitationRepository(db),
  createOwnershipNotifier(db),
)
const activityRepository = new ActivityRepository(db)
const projectService = new ProjectService(
  new ProjectRepository(db),
  new ProjectMemberRepository(db),
  activityRepository,
  new CacheHelperService(disabledTaskCache, createDashboardCacheStub()),
  transactions,
  idempotencyService,
  storageStub,
  organizations,
  createOwnershipNotifier(db),
)
const outbox = {
  stage: async () => 'outbox-id',
  publish: async () => undefined,
} as unknown as NotificationOutboxService
const taskService = new TaskService(
  new TaskRepository(db),
  projectService,
  activityRepository,
  disabledTaskCache,
  createDashboardCacheStub(),
  transactions,
  idempotencyService,
  outbox,
  new TaskAttachmentRepository(db),
  storageStub,
)
const dashboardService = new DashboardService(
  new DashboardRepository(db),
  createDashboardCacheStub(),
)

async function seedOrganization(): Promise<string> {
  const organization = await organizations.create('u1', { name: '测试组织' })
  return organization.id
}

async function addOrgMember(orgId: string, userId: string): Promise<void> {
  await db.insert(schema.organizationMember).values({ orgId, userId, role: 'member' })
}

async function listProjectIds(userId: string, query: Record<string, unknown> = {}) {
  const result = await projectService.list(userId, projectListQuerySchema.parse(query))
  return result.items.map((item) => item.id)
}

async function dashboardTotals(userId: string) {
  const summary = await dashboardService.getSummary(userId, dashboardSummaryQuerySchema.parse({}))
  const projects = await dashboardService.getProjects(userId)
  return {
    totalTasks: summary.summary.totalTasks,
    projectTotal: projects.total,
    top: projects.top.map((item) => item.projectId),
  }
}

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "organization_invitation", "organization_member", "organization", "idempotency_key", "activity", "comment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
    { id: 'u3', name: 'User 3', email: 'u3@example.com' },
    { id: 'u4', name: 'User 4', email: 'u4@example.com' },
  ])
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('组织门禁贯穿项目/任务/仪表盘', () => {
  it('非项目成员的组织成员看不到项目与任务；项目成员可见；被移出组织但残留 project_member 行仍不可见', async () => {
    const orgId = await seedOrganization()
    await addOrgMember(orgId, 'u2')
    await addOrgMember(orgId, 'u4')
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '组织项目', orgId }),
    )
    expect(project.orgId).toBe(orgId)
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    const task = await taskService.create(
      'u1',
      createTaskSchema.parse({ title: '组织任务', projectId: project.id }),
    )

    // u2：组织成员 + 项目成员，可看项目、任务与仪表盘统计
    expect(await listProjectIds('u2')).toEqual([project.id])
    await expect(projectService.get('u2', project.id)).resolves.toMatchObject({
      id: project.id,
      orgId,
      role: 'member',
    })
    const u2Tasks = await taskService.list('u2', taskListQuerySchema.parse({}))
    expect(u2Tasks.items.map((item) => item.id)).toEqual([task.id])
    await expect(taskService.get('u2', task.id)).resolves.toMatchObject({ id: task.id })
    expect(await dashboardTotals('u2')).toEqual({
      totalTasks: 1,
      projectTotal: 1,
      top: [project.id],
    })

    // u3：非组织成员，项目与任务均不可见，仪表盘为 0
    await expect(projectService.get('u3', project.id)).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(await listProjectIds('u3')).toEqual([])
    expect((await taskService.list('u3', taskListQuerySchema.parse({}))).items).toEqual([])
    await expect(taskService.get('u3', task.id)).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
    })
    expect(await dashboardTotals('u3')).toEqual({ totalTasks: 0, projectTotal: 0, top: [] })

    // 手工残留 project_member 行不能绕过组织门禁
    await db
      .insert(schema.projectMember)
      .values({ projectId: project.id, userId: 'u3', role: 'member' })
    await expect(projectService.get('u3', project.id)).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
    })
    expect(await listProjectIds('u3')).toEqual([])
    expect((await taskService.list('u3', taskListQuerySchema.parse({}))).items).toEqual([])
    await expect(taskService.get('u3', task.id)).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
    })
    expect(await dashboardTotals('u3')).toEqual({ totalTasks: 0, projectTotal: 0, top: [] })
    expect(await projectService.isMember(project.id, 'u3')).toBe(false)
    await expect(projectService.assertMember(project.id, 'u3')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
    })

    // u4：组织成员但不是项目成员，同样看不到项目与任务
    expect(await listProjectIds('u4')).toEqual([])
    await expect(projectService.get('u4', project.id)).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
    })
    expect((await taskService.list('u4', taskListQuerySchema.parse({}))).items).toEqual([])
    expect(await dashboardTotals('u4')).toEqual({ totalTasks: 0, projectTotal: 0, top: [] })
  })

  it('组织成员退出/被移除后，其 project_member 行被清、任务负责人置空；项目仍被其余成员可见', async () => {
    const orgId = await seedOrganization()
    await addOrgMember(orgId, 'u2')
    await addOrgMember(orgId, 'u3')
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '组织项目', orgId }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    await projectService.addMember('u1', project.id, { email: 'u3@example.com' })
    const task = await taskService.create(
      'u1',
      createTaskSchema.parse({ title: '组织任务', projectId: project.id, assigneeId: 'u2' }),
    )

    await organizations.removeMember('u1', orgId, 'u2')

    const u2Membership = await db
      .select()
      .from(schema.projectMember)
      .where(
        and(eq(schema.projectMember.projectId, project.id), eq(schema.projectMember.userId, 'u2')),
      )
    expect(u2Membership).toHaveLength(0)
    const [updatedTask] = await db.select().from(schema.task).where(eq(schema.task.id, task.id))
    expect(updatedTask?.assigneeId).toBeNull()
    expect((await taskService.list('u2', taskListQuerySchema.parse({}))).items).toEqual([])
    await expect(projectService.get('u2', project.id)).rejects.toMatchObject({
      messageKey: MessageKey.ProjectNotFound,
    })

    // 其余项目成员仍可见项目与任务
    expect(await listProjectIds('u3')).toEqual([project.id])
    await expect(projectService.get('u3', project.id)).resolves.toMatchObject({
      id: project.id,
      role: 'member',
    })
    const u3Tasks = await taskService.list('u3', taskListQuerySchema.parse({}))
    expect(u3Tasks.items.map((item) => item.id)).toEqual([task.id])

    // 主动退出组织同样清理 project_member 与任务负责人
    await taskService.update('u1', task.id, { assigneeId: 'u3' })
    await organizations.leave('u3', orgId)
    const u3Membership = await db
      .select()
      .from(schema.projectMember)
      .where(
        and(eq(schema.projectMember.projectId, project.id), eq(schema.projectMember.userId, 'u3')),
      )
    expect(u3Membership).toHaveLength(0)
    const [reloadedTask] = await db.select().from(schema.task).where(eq(schema.task.id, task.id))
    expect(reloadedTask?.assigneeId).toBeNull()
    expect((await taskService.list('u3', taskListQuerySchema.parse({}))).items).toEqual([])
    expect(await listProjectIds('u3')).toEqual([])
    // 组织 owner 仍是项目成员，项目保持可见
    expect(await listProjectIds('u1')).toEqual([project.id])
  })

  it('project list 过滤：orgId=personal 只返回个人项目，orgId=<组织> 需组织成员，未传返回全部可见', async () => {
    const orgId = await seedOrganization()
    await addOrgMember(orgId, 'u2')
    const personal = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '个人项目' }),
    )
    const orgProject = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '组织项目', orgId }),
    )
    expect(personal.orgId).toBeNull()
    expect(orgProject.orgId).toBe(orgId)

    expect(await listProjectIds('u1', { orgId: 'personal' })).toEqual([personal.id])
    expect(await listProjectIds('u1', { orgId })).toEqual([orgProject.id])
    expect((await listProjectIds('u1')).sort()).toEqual([personal.id, orgProject.id].sort())

    // 组织成员但不是项目成员：可按组织过滤但看不到他人项目
    expect(await listProjectIds('u2', { orgId })).toEqual([])
    expect(await listProjectIds('u2', { orgId: 'personal' })).toEqual([])
    expect(await listProjectIds('u2')).toEqual([])

    // 非组织成员按组织过滤或创建组织项目均返回 OrganizationNotFound
    await expect(
      projectService.list('u3', projectListQuerySchema.parse({ orgId })),
    ).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    await expect(
      projectService.create('u3', createProjectSchema.parse({ name: '越权项目', orgId })),
    ).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
    })
    expect(await db.select().from(schema.project)).toHaveLength(2)
  })

  it('组织项目添加成员要求目标为组织成员', async () => {
    const orgId = await seedOrganization()
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '组织项目', orgId }),
    )

    await expect(
      projectService.addMember('u1', project.id, { email: 'u2@example.com' }),
    ).rejects.toMatchObject({
      code: ErrorCode.ProjectMemberMustBeOrgMember,
      messageKey: MessageKey.ProjectMemberMustBeOrgMember,
      status: HttpStatus.BAD_REQUEST,
    })
    expect(
      await db
        .select()
        .from(schema.projectMember)
        .where(eq(schema.projectMember.projectId, project.id)),
    ).toHaveLength(1)
  })

  it('转让项目所有权后新 owner 可管理项目、旧 owner 成为普通成员', async () => {
    const orgId = await seedOrganization()
    await addOrgMember(orgId, 'u2')
    await addOrgMember(orgId, 'u3')
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '组织项目', orgId }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })

    // 非 owner 不能转让
    await expect(
      projectService.transferOwnership('u2', project.id, { userId: 'u1' }),
    ).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    // 目标不是项目成员
    await expect(
      projectService.transferOwnership('u1', project.id, { userId: 'u3' }),
    ).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectMemberNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    // 转让给本人幂等
    await expect(
      projectService.transferOwnership('u1', project.id, { userId: 'u1' }),
    ).resolves.toMatchObject({ id: project.id, ownerId: 'u1', role: 'owner' })

    const transferred = await projectService.transferOwnership('u1', project.id, {
      userId: 'u2',
    })
    expect(transferred).toMatchObject({ id: project.id, ownerId: 'u2', role: 'member' })
    const [projectRow] = await db
      .select()
      .from(schema.project)
      .where(eq(schema.project.id, project.id))
    expect(projectRow?.ownerId).toBe('u2')
    const memberRows = await db
      .select()
      .from(schema.projectMember)
      .where(eq(schema.projectMember.projectId, project.id))
    expect(memberRows.find((row) => row.userId === 'u2')?.role).toBe('owner')
    expect(memberRows.find((row) => row.userId === 'u1')?.role).toBe('member')

    // 新 owner 可管理项目与添加组织成员
    await expect(
      projectService.update('u2', project.id, { name: '新名称' }),
    ).resolves.toMatchObject({ name: '新名称', role: 'owner' })
    await expect(
      projectService.addMember('u2', project.id, { email: 'u3@example.com' }),
    ).resolves.toMatchObject({ userId: 'u3' })
    // 旧 owner 成为普通成员，不能再管理项目
    await expect(projectService.update('u1', project.id, { name: 'hack' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    await expect(projectService.remove('u1', project.id)).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
    })
    // 新 owner 可删除项目
    await expect(projectService.remove('u2', project.id)).resolves.toBeUndefined()
    expect(
      await db.select().from(schema.project).where(eq(schema.project.id, project.id)),
    ).toHaveLength(0)
  })

  it('并发转让同一项目仅一次成功，不会出现两个 owner 或覆盖已完成的转让', async () => {
    const orgId = await seedOrganization()
    await addOrgMember(orgId, 'u2')
    await addOrgMember(orgId, 'u3')
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '组织项目', orgId }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    await projectService.addMember('u1', project.id, { email: 'u3@example.com' })

    const results = await Promise.allSettled([
      projectService.transferOwnership('u1', project.id, { userId: 'u2' }),
      projectService.transferOwnership('u1', project.id, { userId: 'u3' }),
    ])
    const fulfilled = results.filter((result) => result.status === 'fulfilled')
    const rejected = results.filter((result) => result.status === 'rejected')
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })

    const [projectRow] = await db
      .select()
      .from(schema.project)
      .where(eq(schema.project.id, project.id))
    const owners = await db
      .select()
      .from(schema.projectMember)
      .where(
        and(eq(schema.projectMember.projectId, project.id), eq(schema.projectMember.role, 'owner')),
      )
    expect(owners).toHaveLength(1)
    expect(owners[0]?.userId).toBe(projectRow?.ownerId)
    const winner = projectRow?.ownerId
    expect(['u2', 'u3']).toContain(winner)
    // 另一个原本的成员仍保留为普通成员
    const loser = winner === 'u2' ? 'u3' : 'u2'
    const loserRow = await db
      .select()
      .from(schema.projectMember)
      .where(
        and(eq(schema.projectMember.projectId, project.id), eq(schema.projectMember.userId, loser)),
      )
    expect(loserRow[0]?.role).toBe('member')
  })

  it('并发转让所有权与移除新 owner 不会让项目归属指向非成员', async () => {
    const orgId = await seedOrganization()
    await addOrgMember(orgId, 'u2')
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '组织项目', orgId }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })

    const results = await Promise.allSettled([
      projectService.transferOwnership('u1', project.id, { userId: 'u2' }),
      projectService.removeMember('u1', project.id, 'u2'),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult
    expect([MessageKey.Forbidden, MessageKey.ProjectMemberNotFound]).toContain(
      rejected.reason.messageKey,
    )

    const [projectRow] = await db
      .select()
      .from(schema.project)
      .where(eq(schema.project.id, project.id))
    const owners = await db
      .select()
      .from(schema.projectMember)
      .where(
        and(eq(schema.projectMember.projectId, project.id), eq(schema.projectMember.role, 'owner')),
      )
    expect(owners).toHaveLength(1)
    expect(owners[0]?.userId).toBe(projectRow?.ownerId)
    // 项目 owner 必须仍是项目成员
    const ownerMembership = await db
      .select()
      .from(schema.projectMember)
      .where(
        and(
          eq(schema.projectMember.projectId, project.id),
          eq(schema.projectMember.userId, projectRow?.ownerId ?? ''),
        ),
      )
    expect(ownerMembership).toHaveLength(1)
  })

  it('组织移除成员与项目转让给该成员并发：项目始终有且仅有一个成为成员的 owner', async () => {
    const orgId = await seedOrganization()
    await addOrgMember(orgId, 'u2')
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '组织项目', orgId }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    await taskService.create(
      'u1',
      createTaskSchema.parse({ title: '组织任务', projectId: project.id, assigneeId: 'u2' }),
    )

    const results = await Promise.allSettled([
      projectService.transferOwnership('u1', project.id, { userId: 'u2' }),
      organizations.removeMember('u1', orgId, 'u2'),
    ])
    const fulfilled = results.filter((result) => result.status === 'fulfilled')
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    )
    // 两个操作不可能同时成功：转让成功后 u2 拥有组织项目，移除必须被拒
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(rejected[0]?.reason).toBeInstanceOf(BusinessException)
    const reason = rejected[0]?.reason as BusinessException
    expect([MessageKey.OrganizationMemberOwnsProjects, MessageKey.ProjectMemberNotFound]).toContain(
      reason.messageKey,
    )

    const [projectRow] = await db
      .select()
      .from(schema.project)
      .where(eq(schema.project.id, project.id))
    const projectMembers = await db
      .select()
      .from(schema.projectMember)
      .where(eq(schema.projectMember.projectId, project.id))
    const projectOwners = projectMembers.filter((row) => row.role === 'owner')
    // 项目 owner_id 必须对应 project_member 的唯一 owner 行
    expect(projectOwners).toHaveLength(1)
    expect(projectOwners[0]?.userId).toBe(projectRow?.ownerId)

    const orgMembers = await db
      .select()
      .from(schema.organizationMember)
      .where(eq(schema.organizationMember.orgId, orgId))
    expect(orgMembers.filter((row) => row.role === 'owner')).toHaveLength(1)

    if (results[1]?.status === 'fulfilled') {
      // 组织移除获胜：u2 不再有组织与项目成员身份，项目仍归 u1 且存在 owner 行
      expect(orgMembers.some((row) => row.userId === 'u2')).toBe(false)
      expect(projectMembers.some((row) => row.userId === 'u2')).toBe(false)
      expect(projectRow?.ownerId).toBe('u1')
      expect(projectOwners[0]?.userId).toBe('u1')
      expect(reason.messageKey).toBe(MessageKey.ProjectMemberNotFound)
    } else {
      // 项目转让获胜：u2 成为项目 owner 且仍在组织中，组织移除因 owns projects 被拒
      expect(orgMembers.some((row) => row.userId === 'u2')).toBe(true)
      expect(projectRow?.ownerId).toBe('u2')
      expect(projectOwners[0]?.userId).toBe('u2')
      expect(reason.messageKey).toBe(MessageKey.OrganizationMemberOwnsProjects)
    }

    // 任务负责人只能指向项目成员（移除成功则已被置空，转让成功则仍为 u2）
    const [taskRow] = await db.select().from(schema.task)
    if (taskRow?.assigneeId) {
      expect(projectMembers.some((row) => row.userId === taskRow.assigneeId)).toBe(true)
    }
  })
})
