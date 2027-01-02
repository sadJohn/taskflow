import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import { and, desc, eq, gt, isNull } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type OrganizationInvitationRow = typeof schema.organizationInvitation.$inferSelect

export interface OrganizationInvitationWithMetaRow extends OrganizationInvitationRow {
  organizationName: string
  inviterName: string | null
}

export interface CreateOrganizationInvitationRecord {
  orgId: string
  inviterId: string
  token: string
  expiresAt: Date
}

const INVITATION_SELECTION = {
  id: schema.organizationInvitation.id,
  orgId: schema.organizationInvitation.orgId,
  inviterId: schema.organizationInvitation.inviterId,
  token: schema.organizationInvitation.token,
  expiresAt: schema.organizationInvitation.expiresAt,
  acceptedAt: schema.organizationInvitation.acceptedAt,
  acceptedByUserId: schema.organizationInvitation.acceptedByUserId,
  revokedAt: schema.organizationInvitation.revokedAt,
  createdAt: schema.organizationInvitation.createdAt,
}

const INVITATION_WITH_META_SELECTION = {
  ...INVITATION_SELECTION,
  organizationName: schema.organization.name,
  inviterName: schema.user.name,
}

@Injectable()
export class OrganizationInvitationRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async create(
    input: CreateOrganizationInvitationRecord,
    executor: DbExecutor = this.db,
  ): Promise<OrganizationInvitationRow> {
    const [row] = await executor.insert(schema.organizationInvitation).values(input).returning()
    if (!row) {
      throw new Error('组织邀请创建未返回记录')
    }
    return row
  }

  async findByToken(
    token: string,
    executor: DbExecutor = this.db,
  ): Promise<OrganizationInvitationWithMetaRow | null> {
    const [row] = await executor
      .select(INVITATION_WITH_META_SELECTION)
      .from(schema.organizationInvitation)
      .innerJoin(
        schema.organization,
        eq(schema.organization.id, schema.organizationInvitation.orgId),
      )
      .leftJoin(schema.user, eq(schema.user.id, schema.organizationInvitation.inviterId))
      .where(eq(schema.organizationInvitation.token, token))
      .limit(1)
    return row ?? null
  }

  async findRowForUpdateByToken(
    token: string,
    executor: DbExecutor,
  ): Promise<OrganizationInvitationRow | null> {
    const [row] = await executor
      .select(INVITATION_SELECTION)
      .from(schema.organizationInvitation)
      .where(eq(schema.organizationInvitation.token, token))
      .limit(1)
      .for('update')
    return row ?? null
  }

  async findById(id: string): Promise<OrganizationInvitationRow | null> {
    const [row] = await this.db
      .select(INVITATION_SELECTION)
      .from(schema.organizationInvitation)
      .where(eq(schema.organizationInvitation.id, id))
      .limit(1)
    return row ?? null
  }

  async listPendingByOrg(orgId: string, now: Date): Promise<OrganizationInvitationWithMetaRow[]> {
    return this.db
      .select(INVITATION_WITH_META_SELECTION)
      .from(schema.organizationInvitation)
      .innerJoin(
        schema.organization,
        eq(schema.organization.id, schema.organizationInvitation.orgId),
      )
      .leftJoin(schema.user, eq(schema.user.id, schema.organizationInvitation.inviterId))
      .where(
        and(
          eq(schema.organizationInvitation.orgId, orgId),
          isNull(schema.organizationInvitation.acceptedAt),
          isNull(schema.organizationInvitation.revokedAt),
          gt(schema.organizationInvitation.expiresAt, now),
        ),
      )
      .orderBy(
        desc(schema.organizationInvitation.createdAt),
        desc(schema.organizationInvitation.id),
      )
  }

  async markAccepted(
    id: string,
    userId: string,
    now: Date,
    executor: DbExecutor,
  ): Promise<boolean> {
    const rows = await executor
      .update(schema.organizationInvitation)
      .set({ acceptedAt: now, acceptedByUserId: userId })
      .where(
        and(
          eq(schema.organizationInvitation.id, id),
          isNull(schema.organizationInvitation.acceptedAt),
          isNull(schema.organizationInvitation.revokedAt),
          gt(schema.organizationInvitation.expiresAt, now),
        ),
      )
      .returning({ id: schema.organizationInvitation.id })
    return rows.length > 0
  }

  async markRevoked(id: string, executor: DbExecutor = this.db): Promise<boolean> {
    const rows = await executor
      .update(schema.organizationInvitation)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(schema.organizationInvitation.id, id),
          isNull(schema.organizationInvitation.acceptedAt),
          isNull(schema.organizationInvitation.revokedAt),
        ),
      )
      .returning({ id: schema.organizationInvitation.id })
    return rows.length > 0
  }
}
