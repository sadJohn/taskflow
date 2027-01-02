import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import {
  ErrorCode,
  MessageKey,
  TASK_ATTACHMENT_MAX_BYTES,
  TASK_ATTACHMENT_MAX_COUNT,
  type TaskAttachmentContentType,
} from '@repo/shared'
import { eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../../src/common/exceptions/business.exception.js'
import { ActivityRepository } from '../../src/modules/activities/activity.repository.js'
import { CacheService } from '../../src/modules/cache/cache.service.js'
import { CacheHelperService } from '../../src/modules/cache/cache-helper.service.js'
import { SingleflightService } from '../../src/modules/cache/singleflight.service.js'
import { TaskCacheService } from '../../src/modules/cache/task-cache.service.js'
import { DatabaseTransactionService } from '../../src/modules/database/database-transaction.service.js'
import { IdempotencyRepository } from '../../src/modules/idempotency/idempotency.repository.js'
import { IdempotencyService } from '../../src/modules/idempotency/idempotency.service.js'
import type { NotificationOutboxService } from '../../src/modules/notifications/outbox/notification-outbox.service.js'
import { ProjectRepository } from '../../src/modules/projects/project.repository.js'
import { ProjectService } from '../../src/modules/projects/project.service.js'
import { ProjectMemberRepository } from '../../src/modules/projects/project-member.repository.js'
import type { RedisService } from '../../src/modules/redis/redis.service.js'
import type { StorageService } from '../../src/modules/storage/storage.service.js'
import { buildTaskAttachmentObjectKey } from '../../src/modules/storage/task-attachment-storage.js'
import { TaskRepository } from '../../src/modules/tasks/task.repository.js'
import { TaskService } from '../../src/modules/tasks/task.service.js'
import { TaskAttachmentRepository } from '../../src/modules/tasks/task-attachment.repository.js'
import { TaskAttachmentService } from '../../src/modules/tasks/task-attachment.service.js'
import { createOrganizationServiceStub } from '../helpers/organization-stub.js'
import { createOwnershipNotifier } from '../helpers/ownership-notifier-stub.js'
import {
  createDashboardCacheStub,
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('taskattachments')
const { db, pool } = createDatabase(databaseUrl)
const activityRepository = new ActivityRepository(db)
const disabledTaskCache = new TaskCacheService(
  new CacheService(
    { enabled: false, getClient: () => null } as unknown as RedisService,
    new SingleflightService(),
  ),
)
const transactions = new DatabaseTransactionService(db)
const idempotencyService = new IdempotencyService(new IdempotencyRepository(db), transactions)

let seq = 0
const objects = new Map<string, { contentType: TaskAttachmentContentType; sizeBytes: number }>()
const deletedKeys: string[] = []
const storage = {
  isAttachmentsEnabled: vi.fn(() => true),
  createTaskAttachmentUploadUrl: vi.fn(
    async (taskId: string, uploaderId: string, contentType: TaskAttachmentContentType) => {
      const objectKey = buildTaskAttachmentObjectKey(taskId, uploaderId, `id-${++seq}`, contentType)
      objects.set(objectKey, { contentType, sizeBytes: 1024 })
      return { uploadUrl: `https://upload.test/${objectKey}`, objectKey, expiresIn: 300 }
    },
  ),
  verifyTaskAttachmentObject: vi.fn(
    async (_taskId: string, _uploaderId: string, objectKey: string) => {
      const object = objects.get(objectKey)
      if (!object) {
        throw new BusinessException(
          ErrorCode.TaskAttachmentNotFound,
          MessageKey.TaskAttachmentNotFound,
        )
      }
      return object
    },
  ),
  createTaskAttachmentDownloadUrl: vi.fn(async (objectKey: string, originalName: string) => ({
    url: `https://download.test/${objectKey}?name=${encodeURIComponent(originalName)}`,
    expiresIn: 300,
  })),
  deleteTaskAttachmentObject: vi.fn(async (objectKey: string) => {
    deletedKeys.push(objectKey)
    return true
  }),
} as unknown as StorageService

const projectService = new ProjectService(
  new ProjectRepository(db),
  new ProjectMemberRepository(db),
  activityRepository,
  new CacheHelperService(disabledTaskCache, createDashboardCacheStub()),
  transactions,
  idempotencyService,
  storage,
  createOrganizationServiceStub(),
  createOwnershipNotifier(db),
)
const taskRepository = new TaskRepository(db)
const attachmentRepository = new TaskAttachmentRepository(db)
const service = new TaskAttachmentService(
  attachmentRepository,
  taskRepository,
  projectService,
  storage,
  transactions,
)

async function insertTask(id: string, userId: string, projectId: string | null = null) {
  await db.insert(schema.task).values({ id, userId, projectId, title: `任务 ${id}` })
}

async function insertProject(projectId: string) {
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: 'u1', name: `项目 ${projectId}` })
  await db.insert(schema.projectMember).values([
    { projectId, userId: 'u1', role: 'owner' },
    { projectId, userId: 'u2', role: 'member' },
    { projectId, userId: 'u3', role: 'member' },
  ])
}

async function prepareUpload(
  taskId: string,
  userId: string,
  contentType: TaskAttachmentContentType = 'application/pdf',
  sizeBytes = 1024,
) {
  const created = await service.createUploadUrl(userId, taskId, { contentType, sizeBytes })
  objects.set(created.objectKey, { contentType, sizeBytes })
  return created.objectKey
}

async function upload(
  taskId: string,
  userId: string,
  contentType: TaskAttachmentContentType = 'application/pdf',
  originalName = 'report.pdf',
  sizeBytes = 1024,
) {
  const objectKey = await prepareUpload(taskId, userId, contentType, sizeBytes)
  return service.confirmUpload(userId, taskId, { objectKey, originalName })
}

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  objects.clear()
  deletedKeys.length = 0
  seq = 0
  vi.clearAllMocks()
  await db.execute(
    sql`TRUNCATE TABLE "task_attachment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
    { id: 'u3', name: 'User 3', email: 'u3@example.com' },
  ])
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('TaskAttachmentService 集成', () => {
  it('上传确认、列表、下载地址与跨用户隔离', async () => {
    await insertTask('t1', 'u1')
    const dto = await upload('t1', 'u1', 'application/pdf', ' 需求文档.pdf ')
    expect(dto).toMatchObject({
      taskId: 't1',
      uploaderId: 'u1',
      originalName: '需求文档.pdf',
      contentType: 'application/pdf',
      sizeBytes: 1024,
      canDelete: true,
    })
    expect(dto.createdAt).toMatch(/Z$/)

    await expect(service.list('u1', 't1')).resolves.toHaveLength(1)
    await expect(service.list('u2', 't1')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      messageKey: 'task.error.not_found',
    })
    await expect(
      service.createUploadUrl('u2', 't1', { contentType: 'application/pdf', sizeBytes: 1 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(service.createDownloadUrl('u2', 't1', dto.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })

    const download = await service.createDownloadUrl('u1', 't1', dto.id)
    expect(download.expiresIn).toBe(300)
    expect(storage.createTaskAttachmentDownloadUrl).toHaveBeenCalledWith(
      expect.stringMatching(/^task-attachments\/t1\/u1\//),
      '需求文档.pdf',
    )
    await expect(service.createDownloadUrl('u1', 't1', 'missing')).rejects.toMatchObject({
      code: 'TASK_ATTACHMENT_NOT_FOUND',
    })
  })

  it('数量上限 10：第 10 个允许，第 11 个在 upload-url 与 confirm 均被拒绝', async () => {
    await insertTask('t2', 'u1')
    for (let i = 0; i < TASK_ATTACHMENT_MAX_COUNT; i += 1) {
      await upload('t2', 'u1')
    }
    await expect(
      service.createUploadUrl('u1', 't2', { contentType: 'application/pdf', sizeBytes: 1 }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_TASK_ATTACHMENTS' })

    const extraKey = buildTaskAttachmentObjectKey('t2', 'u1', 'id-extra', 'application/pdf')
    objects.set(extraKey, { contentType: 'application/pdf', sizeBytes: 1024 })
    await expect(
      service.confirmUpload('u1', 't2', { objectKey: extraKey, originalName: 'extra.pdf' }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_TASK_ATTACHMENTS' })
    await expect(attachmentRepository.listByTask('t2')).resolves.toHaveLength(
      TASK_ATTACHMENT_MAX_COUNT,
    )
  })

  it('总大小上限 100MB：5 个 20MB 允许，再上传 1 字节拒绝', async () => {
    await insertTask('t3', 'u1')
    for (let i = 0; i < 5; i += 1) {
      await upload('t3', 'u1', 'application/pdf', `f${i}.pdf`, TASK_ATTACHMENT_MAX_BYTES)
    }
    await expect(
      service.createUploadUrl('u1', 't3', { contentType: 'application/pdf', sizeBytes: 1 }),
    ).rejects.toMatchObject({ code: 'TASK_ATTACHMENT_TOTAL_TOO_LARGE' })
    const extraKey = buildTaskAttachmentObjectKey('t3', 'u1', 'id-extra', 'application/pdf')
    objects.set(extraKey, { contentType: 'application/pdf', sizeBytes: 1 })
    await expect(
      service.confirmUpload('u1', 't3', { objectKey: extraKey, originalName: 'extra.pdf' }),
    ).rejects.toMatchObject({ code: 'TASK_ATTACHMENT_TOTAL_TOO_LARGE' })
  })

  it('同一 objectKey 重复确认返回 ALREADY_BOUND 且只保留一行', async () => {
    await insertTask('t4', 'u1')
    const objectKey = await prepareUpload('t4', 'u1')
    await service.confirmUpload('u1', 't4', { objectKey, originalName: 'a.pdf' })
    await expect(
      service.confirmUpload('u1', 't4', { objectKey, originalName: 'b.pdf' }),
    ).rejects.toMatchObject({ code: 'TASK_ATTACHMENT_ALREADY_BOUND' })
    await expect(attachmentRepository.listByTask('t4')).resolves.toHaveLength(1)
  })

  it('项目任务删除权限：上传者/任务创建者/项目所有者可删，普通成员不可删', async () => {
    await insertProject('p1')
    await insertTask('t5', 'u1', 'p1')
    const byU2 = await upload('t5', 'u2', 'application/pdf', 'u2.pdf')
    const byU3 = await upload('t5', 'u3', 'application/zip', 'u3.zip')

    const listForU3 = await service.list('u3', 't5')
    expect(listForU3.find((item) => item.id === byU2.id)?.canDelete).toBe(false)
    expect(listForU3.find((item) => item.id === byU3.id)?.canDelete).toBe(true)
    const listForU1 = await service.list('u1', 't5')
    expect(listForU1.every((item) => item.canDelete)).toBe(true)

    await expect(service.remove('u3', 't5', byU2.id)).rejects.toMatchObject({
      code: 'TASK_ATTACHMENT_DELETE_FORBIDDEN',
    })
    await expect(attachmentRepository.findByIdInTask('t5', byU2.id)).resolves.toMatchObject({
      id: byU2.id,
    })

    await service.remove('u2', 't5', byU2.id)
    await expect(service.remove('u1', 't5', byU3.id)).resolves.toBeUndefined()
    expect(deletedKeys).toHaveLength(2)
    await expect(attachmentRepository.listByTask('t5')).resolves.toHaveLength(0)
  })

  it('并发确认在第 10 个临界点只成功一个', async () => {
    await insertTask('t6', 'u1')
    for (let i = 0; i < TASK_ATTACHMENT_MAX_COUNT - 1; i += 1) {
      await upload('t6', 'u1')
    }
    const keyA = await prepareUpload('t6', 'u1')
    const keyB = await prepareUpload('t6', 'u1')
    const results = await Promise.allSettled([
      service.confirmUpload('u1', 't6', { objectKey: keyA, originalName: 'a.pdf' }),
      service.confirmUpload('u1', 't6', { objectKey: keyB, originalName: 'b.pdf' }),
    ])
    expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find((item) => item.status === 'rejected')
    expect(rejected).toMatchObject({
      status: 'rejected',
      reason: { code: 'TOO_MANY_TASK_ATTACHMENTS' },
    })
    await expect(attachmentRepository.listByTask('t6')).resolves.toHaveLength(
      TASK_ATTACHMENT_MAX_COUNT,
    )
  })

  it('删除上传者账号后附件行保留且 uploaderId 置空，创建者仍可删除', async () => {
    await insertProject('p7')
    await insertTask('t7', 'u1', 'p7')
    const dto = await upload('t7', 'u2')
    await db.delete(schema.user).where(eq(schema.user.id, 'u2'))
    const rows = await attachmentRepository.listByTask('t7')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.uploaderId).toBeNull()
    await expect(service.remove('u1', 't7', dto.id)).resolves.toBeUndefined()
    await expect(attachmentRepository.listByTask('t7')).resolves.toHaveLength(0)
  })

  it('删除任务后级联删附件行并尽力删除对象', async () => {
    await insertTask('t-del', 'u1')
    const first = await upload('t-del', 'u1', 'application/pdf', 'a.pdf')
    await upload('t-del', 'u1', 'application/zip', 'b.zip')
    const outbox = {
      stage: async () => 'outbox-id',
      publish: async () => undefined,
    } as unknown as NotificationOutboxService
    const taskService = new TaskService(
      taskRepository,
      projectService,
      activityRepository,
      disabledTaskCache,
      createDashboardCacheStub(),
      transactions,
      idempotencyService,
      outbox,
      attachmentRepository,
      storage,
    )
    await taskService.remove('u1', 't-del')
    await expect(db.select().from(schema.taskAttachment)).resolves.toEqual([])
    expect(deletedKeys).toHaveLength(2)
    await expect(service.list('u1', 't-del')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(first.id).toBeTruthy()
  })
})
