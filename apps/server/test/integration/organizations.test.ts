import { fileURLToPath } from 'node:url'
import { HttpStatus } from '@nestjs/common'
import { createDatabase, schema } from '@repo/db'
import { ErrorCode, MessageKey } from '@repo/shared'
import { eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CacheService } from '../../src/modules/cache/cache.service.js'
import { CacheHelperService } from '../../src/modules/cache/cache-helper.service.js'
import { SingleflightService } from '../../src/modules/cache/singleflight.service.js'
import { TaskCacheService } from '../../src/modules/cache/task-cache.service.js'
import { DatabaseTransactionService } from '../../src/modules/database/database-transaction.service.js'
import { OrganizationRepository } from '../../src/modules/organizations/organization.repository.js'
import { OrganizationService } from '../../src/modules/organizations/organization.service.js'
import { OrganizationMemberRepository } from '../../src/modules/organizations/organization-member.repository.js'
import type { RedisService } from '../../src/modules/redis/redis.service.js'
import { storageStub } from '../helpers/storage-stub.js'
import {
  createDashboardCacheStub,
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('organizations')
const { db, pool } = createDatabase(databaseUrl)
const repository = new OrganizationRepository(db)
const memberRepository = new OrganizationMemberRepository(db)
const transactions = new DatabaseTransactionService(db)
const disabledTaskCache = new TaskCacheService(
  new CacheService(
    { enabled: false, getClient: () => null } as unknown as RedisService,
    new SingleflightService(),
  ),
)
const service = new OrganizationService(
  repository,
  memberRepository,
  transactions,
  new CacheHelperService(disabledTaskCache, createDashboardCacheStub()),
  storageStub,
)

async function addOrgProject(orgId: string, projectId: string, ownerId: string): Promise<void> {
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId, name: `项目 ${projectId}`, orgId })
  await db.insert(schema.projectMember).values({ projectId, userId: ownerId, role: 'owner' })
}

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "organization_invitation", "organization_member", "organization", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com', image: 'avatars/u1/a.webp' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
    { id: 'u3', name: 'User 3', email: 'u3@example.com' },
  ])
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('OrganizationService 组织 CRUD 集成', () => {
  it('创建/列表/详情/更新/成员列表/删除', async () => {
    const created = await service.create('u1', { name: ' 周末徒步 ', description: '一起爬山' })
    expect(created).toMatchObject({
      name: '周末徒步',
      description: '一起爬山',
      role: 'owner',
    })
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/)

    const memberRows = await db
      .select()
      .from(schema.organizationMember)
      .where(eq(schema.organizationMember.orgId, created.id))
    expect(memberRows).toHaveLength(1)
    expect(memberRows[0]).toMatchObject({ userId: 'u1', role: 'owner' })

    await expect(service.list('u1')).resolves.toEqual([created])
    await expect(service.list('u2')).resolves.toEqual([])
    await expect(service.get('u1', created.id)).resolves.toEqual(created)

    const updated = await service.update('u1', created.id, {
      name: '徒步社',
      description: null,
    })
    expect(updated).toMatchObject({
      id: created.id,
      name: '徒步社',
      description: null,
      role: 'owner',
    })
    expect(new Date(updated.updatedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(created.updatedAt).getTime(),
    )

    const members = await service.listMembers('u1', created.id)
    expect(members).toHaveLength(1)
    expect(members[0]).toMatchObject({
      orgId: created.id,
      userId: 'u1',
      email: 'u1@example.com',
      name: 'User 1',
      imageUrl: 'http://media.test/avatars/u1/a.webp',
      role: 'owner',
    })

    await expect(service.remove('u1', created.id)).resolves.toBeUndefined()
    const remaining = await db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, created.id))
    expect(remaining).toHaveLength(0)
    expect(await db.select().from(schema.organizationMember)).toHaveLength(0)
  })

  it('每个用户最多拥有 10 个组织', async () => {
    for (let index = 0; index < 10; index += 1) {
      await service.create('u1', { name: `组织${index}` })
    }

    await expect(service.create('u1', { name: '第 11 个组织' })).rejects.toMatchObject({
      code: ErrorCode.OrganizationLimitReached,
      messageKey: MessageKey.OrganizationLimitReached,
      status: HttpStatus.CONFLICT,
    })

    const rows = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.organizationMember)
      .where(eq(schema.organizationMember.userId, 'u1'))
    expect(rows[0]?.total).toBe(10)
  })

  it('非成员访问抛 ORGANIZATION_NOT_FOUND；成员不能执行 owner 操作', async () => {
    const org = await service.create('u1', { name: '组' })
    await memberRepository.addMember(org.id, 'u2')

    await expect(service.get('u2', org.id)).resolves.toMatchObject({ role: 'member' })
    await expect(service.list('u2')).resolves.toMatchObject([{ id: org.id, role: 'member' }])
    await expect(service.listMembers('u2', org.id)).resolves.toHaveLength(2)

    await expect(service.update('u2', org.id, { name: '改名' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    await expect(service.remove('u2', org.id)).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    await expect(service.removeMember('u2', org.id, 'u1')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    await expect(service.transferOwnership('u2', org.id, { userId: 'u2' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })

    for (const action of [
      () => service.get('u3', org.id),
      () => service.update('u3', org.id, { name: '改名' }),
      () => service.remove('u3', org.id),
      () => service.listMembers('u3', org.id),
      () => service.removeMember('u3', org.id, 'u2'),
      () => service.leave('u3', org.id),
      () => service.transferOwnership('u3', org.id, { userId: 'u1' }),
    ]) {
      await expect(action()).rejects.toMatchObject({
        code: ErrorCode.OrganizationNotFound,
        messageKey: MessageKey.OrganizationNotFound,
        status: HttpStatus.NOT_FOUND,
      })
    }
    expect(await service.isMember(org.id, 'u3')).toBe(false)
  })

  it('owner 不能退出，也不能被移除', async () => {
    const org = await service.create('u1', { name: '组' })

    await expect(service.leave('u1', org.id)).rejects.toMatchObject({
      code: ErrorCode.OrganizationOwnerCannotLeave,
      messageKey: MessageKey.OrganizationOwnerCannotLeave,
      status: HttpStatus.CONFLICT,
    })
    await expect(service.removeMember('u1', org.id, 'u1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationOwnerCannotLeave,
      status: HttpStatus.CONFLICT,
    })
    await expect(service.isMember(org.id, 'u1')).resolves.toBe(true)
  })

  it('移除不存在的成员抛 ORGANIZATION_MEMBER_NOT_FOUND', async () => {
    const org = await service.create('u1', { name: '组' })

    await expect(service.removeMember('u1', org.id, 'u3')).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberNotFound,
      messageKey: MessageKey.OrganizationMemberNotFound,
      status: HttpStatus.NOT_FOUND,
    })
  })
})

describe('OrganizationService 成员退出与清理集成', () => {
  it('成员退出后清理组织成员行、项目成员行与任务负责人', async () => {
    const org = await service.create('u1', { name: '组' })
    await memberRepository.addMember(org.id, 'u2')
    await addOrgProject(org.id, 'p1', 'u1')
    await db.insert(schema.projectMember).values({ projectId: 'p1', userId: 'u2', role: 'member' })
    await db.insert(schema.task).values({
      id: 't1',
      userId: 'u1',
      projectId: 'p1',
      assigneeId: 'u2',
      title: '组织任务',
    })

    await expect(service.leave('u2', org.id)).resolves.toBeUndefined()

    expect(await service.isMember(org.id, 'u2')).toBe(false)
    const p1Members = await db
      .select()
      .from(schema.projectMember)
      .where(eq(schema.projectMember.projectId, 'p1'))
    expect(p1Members.map((row) => row.userId)).toEqual(['u1'])
    const [taskRow] = await db.select().from(schema.task).where(eq(schema.task.id, 't1'))
    expect(taskRow?.assigneeId).toBeNull()
  })

  it('owner 移除成员后同样清理组织成员行、项目成员行与任务负责人', async () => {
    const org = await service.create('u1', { name: '组' })
    await memberRepository.addMember(org.id, 'u2')
    await addOrgProject(org.id, 'p1', 'u1')
    await db.insert(schema.projectMember).values({ projectId: 'p1', userId: 'u2', role: 'member' })
    await db.insert(schema.task).values({
      id: 't1',
      userId: 'u1',
      projectId: 'p1',
      assigneeId: 'u2',
      title: '组织任务',
    })

    await expect(service.removeMember('u1', org.id, 'u2')).resolves.toBeUndefined()

    expect(await service.isMember(org.id, 'u2')).toBe(false)
    const p1Members = await db
      .select()
      .from(schema.projectMember)
      .where(eq(schema.projectMember.projectId, 'p1'))
    expect(p1Members.map((row) => row.userId)).toEqual(['u1'])
    const [taskRow] = await db.select().from(schema.task).where(eq(schema.task.id, 't1'))
    expect(taskRow?.assigneeId).toBeNull()
  })

  it('清理成员返回被移除者与受影响项目其余成员的用户 id', async () => {
    const org = await service.create('u1', { name: '组' })
    await memberRepository.addMember(org.id, 'u2')
    await memberRepository.addMember(org.id, 'u3')
    await addOrgProject(org.id, 'p1', 'u1')
    await db.insert(schema.projectMember).values([
      { projectId: 'p1', userId: 'u2', role: 'member' },
      { projectId: 'p1', userId: 'u3', role: 'member' },
    ])

    const affected = await transactions.run((tx) =>
      memberRepository.removeMemberWithProjectCleanup(org.id, 'u2', tx),
    )

    expect(new Set(affected)).toEqual(new Set(['u2', 'u1', 'u3']))
  })

  it('拥有组织项目的成员退出或被移除被 409 拦截', async () => {
    const org = await service.create('u1', { name: '组' })
    await memberRepository.addMember(org.id, 'u2')
    await addOrgProject(org.id, 'p1', 'u2')

    await expect(service.leave('u2', org.id)).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberOwnsProjects,
      messageKey: MessageKey.OrganizationMemberOwnsProjects,
      status: HttpStatus.CONFLICT,
    })
    await expect(service.removeMember('u1', org.id, 'u2')).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberOwnsProjects,
      messageKey: MessageKey.OrganizationMemberOwnsProjects,
      status: HttpStatus.CONFLICT,
    })
    expect(await service.isMember(org.id, 'u2')).toBe(true)
  })

  it('成员仅拥有个人项目时可以退出组织', async () => {
    const org = await service.create('u1', { name: '组' })
    await memberRepository.addMember(org.id, 'u2')
    await db
      .insert(schema.project)
      .values({ id: 'p0', ownerId: 'u2', name: '个人项目', orgId: null })
    await db.insert(schema.projectMember).values({ projectId: 'p0', userId: 'u2', role: 'owner' })

    await expect(service.leave('u2', org.id)).resolves.toBeUndefined()

    expect(await service.isMember(org.id, 'u2')).toBe(false)
    const [projectRow] = await db.select().from(schema.project).where(eq(schema.project.id, 'p0'))
    expect(projectRow).toMatchObject({ ownerId: 'u2', orgId: null })
    const [memberRow] = await db
      .select()
      .from(schema.projectMember)
      .where(eq(schema.projectMember.projectId, 'p0'))
    expect(memberRow?.userId).toBe('u2')
  })
})

describe('OrganizationService 转让所有权与解散组织集成', () => {
  it('转让所有权后角色互换，旧 owner 不能再执行 owner 操作', async () => {
    const org = await service.create('u1', { name: '组' })
    await memberRepository.addMember(org.id, 'u2')

    await expect(service.transferOwnership('u1', org.id, { userId: 'u3' })).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberNotFound,
      messageKey: MessageKey.OrganizationMemberNotFound,
      status: HttpStatus.NOT_FOUND,
    })

    // 转让给本人幂等，不改变角色
    const same = await service.transferOwnership('u1', org.id, { userId: 'u1' })
    expect(same).toMatchObject({ id: org.id, role: 'owner' })

    const transferred = await service.transferOwnership('u1', org.id, { userId: 'u2' })
    expect(transferred).toMatchObject({ id: org.id, name: '组', role: 'member' })

    const rows = await db
      .select({ userId: schema.organizationMember.userId, role: schema.organizationMember.role })
      .from(schema.organizationMember)
      .where(eq(schema.organizationMember.orgId, org.id))
    expect(new Map(rows.map((row) => [row.userId, row.role]))).toEqual(
      new Map([
        ['u1', 'member'],
        ['u2', 'owner'],
      ]),
    )
    await expect(service.get('u2', org.id)).resolves.toMatchObject({ role: 'owner' })
    await expect(service.get('u1', org.id)).resolves.toMatchObject({ role: 'member' })

    await expect(service.update('u1', org.id, { name: '新名' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    await expect(service.remove('u1', org.id)).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    await expect(service.transferOwnership('u1', org.id, { userId: 'u2' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    await expect(service.removeMember('u1', org.id, 'u2')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })

    const updated = await service.update('u2', org.id, { name: '新名' })
    expect(updated).toMatchObject({ id: org.id, name: '新名', role: 'owner' })
  })

  it('有项目时解散被拒，清空项目后解散并级联清理成员', async () => {
    const org = await service.create('u1', { name: '组' })
    await memberRepository.addMember(org.id, 'u2')
    await addOrgProject(org.id, 'p1', 'u1')

    await expect(service.remove('u1', org.id)).rejects.toMatchObject({
      code: ErrorCode.OrganizationHasProjects,
      messageKey: MessageKey.OrganizationHasProjects,
      status: HttpStatus.CONFLICT,
    })
    expect(await db.select().from(schema.organization)).toHaveLength(1)

    await db.delete(schema.project).where(eq(schema.project.id, 'p1'))
    await expect(service.remove('u1', org.id)).resolves.toBeUndefined()

    expect(await db.select().from(schema.organization)).toHaveLength(0)
    expect(await db.select().from(schema.organizationMember)).toHaveLength(0)
  })
})
