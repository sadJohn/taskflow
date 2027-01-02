import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import { ErrorCode, MessageKey } from '@repo/shared'
import { and, eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { BusinessException } from '../../src/common/exceptions/business.exception.js'
import type { ConfigService } from '../../src/config/config.service.js'
import { CacheHelperService } from '../../src/modules/cache/cache-helper.service.js'
import type { TaskCacheService } from '../../src/modules/cache/task-cache.service.js'
import { DatabaseTransactionService } from '../../src/modules/database/database-transaction.service.js'
import { MeRepository } from '../../src/modules/me/me.repository.js'
import { MeService } from '../../src/modules/me/me.service.js'
import { OrganizationRepository } from '../../src/modules/organizations/organization.repository.js'
import { OrganizationService } from '../../src/modules/organizations/organization.service.js'
import { OrganizationInvitationRepository } from '../../src/modules/organizations/organization-invitation.repository.js'
import { OrganizationMemberRepository } from '../../src/modules/organizations/organization-member.repository.js'
import type { StorageService } from '../../src/modules/storage/storage.service.js'
import { createOwnershipNotifier } from '../helpers/ownership-notifier-stub.js'
import {
  createDashboardCacheStub,
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('me')
const { db, pool } = createDatabase(databaseUrl)
const repository = new MeRepository(db)
const transactions = new DatabaseTransactionService(db)
const storageFake = {
  toPublicUrl: (key: string | null) => (key ? `http://media.test/${key}` : null),
  tryDeleteObject: async () => undefined,
  createAvatarUploadUrl: async (userId: string) => ({
    uploadUrl: 'https://upload.test',
    objectKey: `avatars/${userId}/x.webp`,
    expiresIn: 300,
  }),
  verifyAvatarObject: async () => undefined,
} as unknown as StorageService
const taskCacheFake = {
  invalidateUsers: async () => undefined,
} as unknown as TaskCacheService
const service = new MeService(
  repository,
  storageFake,
  taskCacheFake,
  {
    get: () => [],
  } as unknown as ConfigService,
  transactions,
)
const organizations = new OrganizationService(
  new OrganizationRepository(db),
  new OrganizationMemberRepository(db),
  transactions,
  new CacheHelperService(taskCacheFake as TaskCacheService, createDashboardCacheStub()),
  storageFake,
  new OrganizationInvitationRepository(db),
  createOwnershipNotifier(db),
)

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "user", organization CASCADE`)
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('MeService 资料查询与昵称修改', () => {
  it('有 credential 账号的用户 hasPassword 为 true，仅 github 账号为 false', async () => {
    await db.insert(schema.user).values([
      { id: 'u1', name: 'U1', email: 'u1@example.com', image: 'avatars/u1/a.webp' },
      { id: 'u2', name: 'U2', email: 'u2@example.com' },
    ])
    await db.insert(schema.account).values([
      { id: 'a1', accountId: 'u1', providerId: 'credential', userId: 'u1', password: 'hash' },
      { id: 'a2', accountId: 'gh-2', providerId: 'github', userId: 'u2' },
    ])
    await expect(service.getProfile('u1')).resolves.toMatchObject({
      name: 'U1',
      imageUrl: 'http://media.test/avatars/u1/a.webp',
      hasPassword: true,
    })
    await expect(service.getProfile('u2')).resolves.toMatchObject({
      imageUrl: null,
      hasPassword: false,
    })
  })

  it('updateProfile 写入数据库并按最新值返回', async () => {
    await db.insert(schema.user).values({
      id: 'u1',
      name: 'U1',
      email: 'u1@example.com',
    })
    await expect(service.updateProfile('u1', { name: 'Bob' })).resolves.toMatchObject({
      name: 'Bob',
    })
    const updated = await repository.findById('u1')
    expect(updated?.name).toBe('Bob')
  })

  it('用户不存在时 getProfile 抛 Unauthorized', async () => {
    await expect(service.getProfile('missing')).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })

  it('repository.updateImage 写入后 getProfile 返回新 imageUrl，清空后返回 null', async () => {
    await db.insert(schema.user).values({
      id: 'u1',
      name: 'U1',
      email: 'u1@example.com',
    })
    await expect(repository.updateImage('u1', 'avatars/u1/new.webp')).resolves.toBe(true)
    await expect(service.getProfile('u1')).resolves.toMatchObject({
      imageUrl: 'http://media.test/avatars/u1/new.webp',
    })
    await expect(repository.updateImage('u1', null)).resolves.toBe(true)
    await expect(service.getProfile('u1')).resolves.toMatchObject({ imageUrl: null })
  })
})

describe('MeRepository 注销账号外键行为', () => {
  it('deleteById 级联清理用户私有数据，组织协作内容保留并置空创建者', async () => {
    await db.insert(schema.user).values([
      { id: 'u1', name: 'U1', email: 'u1@example.com', image: 'avatars/u1/a.webp' },
      { id: 'u2', name: 'U2', email: 'u2@example.com' },
    ])
    await db.insert(schema.account).values({
      id: 'a1',
      accountId: 'u1',
      providerId: 'credential',
      userId: 'u1',
      password: 'hash',
    })
    await db.insert(schema.session).values({
      id: 's1',
      token: 'tok-1',
      userId: 'u1',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
    })
    await db.insert(schema.project).values([
      { id: 'p1', ownerId: 'u1', name: 'U1 的项目' },
      { id: 'p2', ownerId: 'u2', name: 'U2 的项目' },
    ])
    await db.insert(schema.projectMember).values([
      { projectId: 'p1', userId: 'u1', role: 'owner' },
      { projectId: 'p2', userId: 'u2', role: 'owner' },
      { projectId: 'p2', userId: 'u1', role: 'member' },
    ])
    await db.insert(schema.task).values([
      { id: 't1', userId: 'u1', projectId: 'p1', title: 'U1 的任务' },
      { id: 't2', userId: 'u2', projectId: 'p2', assigneeId: 'u1', title: '分配给 U1 的任务' },
    ])
    await db.insert(schema.comment).values({
      id: 'c1',
      taskId: 't2',
      authorId: 'u1',
      content: '评论',
    })
    await db.insert(schema.activity).values({
      id: 'act1',
      projectId: 'p2',
      taskId: 't2',
      actorId: 'u1',
      type: 'task_created',
      data: { taskId: 't2', title: '分配给 U1 的任务' },
    })
    await db.insert(schema.notification).values({
      id: 'n1',
      userId: 'u1',
      type: 'task_assigned',
      taskId: 't2',
      data: { taskId: 't2', title: '分配给 U1 的任务' },
      dedupeKey: 'k1',
    })

    await expect(repository.listCoMemberIds('u1')).resolves.toEqual(['u2'])
    await expect(repository.deleteById('u1')).resolves.toBe(true)

    const [users, accounts, sessions, tasks, projects, comments, activities, notifications] =
      await Promise.all([
        db.select().from(schema.user),
        db.select().from(schema.account),
        db.select().from(schema.session),
        db.select().from(schema.task),
        db.select().from(schema.project),
        db.select().from(schema.comment),
        db.select().from(schema.activity),
        db.select().from(schema.notification),
      ])
    expect(users.map((row) => row.id)).toEqual(['u2'])
    expect(accounts).toEqual([])
    expect(sessions).toEqual([])
    expect(tasks.map((row) => row.id)).toEqual(['t2'])
    expect(tasks[0]?.assigneeId).toBeNull()
    expect(projects.map((row) => row.id)).toEqual(['p2'])
    // 评论与活动作为协作内容保留，作者/操作者仅置空
    expect(comments.map((row) => row.id)).toEqual(['c1'])
    expect(comments[0]?.authorId).toBeNull()
    expect(activities.map((row) => row.id)).toEqual(['act1'])
    expect(activities[0]?.actorId).toBeNull()
    expect(notifications).toEqual([])
  })

  it('重复注销同一用户返回 false 且不报错', async () => {
    await db.insert(schema.user).values({ id: 'u1', name: 'U1', email: 'u1@example.com' })
    await expect(repository.deleteById('u1')).resolves.toBe(true)
    await expect(repository.deleteById('u1')).resolves.toBe(false)
  })
})

describe('MeService 注销账号的组织感知', () => {
  it('普通组织成员注销成功：个人数据清理，组织内容保留并置空创建者', async () => {
    await db.insert(schema.user).values([
      { id: 'owner', name: 'Owner', email: 'owner@example.com' },
      { id: 'm1', name: 'M1', email: 'm1@example.com', image: 'avatars/m1/a.webp' },
      { id: 'm2', name: 'M2', email: 'm2@example.com' },
    ])
    await db.insert(schema.organization).values({ id: 'org1', name: '组织一' })
    await db.insert(schema.organizationMember).values([
      { orgId: 'org1', userId: 'owner', role: 'owner' },
      { orgId: 'org1', userId: 'm1', role: 'member' },
      { orgId: 'org1', userId: 'm2', role: 'member' },
    ])
    await db.insert(schema.project).values([
      { id: 'pp1', ownerId: 'm1', name: '个人项目' },
      { id: 'op1', ownerId: 'owner', name: '组织项目', orgId: 'org1' },
    ])
    await db.insert(schema.projectMember).values([
      { projectId: 'pp1', userId: 'm1', role: 'owner' },
      { projectId: 'op1', userId: 'owner', role: 'owner' },
      { projectId: 'op1', userId: 'm1', role: 'member' },
      { projectId: 'op1', userId: 'm2', role: 'member' },
    ])
    await db.insert(schema.task).values([
      { id: 'pt1', userId: 'm1', projectId: null, title: '个人任务' },
      { id: 'ot1', userId: 'm1', projectId: 'op1', assigneeId: 'm1', title: '组织任务（M1 创建）' },
      { id: 'ot2', userId: 'owner', projectId: 'op1', title: '组织任务（Owner 创建）' },
    ])
    await db.insert(schema.taskAttachment).values([
      {
        id: 'pa1',
        taskId: 'pt1',
        uploaderId: 'm1',
        objectKey: 'attachments/pt1/a.txt',
        originalName: 'a.txt',
        contentType: 'text/plain',
        sizeBytes: 10,
      },
      {
        id: 'oa1',
        taskId: 'ot1',
        uploaderId: 'm1',
        objectKey: 'attachments/ot1/a.txt',
        originalName: 'a.txt',
        contentType: 'text/plain',
        sizeBytes: 10,
      },
    ])
    await db.insert(schema.comment).values([
      { id: 'pc1', taskId: 'pt1', authorId: 'm1', content: '个人任务评论' },
      { id: 'oc1', taskId: 'ot1', authorId: 'm1', content: '组织任务评论' },
    ])
    await db.insert(schema.activity).values([
      {
        id: 'pact1',
        projectId: null,
        taskId: 'pt1',
        actorId: 'm1',
        type: 'task_created',
        data: { taskId: 'pt1', title: '个人任务' },
      },
      {
        id: 'oact1',
        projectId: 'op1',
        taskId: 'ot1',
        actorId: 'm1',
        type: 'task_created',
        data: { taskId: 'ot1', title: '组织任务（M1 创建）' },
      },
    ])
    await db.insert(schema.account).values({
      id: 'acct-m1',
      accountId: 'm1',
      providerId: 'credential',
      userId: 'm1',
      password: 'hash',
    })
    await db.insert(schema.session).values({
      id: 'sess-m1',
      token: 'tok-m1',
      userId: 'm1',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
    })

    await expect(
      service.deleteAccount('m1', { confirmEmail: 'm1@example.com' }),
    ).resolves.toBeNull()

    const [
      users,
      accounts,
      sessions,
      projects,
      tasks,
      attachments,
      comments,
      activities,
      orgMembers,
      projectMembers,
      organizations,
    ] = await Promise.all([
      db.select().from(schema.user),
      db.select().from(schema.account),
      db.select().from(schema.session),
      db.select().from(schema.project),
      db.select().from(schema.task),
      db.select().from(schema.taskAttachment),
      db.select().from(schema.comment),
      db.select().from(schema.activity),
      db.select().from(schema.organizationMember),
      db.select().from(schema.projectMember),
      db.select().from(schema.organization),
    ])

    expect(users.map((row) => row.id).sort()).toEqual(['m2', 'owner'])
    expect(accounts).toEqual([])
    expect(sessions).toEqual([])
    // 个人项目与个人任务连同其评论/附件/活动一并清理
    expect(projects.map((row) => row.id)).toEqual(['op1'])
    expect(tasks.map((row) => row.id).sort()).toEqual(['ot1', 'ot2'])
    const ot1 = tasks.find((row) => row.id === 'ot1')
    expect(ot1?.userId).toBeNull()
    expect(ot1?.assigneeId).toBeNull()
    expect(tasks.find((row) => row.id === 'ot2')?.userId).toBe('owner')
    expect(attachments.map((row) => row.id)).toEqual(['oa1'])
    expect(attachments[0]?.uploaderId).toBeNull()
    expect(comments.map((row) => row.id)).toEqual(['oc1'])
    expect(comments[0]?.authorId).toBeNull()
    // 活动记录按任务外键 SET NULL 语义保留，个人任务的活动仅置空任务与操作者
    expect(activities.map((row) => row.id).sort()).toEqual(['oact1', 'pact1'])
    const oact1 = activities.find((row) => row.id === 'oact1')
    expect(oact1?.taskId).toBe('ot1')
    expect(oact1?.actorId).toBeNull()
    const pact1 = activities.find((row) => row.id === 'pact1')
    expect(pact1?.taskId).toBeNull()
    expect(pact1?.actorId).toBeNull()
    expect(orgMembers.map((row) => row.userId).sort()).toEqual(['m2', 'owner'])
    expect(orgMembers.find((row) => row.userId === 'owner')?.role).toBe('owner')
    expect(projectMembers.map((row) => row.userId).sort()).toEqual(['m2', 'owner'])
    expect(projectMembers.find((row) => row.userId === 'owner')?.role).toBe('owner')
    expect(organizations.map((row) => row.id)).toEqual(['org1'])
  })

  it('组织 owner 注销被拒，账号数据保持不变', async () => {
    await db.insert(schema.user).values({
      id: 'owner',
      name: 'Owner',
      email: 'owner@example.com',
    })
    await db.insert(schema.organization).values({ id: 'org1', name: '组织一' })
    await db.insert(schema.organizationMember).values({
      orgId: 'org1',
      userId: 'owner',
      role: 'owner',
    })
    await db.insert(schema.project).values({ id: 'pp1', ownerId: 'owner', name: '个人项目' })
    await db.insert(schema.task).values({ id: 'pt1', userId: 'owner', title: '个人任务' })

    await expect(
      service.deleteAccount('owner', { confirmEmail: 'owner@example.com' }),
    ).rejects.toMatchObject({
      code: ErrorCode.OrganizationOwnerCannotLeave,
      messageKey: MessageKey.OrganizationOwnerCannotLeave,
    })
    await expect(repository.findById('owner')).resolves.toMatchObject({ id: 'owner' })
    await expect(db.select().from(schema.project)).resolves.toHaveLength(1)
    await expect(db.select().from(schema.task)).resolves.toHaveLength(1)
    await expect(db.select().from(schema.organizationMember)).resolves.toHaveLength(1)
  })

  it('拥有组织项目的成员注销被拒，项目与账号保持不变', async () => {
    await db.insert(schema.user).values([
      { id: 'owner', name: 'Owner', email: 'owner@example.com' },
      { id: 'm1', name: 'M1', email: 'm1@example.com' },
    ])
    await db.insert(schema.organization).values({ id: 'org1', name: '组织一' })
    await db.insert(schema.organizationMember).values([
      { orgId: 'org1', userId: 'owner', role: 'owner' },
      { orgId: 'org1', userId: 'm1', role: 'member' },
    ])
    await db.insert(schema.project).values({
      id: 'op1',
      ownerId: 'm1',
      name: 'M1 创建的组织项目',
      orgId: 'org1',
    })
    await db.insert(schema.projectMember).values({
      projectId: 'op1',
      userId: 'm1',
      role: 'owner',
    })

    await expect(
      service.deleteAccount('m1', { confirmEmail: 'm1@example.com' }),
    ).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberOwnsProjects,
      messageKey: MessageKey.OrganizationMemberOwnsProjects,
    })
    await expect(repository.findById('m1')).resolves.toMatchObject({ id: 'm1' })
    const projects = await db.select().from(schema.project)
    expect(projects).toHaveLength(1)
    expect(projects[0]?.ownerId).toBe('m1')
  })

  it('转让组织项目所有权给其他成员后可注销成功', async () => {
    await db.insert(schema.user).values([
      { id: 'owner', name: 'Owner', email: 'owner@example.com' },
      { id: 'm1', name: 'M1', email: 'm1@example.com' },
      { id: 'm2', name: 'M2', email: 'm2@example.com' },
    ])
    await db.insert(schema.organization).values({ id: 'org1', name: '组织一' })
    await db.insert(schema.organizationMember).values([
      { orgId: 'org1', userId: 'owner', role: 'owner' },
      { orgId: 'org1', userId: 'm1', role: 'member' },
      { orgId: 'org1', userId: 'm2', role: 'member' },
    ])
    await db.insert(schema.project).values({
      id: 'op1',
      ownerId: 'm1',
      name: 'M1 创建的组织项目',
      orgId: 'org1',
    })
    await db.insert(schema.projectMember).values([
      { projectId: 'op1', userId: 'm1', role: 'owner' },
      { projectId: 'op1', userId: 'm2', role: 'member' },
    ])

    await db.update(schema.project).set({ ownerId: 'm2' }).where(eq(schema.project.id, 'op1'))
    await db
      .update(schema.projectMember)
      .set({ role: 'member' })
      .where(and(eq(schema.projectMember.projectId, 'op1'), eq(schema.projectMember.userId, 'm1')))
    await db
      .update(schema.projectMember)
      .set({ role: 'owner' })
      .where(and(eq(schema.projectMember.projectId, 'op1'), eq(schema.projectMember.userId, 'm2')))

    await expect(
      service.deleteAccount('m1', { confirmEmail: 'm1@example.com' }),
    ).resolves.toBeNull()

    await expect(repository.findById('m1')).resolves.toBeNull()
    const projects = await db.select().from(schema.project)
    expect(projects).toHaveLength(1)
    expect(projects[0]?.ownerId).toBe('m2')
    const projectMembers = await db.select().from(schema.projectMember)
    expect(projectMembers.map((row) => `${row.userId}:${row.role}`)).toEqual(['m2:owner'])
  })

  it('转让组织所有权后原 owner 可注销成功', async () => {
    await db.insert(schema.user).values([
      { id: 'o1', name: 'O1', email: 'o1@example.com' },
      { id: 'm2', name: 'M2', email: 'm2@example.com' },
    ])
    await db.insert(schema.organization).values({ id: 'org1', name: '组织一' })
    await db.insert(schema.organizationMember).values([
      { orgId: 'org1', userId: 'o1', role: 'owner' },
      { orgId: 'org1', userId: 'm2', role: 'member' },
    ])

    await db
      .update(schema.organizationMember)
      .set({ role: 'member' })
      .where(
        and(
          eq(schema.organizationMember.orgId, 'org1'),
          eq(schema.organizationMember.userId, 'o1'),
        ),
      )
    await db
      .update(schema.organizationMember)
      .set({ role: 'owner' })
      .where(
        and(
          eq(schema.organizationMember.orgId, 'org1'),
          eq(schema.organizationMember.userId, 'm2'),
        ),
      )

    await expect(
      service.deleteAccount('o1', { confirmEmail: 'o1@example.com' }),
    ).resolves.toBeNull()

    await expect(repository.findById('o1')).resolves.toBeNull()
    const orgMembers = await db.select().from(schema.organizationMember)
    expect(orgMembers.map((row) => `${row.userId}:${row.role}`)).toEqual(['m2:owner'])
    await expect(db.select().from(schema.organization)).resolves.toHaveLength(1)
  })

  it('解散组织（删除组织）后原 owner 可注销成功', async () => {
    await db.insert(schema.user).values({
      id: 'o1',
      name: 'O1',
      email: 'o1@example.com',
    })
    await db.insert(schema.organization).values({ id: 'org1', name: '组织一' })
    await db.insert(schema.organizationMember).values({
      orgId: 'org1',
      userId: 'o1',
      role: 'owner',
    })

    await db.delete(schema.organization).where(eq(schema.organization.id, 'org1'))

    await expect(
      service.deleteAccount('o1', { confirmEmail: 'o1@example.com' }),
    ).resolves.toBeNull()

    await expect(repository.findById('o1')).resolves.toBeNull()
    await expect(db.select().from(schema.organization)).resolves.toEqual([])
    await expect(db.select().from(schema.organizationMember)).resolves.toEqual([])
  })

  it('注销账号与组织所有权转让并发：组织始终有且仅有一个 owner，失败方为干净业务异常', async () => {
    await db.insert(schema.user).values([
      { id: 'u1', name: 'U1', email: 'u1@example.com' },
      { id: 'u2', name: 'U2', email: 'u2@example.com' },
    ])
    await db.insert(schema.organization).values({ id: 'org1', name: '组织一' })
    await db.insert(schema.organizationMember).values([
      { orgId: 'org1', userId: 'u1', role: 'owner' },
      { orgId: 'org1', userId: 'u2', role: 'member' },
    ])
    await db.insert(schema.project).values({
      id: 'op1',
      ownerId: 'u1',
      name: '组织项目',
      orgId: 'org1',
    })
    await db.insert(schema.projectMember).values([
      { projectId: 'op1', userId: 'u1', role: 'owner' },
      { projectId: 'op1', userId: 'u2', role: 'member' },
    ])

    const results = await Promise.allSettled([
      organizations.transferOwnership('u1', 'org1', { userId: 'u2' }),
      service.deleteAccount('u2', { confirmEmail: 'u2@example.com' }),
    ])
    const fulfilled = results.filter((result) => result.status === 'fulfilled')
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    )
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(rejected[0]?.reason).toBeInstanceOf(BusinessException)
    const reason = rejected[0]?.reason as BusinessException
    expect([
      ErrorCode.OrganizationOwnerCannotLeave,
      ErrorCode.OrganizationMemberNotFound,
    ]).toContain(reason.code)

    const orgMembers = await db
      .select()
      .from(schema.organizationMember)
      .where(eq(schema.organizationMember.orgId, 'org1'))
    const owners = orgMembers.filter((row) => row.role === 'owner')
    expect(owners).toHaveLength(1)

    const users = await db.select().from(schema.user)
    if (results[1]?.status === 'fulfilled') {
      // 注销获胜：u2 在锁内未成为 owner，已被删除；u1 仍为组织唯一 owner
      expect(users.map((row) => row.id)).toEqual(['u1'])
      expect(owners[0]?.userId).toBe('u1')
      expect(reason.code).toBe(ErrorCode.OrganizationMemberNotFound)
    } else {
      // 转让获胜：u2 成为 owner，注销在锁内复核时被拒，用户仍存在
      expect(users.map((row) => row.id).sort()).toEqual(['u1', 'u2'])
      expect(owners[0]?.userId).toBe('u2')
      expect(reason.code).toBe(ErrorCode.OrganizationOwnerCannotLeave)
    }

    // 项目归属与 project_member owner 行一致，无悬空 owner_id
    const [projectRow] = await db.select().from(schema.project).where(eq(schema.project.id, 'op1'))
    expect(projectRow?.ownerId).toBe('u1')
    const projectMembers = await db
      .select()
      .from(schema.projectMember)
      .where(eq(schema.projectMember.projectId, 'op1'))
    expect(projectMembers.filter((row) => row.role === 'owner').map((row) => row.userId)).toEqual([
      'u1',
    ])
  })
})
