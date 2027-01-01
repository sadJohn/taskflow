import { Inject, Injectable } from '@nestjs/common'
import { type Database, schema } from '@repo/db'
import { and, eq, inArray, isNotNull, ne } from 'drizzle-orm'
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

  async listCoMemberIds(userId: string): Promise<string[]> {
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

  async deleteById(userId: string): Promise<boolean> {
    const rows = await this.db
      .delete(schema.user)
      .where(eq(schema.user.id, userId))
      .returning({ id: schema.user.id })
    return rows.length > 0
  }
}
