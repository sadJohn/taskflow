import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createDatabase } from '../src/client.js'
import {
  organization,
  organizationInvitation,
  organizationMember,
  project,
  user,
} from '../src/schema/index.js'
import { getTestDatabaseUrl } from './helpers/test-env.js'

const { db, pool } = createDatabase(getTestDatabaseUrl())

async function seedUser(id = 'u1') {
  await db.insert(user).values({ id, name: `User ${id}`, email: `${id}@example.com` })
}

async function createOrg(name = '组') {
  const [org] = await db.insert(organization).values({ name }).returning()
  if (!org) throw new Error('创建组织失败')
  return org
}

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) {
    return (result[0] as { rows?: T[] } | undefined)?.rows ?? []
  }
  return (result as { rows: T[] }).rows
}

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "organization_invitation", "organization_member", "organization", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
})

afterAll(async () => {
  await pool.end()
})

describe('organization 表约束', () => {
  it('默认生成 uuidv7 主键与时间戳，描述可为空', async () => {
    const [row] = await db.insert(organization).values({ name: '徒步群' }).returning()
    expect(row?.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(row).toMatchObject({ name: '徒步群', description: null })
    expect(row?.createdAt).toBeInstanceOf(Date)
    expect(row?.updatedAt).toBeInstanceOf(Date)
  })

  it('CHECK 约束拒绝空或纯空白组织名', async () => {
    await expect(db.insert(organization).values({ name: '   ' })).rejects.toMatchObject({
      cause: { code: '23514' },
    })
    await expect(db.insert(organization).values({ name: '' })).rejects.toMatchObject({
      cause: { code: '23514' },
    })
  })
})

describe('organization_member 约束与部分唯一索引', () => {
  it('创建者加入后 role=owner，部分唯一索引阻止第二个 owner', async () => {
    await seedUser('u1')
    await seedUser('u2')
    const org = await createOrg('徒步群')
    const [owner] = await db
      .insert(organizationMember)
      .values({ orgId: org.id, userId: 'u1', role: 'owner' })
      .returning()
    expect(owner?.role).toBe('owner')
    expect(owner?.joinedAt).toBeInstanceOf(Date)

    await expect(
      db.insert(organizationMember).values({ orgId: org.id, userId: 'u2', role: 'owner' }),
    ).rejects.toMatchObject({ cause: { code: '23505' } })
  })

  it('member 为默认角色，同一用户不可重复加入同一组织', async () => {
    await seedUser('u1')
    await seedUser('u2')
    const org = await createOrg('徒步群')
    const [member] = await db
      .insert(organizationMember)
      .values({ orgId: org.id, userId: 'u2' })
      .returning()
    expect(member?.role).toBe('member')

    await expect(
      db.insert(organizationMember).values({ orgId: org.id, userId: 'u2' }),
    ).rejects.toMatchObject({ cause: { code: '23505' } })
  })

  it('原 owner 降级为 member 后允许新 owner 接任', async () => {
    await seedUser('u1')
    await seedUser('u2')
    const org = await createOrg('徒步群')
    await db.insert(organizationMember).values([
      { orgId: org.id, userId: 'u1', role: 'owner' },
      { orgId: org.id, userId: 'u2', role: 'member' },
    ])

    await db
      .update(organizationMember)
      .set({ role: 'member' })
      .where(eq(organizationMember.userId, 'u1'))
    await db
      .update(organizationMember)
      .set({ role: 'owner' })
      .where(eq(organizationMember.userId, 'u2'))

    const owners = await db
      .select()
      .from(organizationMember)
      .where(sql`${organizationMember.role} = 'owner'`)
    expect(owners.map((row) => row.userId)).toEqual(['u2'])
  })

  it('删除用户级联删除其组织成员行', async () => {
    await seedUser('u1')
    await seedUser('u2')
    const org = await createOrg('徒步群')
    await db.insert(organizationMember).values([
      { orgId: org.id, userId: 'u1', role: 'owner' },
      { orgId: org.id, userId: 'u2' },
    ])

    await db.delete(user).where(eq(user.id, 'u2'))
    const rows = await db.select().from(organizationMember)
    expect(rows.map((row) => row.userId)).toEqual(['u1'])
  })
})

describe('project.org_id 与 organization 级联', () => {
  it('存在项目时删除组织被 RESTRICT，删除项目后可级联成员与邀请', async () => {
    await seedUser('u1')
    const org = await createOrg()
    await db.insert(organizationMember).values({ orgId: org.id, userId: 'u1', role: 'owner' })
    await db.insert(organizationInvitation).values({
      orgId: org.id,
      inviterId: 'u1',
      token: 'tok-1',
      expiresAt: new Date(Date.now() + 60_000),
    })
    await db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '组织项目', orgId: org.id })
    // PostgreSQL 对 ON DELETE RESTRICT 抛出 restrict_violation(23001)，而非外键违例 23503
    await expect(db.delete(organization).where(eq(organization.id, org.id))).rejects.toMatchObject({
      cause: { code: '23001' },
    })

    await db.delete(project).where(eq(project.id, 'p1'))
    await db.delete(organization).where(eq(organization.id, org.id))
    expect(await db.select().from(organizationMember)).toHaveLength(0)
    expect(await db.select().from(organizationInvitation)).toHaveLength(0)
  })

  it('个人项目 orgId 默认为 null', async () => {
    await seedUser('u1')
    const [row] = await db
      .insert(project)
      .values({ id: 'p1', ownerId: 'u1', name: '个人项目' })
      .returning()
    expect(row?.orgId).toBeNull()
  })
})

describe('organization_invitation 约束与级联', () => {
  it('默认字段可读写，token 唯一约束拒绝重复', async () => {
    await seedUser('u1')
    const org = await createOrg()
    const [invitation] = await db
      .insert(organizationInvitation)
      .values({
        orgId: org.id,
        inviterId: 'u1',
        token: 'tok-1',
        expiresAt: new Date(Date.now() + 60_000),
      })
      .returning()
    expect(invitation).toMatchObject({
      orgId: org.id,
      inviterId: 'u1',
      token: 'tok-1',
      acceptedAt: null,
      acceptedByUserId: null,
      revokedAt: null,
    })
    expect(invitation?.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(invitation?.createdAt).toBeInstanceOf(Date)

    await expect(
      db.insert(organizationInvitation).values({
        orgId: org.id,
        inviterId: 'u1',
        token: 'tok-1',
        expiresAt: new Date(Date.now() + 60_000),
      }),
    ).rejects.toMatchObject({ cause: { code: '23505' } })
  })

  it('删除接受者用户将 acceptedByUserId 置空，删除邀请人级联删除邀请', async () => {
    await seedUser('u1')
    await seedUser('u2')
    await seedUser('u3')
    const org = await createOrg()
    await db.insert(organizationInvitation).values([
      {
        orgId: org.id,
        inviterId: 'u1',
        token: 'tok-1',
        expiresAt: new Date(Date.now() + 60_000),
        acceptedAt: new Date(),
        acceptedByUserId: 'u2',
      },
      {
        orgId: org.id,
        inviterId: 'u3',
        token: 'tok-2',
        expiresAt: new Date(Date.now() + 60_000),
      },
    ])

    await db.delete(user).where(eq(user.id, 'u2'))
    const afterAccept = await db
      .select()
      .from(organizationInvitation)
      .where(eq(organizationInvitation.token, 'tok-1'))
    expect(afterAccept).toHaveLength(1)
    expect(afterAccept[0]?.acceptedByUserId).toBeNull()
    expect(afterAccept[0]?.acceptedAt).toBeInstanceOf(Date)

    await db.delete(user).where(eq(user.id, 'u3'))
    const remaining = await db.select().from(organizationInvitation)
    expect(remaining.map((row) => row.token)).toEqual(['tok-1'])
  })
})

describe('organization 迁移索引与外键规则', () => {
  it('部分唯一索引、查询索引与外键删除规则与迁移一致', async () => {
    const indexes = await db.execute(
      sql`SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('organization_member', 'organization_invitation', 'project')`,
    )
    const indexRows = rowsOf<{ indexname: string; indexdef: string }>(indexes)
    const ownerIndex = indexRows.find(
      (row) => row.indexname === 'organization_member_one_owner_uidx',
    )
    expect(ownerIndex?.indexdef).toContain('CREATE UNIQUE INDEX')
    expect(ownerIndex?.indexdef).toContain('(org_id)')
    expect(ownerIndex?.indexdef).toContain("WHERE (role = 'owner'::organization_role)")
    expect(indexRows.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        'organization_member_user_id_idx',
        'organization_invitation_org_id_created_at_idx',
        'project_org_id_created_at_idx',
      ]),
    )

    const constraints = await db.execute(
      sql`SELECT conname, confdeltype FROM pg_constraint WHERE conrelid IN ('project'::regclass, 'organization_member'::regclass, 'organization_invitation'::regclass) AND contype = 'f'`,
    )
    const constraintRows = rowsOf<{ conname: string; confdeltype: string }>(constraints)
    const findRule = (table: string, column: string) =>
      constraintRows.find(
        (row) => row.conname.startsWith(`${table}_${column}_`) && row.conname.endsWith('_fkey'),
      )?.confdeltype
    expect(findRule('project', 'org_id')).toBe('r')
    expect(findRule('organization_member', 'org_id')).toBe('c')
    expect(findRule('organization_member', 'user_id')).toBe('c')
    expect(findRule('organization_invitation', 'org_id')).toBe('c')
    expect(findRule('organization_invitation', 'inviter_id')).toBe('c')
    expect(findRule('organization_invitation', 'accepted_by_user_id')).toBe('n')
  })
})
