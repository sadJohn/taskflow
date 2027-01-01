import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaskAttachmentCleanupRepository } from '../../../src/modules/schedules/task-attachment-cleanup/task-attachment-cleanup.repository.js'
import { TaskAttachmentCleanupService } from '../../../src/modules/schedules/task-attachment-cleanup/task-attachment-cleanup.service.js'
import type { StorageService } from '../../../src/modules/storage/storage.service.js'

const listObjectKeys = vi.fn()
const isAttachmentsEnabled = vi.fn()
const listTaskAttachmentObjects = vi.fn()
const deleteTaskAttachmentObject = vi.fn()

const repository = { listObjectKeys } as unknown as TaskAttachmentCleanupRepository
const storage = {
  isAttachmentsEnabled,
  listTaskAttachmentObjects,
  deleteTaskAttachmentObject,
} as unknown as StorageService
const service = new TaskAttachmentCleanupService(repository, storage)

const now = new Date('2027-01-02T12:00:00.000Z')
const oldDate = new Date(now.getTime() - 25 * 3_600_000)
const freshDate = new Date(now.getTime() - 23 * 3_600_000)

beforeEach(() => {
  listObjectKeys.mockReset().mockResolvedValue([])
  isAttachmentsEnabled.mockReset().mockReturnValue(true)
  listTaskAttachmentObjects.mockReset().mockResolvedValue([])
  deleteTaskAttachmentObject.mockReset().mockResolvedValue(true)
})

describe('TaskAttachmentCleanupService', () => {
  it('只删除超过 24 小时且未被 task_attachment 引用的对象', async () => {
    listObjectKeys.mockResolvedValue(['task-attachments/t1/u1/keep.pdf'])
    listTaskAttachmentObjects.mockResolvedValue([
      { key: 'task-attachments/t1/u1/keep.pdf', lastModified: oldDate },
      { key: 'task-attachments/t1/u1/orphan-old.pdf', lastModified: oldDate },
      { key: 'task-attachments/t1/u1/orphan-fresh.pdf', lastModified: freshDate },
    ])

    await expect(service.run(now)).resolves.toEqual({ scanned: 3, deleted: 1 })
    expect(deleteTaskAttachmentObject).toHaveBeenCalledTimes(1)
    expect(deleteTaskAttachmentObject).toHaveBeenCalledWith('task-attachments/t1/u1/orphan-old.pdf')
  })

  it('私有桶未配置时直接跳过，不列举对象', async () => {
    isAttachmentsEnabled.mockReturnValue(false)
    await expect(service.run(now)).resolves.toEqual({ scanned: 0, deleted: 0 })
    expect(listTaskAttachmentObjects).not.toHaveBeenCalled()
    expect(deleteTaskAttachmentObject).not.toHaveBeenCalled()
  })
})
