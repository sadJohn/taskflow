import { fileURLToPath } from 'node:url'
import { HttpStatus } from '@nestjs/common'
import { createDatabase, schema } from '@repo/db'
import { ErrorCode, MessageKey, ORGANIZATION_INVITATION_TTL_MS } from '@repo/shared'
import { eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { BusinessException } from '../../src/common/exceptions/business.exception.js'
import { CacheService } from '../../src/modules/cache/cache.service.js'
import { CacheHelperService } from '../../src/modules/cache/cache-helper.service.js'
import { SingleflightService } from '../../src/modules/cache/singleflight.service.js'
import { TaskCacheService } from '../../src/modules/cache/task-cache.service.js'
import { DatabaseTransactionService } from '../../src/modules/database/database-transaction.service.js'
import { OrganizationRepository } from '../../src/modules/organizations/organization.repository.js'
import { OrganizationService } from '../../src/modules/organizations/organization.service.js'
import { OrganizationInvitationRepository } from '../../src/modules/organizations/organization-invitation.repository.js'
import { OrganizationMemberRepository } from '../../src/modules/organizations/organization-member.repository.js'
import type { RedisService } from '../../src/modules/redis/redis.service.js'
import { createOwnershipNotifier } from '../helpers/ownership-notifier-stub.js'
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
const invitationRepository = new OrganizationInvitationRepository(db)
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
  invitationRepository,
  createOwnershipNotifier(db),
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

    const removed = await transactions.run((tx) =>
      memberRepository.removeMemberWithProjectCleanup(org.id, 'u2', tx),
    )

    expect(removed.status).toBe('removed')
    const affected = removed.status === 'removed' ? removed.affectedUserIds : []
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

describe('OrganizationService 邀请链接集成', () => {
  it('创建邀请 → 预览 → 接受成为成员；重复接受幂等；他人复用被拒', async () => {
    const org = await service.create('u1', { name: '徒步社' })
    const before = Date.now()
    const invitation = await service.createInvitation('u1', org.id)
    const after = Date.now()

    expect(invitation).toMatchObject({
      orgId: org.id,
      inviterId: 'u1',
      inviterName: null,
      status: 'pending',
    })
    expect(invitation.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(invitation.id).toMatch(/^[0-9a-f-]{36}$/)
    const expiresAt = new Date(invitation.expiresAt).getTime()
    expect(expiresAt).toBeGreaterThanOrEqual(before + ORGANIZATION_INVITATION_TTL_MS)
    expect(expiresAt).toBeLessThanOrEqual(after + ORGANIZATION_INVITATION_TTL_MS)

    const preview = await service.previewInvitation(invitation.token)
    expect(preview).toEqual({
      organizationId: org.id,
      organizationName: '徒步社',
      inviterName: 'User 1',
      status: 'pending',
      expiresAt: invitation.expiresAt,
    })

    const accepted = await service.acceptInvitation('u2', invitation.token)
    expect(accepted).toMatchObject({ id: org.id, name: '徒步社', role: 'member' })
    expect(await service.isMember(org.id, 'u2')).toBe(true)

    const [invitationRow] = await db
      .select()
      .from(schema.organizationInvitation)
      .where(eq(schema.organizationInvitation.id, invitation.id))
    expect(invitationRow?.acceptedByUserId).toBe('u2')
    expect(invitationRow?.acceptedAt).not.toBeNull()

    const members = await service.listMembers('u1', org.id)
    expect(members.map((member) => member.userId).sort()).toEqual(['u1', 'u2'])
    await expect(service.previewInvitation(invitation.token)).resolves.toMatchObject({
      status: 'accepted',
    })

    // 同一用户再次接受幂等
    await expect(service.acceptInvitation('u2', invitation.token)).resolves.toMatchObject({
      id: org.id,
      role: 'member',
    })

    // 第二个新用户复用同一 token 被拒
    await expect(service.acceptInvitation('u3', invitation.token)).rejects.toMatchObject({
      code: ErrorCode.OrganizationInvitationInvalid,
      messageKey: MessageKey.OrganizationInvitationInvalid,
      status: HttpStatus.NOT_FOUND,
    })
    expect(await service.isMember(org.id, 'u3')).toBe(false)
  })

  it('接受者已是成员时不重复插入成员行，仍标记 accepted', async () => {
    const org = await service.create('u1', { name: '组' })
    await memberRepository.addMember(org.id, 'u2')
    const invitation = await service.createInvitation('u1', org.id)

    await expect(service.acceptInvitation('u2', invitation.token)).resolves.toMatchObject({
      id: org.id,
      role: 'member',
    })

    const memberRows = await db
      .select()
      .from(schema.organizationMember)
      .where(eq(schema.organizationMember.orgId, org.id))
    expect(memberRows).toHaveLength(2)
    const [invitationRow] = await db
      .select()
      .from(schema.organizationInvitation)
      .where(eq(schema.organizationInvitation.id, invitation.id))
    expect(invitationRow?.acceptedByUserId).toBe('u2')
  })

  it('撤销后的邀请不可接受且不进入待接受列表；已接受不可撤销', async () => {
    const org = await service.create('u1', { name: '组' })
    const invitation = await service.createInvitation('u1', org.id)
    await expect(service.listInvitations('u1', org.id)).resolves.toMatchObject([
      { id: invitation.id, token: invitation.token, status: 'pending', inviterName: 'User 1' },
    ])

    await expect(service.revokeInvitation('u1', invitation.id)).resolves.toBeUndefined()
    await expect(service.previewInvitation(invitation.token)).resolves.toMatchObject({
      status: 'revoked',
    })
    await expect(service.acceptInvitation('u2', invitation.token)).rejects.toMatchObject({
      code: ErrorCode.OrganizationInvitationInvalid,
      messageKey: MessageKey.OrganizationInvitationInvalid,
      status: HttpStatus.NOT_FOUND,
    })
    expect(await service.isMember(org.id, 'u2')).toBe(false)
    await expect(service.listInvitations('u1', org.id)).resolves.toEqual([])
    await expect(service.revokeInvitation('u1', invitation.id)).rejects.toMatchObject({
      code: ErrorCode.OrganizationInvitationInvalid,
    })

    const acceptedInvitation = await service.createInvitation('u1', org.id)
    await service.acceptInvitation('u2', acceptedInvitation.token)
    await expect(service.revokeInvitation('u1', acceptedInvitation.id)).rejects.toMatchObject({
      code: ErrorCode.OrganizationInvitationInvalid,
    })
    await expect(service.listInvitations('u1', org.id)).resolves.toEqual([])
  })

  it('过期邀请接受被拒且不进入待接受列表', async () => {
    const org = await service.create('u1', { name: '组' })
    const invitation = await service.createInvitation('u1', org.id)
    await db
      .update(schema.organizationInvitation)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(schema.organizationInvitation.id, invitation.id))

    await expect(service.previewInvitation(invitation.token)).resolves.toMatchObject({
      status: 'expired',
    })
    await expect(service.acceptInvitation('u2', invitation.token)).rejects.toMatchObject({
      code: ErrorCode.OrganizationInvitationInvalid,
      messageKey: MessageKey.OrganizationInvitationInvalid,
      status: HttpStatus.NOT_FOUND,
    })
    expect(await service.isMember(org.id, 'u2')).toBe(false)
    await expect(service.listInvitations('u1', org.id)).resolves.toEqual([])
  })

  it('并发接受同一邀请仅一人成功，成员只新增对应一人', async () => {
    const org = await service.create('u1', { name: '组' })
    const invitation = await service.createInvitation('u1', org.id)

    const results = await Promise.allSettled([
      service.acceptInvitation('u2', invitation.token),
      service.acceptInvitation('u3', invitation.token),
    ])
    const fulfilled = results.filter(
      (
        result,
      ): result is PromiseFulfilledResult<Awaited<ReturnType<typeof service.acceptInvitation>>> =>
        result.status === 'fulfilled',
    )
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    )
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(rejected[0]?.reason).toMatchObject({
      code: ErrorCode.OrganizationInvitationInvalid,
      messageKey: MessageKey.OrganizationInvitationInvalid,
      status: HttpStatus.NOT_FOUND,
    })

    const winnerId = results[0]?.status === 'fulfilled' ? 'u2' : 'u3'
    const loserId = winnerId === 'u2' ? 'u3' : 'u2'
    expect(fulfilled[0]?.value).toMatchObject({ id: org.id, role: 'member' })

    const memberRows = await db
      .select({ userId: schema.organizationMember.userId })
      .from(schema.organizationMember)
      .where(eq(schema.organizationMember.orgId, org.id))
    expect(memberRows.map((row) => row.userId).sort()).toEqual(['u1', winnerId].sort())
    expect(await service.isMember(org.id, loserId)).toBe(false)

    const [invitationRow] = await db
      .select()
      .from(schema.organizationInvitation)
      .where(eq(schema.organizationInvitation.id, invitation.id))
    expect(invitationRow?.acceptedByUserId).toBe(winnerId)
  })

  it('仅 owner 可创建/列出/撤销邀请；非成员访问邀请端点抛 ORGANIZATION_NOT_FOUND', async () => {
    const org = await service.create('u1', { name: '组' })
    await memberRepository.addMember(org.id, 'u2')
    const invitation = await service.createInvitation('u1', org.id)

    await expect(service.createInvitation('u2', org.id)).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    await expect(service.listInvitations('u2', org.id)).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    await expect(service.revokeInvitation('u2', invitation.id)).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    await expect(service.listInvitations('u1', org.id)).resolves.toHaveLength(1)

    for (const action of [
      () => service.createInvitation('u3', org.id),
      () => service.listInvitations('u3', org.id),
      () => service.revokeInvitation('u3', invitation.id),
    ]) {
      await expect(action()).rejects.toMatchObject({
        code: ErrorCode.OrganizationNotFound,
        messageKey: MessageKey.OrganizationNotFound,
        status: HttpStatus.NOT_FOUND,
      })
    }

    await expect(service.previewInvitation('not-a-real-token')).rejects.toMatchObject({
      code: ErrorCode.OrganizationInvitationInvalid,
      messageKey: MessageKey.OrganizationInvitationInvalid,
      status: HttpStatus.NOT_FOUND,
    })
    await expect(service.revokeInvitation('u1', 'missing-invitation-id')).rejects.toMatchObject({
      code: ErrorCode.OrganizationInvitationInvalid,
      messageKey: MessageKey.OrganizationInvitationInvalid,
      status: HttpStatus.NOT_FOUND,
    })
  })
})

describe('OrganizationService 并发成员与所有权变更', () => {
  it('并发转让组织所有权与目标成员退出：组织始终有且仅有一个 owner，失败方为干净业务异常', async () => {
    const org = await service.create('u1', { name: '组' })
    await memberRepository.addMember(org.id, 'u2')

    const results = await Promise.allSettled([
      service.transferOwnership('u1', org.id, { userId: 'u2' }),
      service.leave('u2', org.id),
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

    const members = await db
      .select({
        userId: schema.organizationMember.userId,
        role: schema.organizationMember.role,
      })
      .from(schema.organizationMember)
      .where(eq(schema.organizationMember.orgId, org.id))
    const owners = members.filter((row) => row.role === 'owner')
    expect(owners).toHaveLength(1)

    if (results[0]?.status === 'fulfilled') {
      // 转让获胜：u2 成为 owner，退出因 OWNER_CANNOT_LEAVE 失败
      expect(owners[0]?.userId).toBe('u2')
      expect(members.find((row) => row.userId === 'u1')?.role).toBe('member')
      expect(members.find((row) => row.userId === 'u2')?.role).toBe('owner')
      expect(reason.code).toBe(ErrorCode.OrganizationOwnerCannotLeave)
    } else {
      // 退出获胜：u2 已离开组织，转让因目标不再是成员失败，u1 仍为唯一 owner
      expect(owners[0]?.userId).toBe('u1')
      expect(members.some((row) => row.userId === 'u2')).toBe(false)
      expect(reason.code).toBe(ErrorCode.OrganizationMemberNotFound)
    }
  })

  it('并发双人转让组织所有权：仅一人成功，失败方为干净业务异常，组织仅一个 owner', async () => {
    const org = await service.create('u1', { name: '组' })
    await memberRepository.addMember(org.id, 'u2')
    await memberRepository.addMember(org.id, 'u3')

    const results = await Promise.allSettled([
      service.transferOwnership('u1', org.id, { userId: 'u2' }),
      service.transferOwnership('u1', org.id, { userId: 'u3' }),
    ])
    const fulfilled = results.filter((result) => result.status === 'fulfilled')
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    )
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(rejected[0]?.reason).toBeInstanceOf(BusinessException)
    expect(rejected[0]?.reason).toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })

    const rows = await db
      .select({
        userId: schema.organizationMember.userId,
        role: schema.organizationMember.role,
      })
      .from(schema.organizationMember)
      .where(eq(schema.organizationMember.orgId, org.id))
    const owners = rows.filter((row) => row.role === 'owner')
    expect(owners).toHaveLength(1)
    expect(['u2', 'u3']).toContain(owners[0]?.userId)
    expect(rows.find((row) => row.userId === 'u1')?.role).toBe('member')
  })
})
