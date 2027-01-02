import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatabaseTransactionService } from '../../../src/modules/database/database-transaction.service.js'
import type { ProjectService } from '../../../src/modules/projects/project.service.js'
import type { StorageService } from '../../../src/modules/storage/storage.service.js'
import type { TaskRepository, TaskRow } from '../../../src/modules/tasks/task.repository.js'
import type {
  TaskAttachmentRepository,
  TaskAttachmentRow,
} from '../../../src/modules/tasks/task-attachment.repository.js'
import { TaskAttachmentService } from '../../../src/modules/tasks/task-attachment.service.js'

const {
  findByIdInTaskMock,
  listByTaskMock,
  deleteByIdInTaskMock,
  findAccessibleByIdMock,
  assertMemberMock,
  deleteObjectMock,
} = vi.hoisted(() => ({
  findByIdInTaskMock: vi.fn(),
  listByTaskMock: vi.fn(),
  deleteByIdInTaskMock: vi.fn(),
  findAccessibleByIdMock: vi.fn(),
  assertMemberMock: vi.fn(),
  deleteObjectMock: vi.fn(),
}))

const repository = {
  findByIdInTask: findByIdInTaskMock,
  listByTask: listByTaskMock,
  deleteByIdInTask: deleteByIdInTaskMock,
} as unknown as TaskAttachmentRepository
const taskRepository = {
  findAccessibleById: findAccessibleByIdMock,
} as unknown as TaskRepository
const projectService = { assertMember: assertMemberMock } as unknown as ProjectService
const storage = { deleteTaskAttachmentObject: deleteObjectMock } as unknown as StorageService
const transactions = {} as unknown as DatabaseTransactionService
const service = new TaskAttachmentService(
  repository,
  taskRepository,
  projectService,
  storage,
  transactions,
)

const baseTask: TaskRow = {
  id: 't1',
  userId: 'u1',
  projectId: 'p1',
  assigneeId: null,
  title: '任务',
  description: null,
  status: 'todo',
  priority: 'medium',
  dueAt: null,
  completedAt: null,
  createdAt: new Date('2027-01-01T00:00:00.000Z'),
  updatedAt: new Date('2027-01-01T00:00:00.000Z'),
}

const orphanedUpload: TaskAttachmentRow = {
  id: 'a1',
  taskId: 't1',
  uploaderId: null,
  objectKey: 'task-attachments/t1/u2/a.pdf',
  originalName: 'a.pdf',
  contentType: 'application/pdf',
  sizeBytes: 1024,
  createdAt: new Date('2027-01-01T00:00:00.000Z'),
}

beforeEach(() => {
  findByIdInTaskMock.mockReset()
  listByTaskMock.mockReset()
  deleteByIdInTaskMock.mockReset()
  findAccessibleByIdMock.mockReset()
  assertMemberMock.mockReset()
  deleteObjectMock.mockReset()
  deleteByIdInTaskMock.mockResolvedValue(true)
  deleteObjectMock.mockResolvedValue(true)
})

describe('TaskAttachmentService 上传者注销后（uploaderId 为 null）', () => {
  it('仅任务创建者或项目所有者可删除，普通成员被拒绝', async () => {
    findAccessibleByIdMock.mockResolvedValue(baseTask)
    findByIdInTaskMock.mockResolvedValue(orphanedUpload)

    await expect(service.remove('u2', 't1', 'a1')).rejects.toMatchObject({
      code: 'TASK_ATTACHMENT_DELETE_FORBIDDEN',
    })
    assertMemberMock.mockResolvedValue('member')
    await expect(service.remove('u2', 't1', 'a1')).rejects.toMatchObject({
      code: 'TASK_ATTACHMENT_DELETE_FORBIDDEN',
    })
    expect(deleteByIdInTaskMock).not.toHaveBeenCalled()

    await expect(service.remove('u1', 't1', 'a1')).resolves.toBeUndefined()
    expect(deleteByIdInTaskMock).toHaveBeenCalledWith('t1', 'a1')
  })

  it('任务创建者也为空时仅项目所有者可删除', async () => {
    findAccessibleByIdMock.mockResolvedValue({ ...baseTask, userId: null })
    findByIdInTaskMock.mockResolvedValue(orphanedUpload)
    assertMemberMock.mockResolvedValue('member')

    await expect(service.remove('u2', 't1', 'a1')).rejects.toMatchObject({
      code: 'TASK_ATTACHMENT_DELETE_FORBIDDEN',
    })

    assertMemberMock.mockResolvedValue('owner')
    await expect(service.remove('u3', 't1', 'a1')).resolves.toBeUndefined()
  })

  it('列表返回 uploaderId 为 null 且普通成员不可删除，创建者与项目所有者可删除', async () => {
    findAccessibleByIdMock.mockResolvedValue(baseTask)
    listByTaskMock.mockResolvedValue([orphanedUpload])

    const forCreator = await service.list('u1', 't1')
    expect(forCreator).toMatchObject([{ id: 'a1', uploaderId: null, canDelete: true }])

    const forMember = await service.list('u2', 't1')
    expect(forMember).toMatchObject([{ id: 'a1', uploaderId: null, canDelete: false }])

    assertMemberMock.mockResolvedValue('owner')
    const forOwner = await service.list('u3', 't1')
    expect(forOwner).toMatchObject([{ id: 'a1', uploaderId: null, canDelete: true }])
  })
})
