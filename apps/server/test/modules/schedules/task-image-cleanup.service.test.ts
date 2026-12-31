import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaskImageCleanupRepository } from '../../../src/modules/schedules/task-image-cleanup/task-image-cleanup.repository.js'
import { TaskImageCleanupService } from '../../../src/modules/schedules/task-image-cleanup/task-image-cleanup.service.js'
import type { StorageService } from '../../../src/modules/storage/storage.service.js'

const listDescriptions = vi.fn()
const isEnabled = vi.fn()
const listTaskImages = vi.fn()
const deleteTaskImageObject = vi.fn()

const repository = { listDescriptions } as unknown as TaskImageCleanupRepository
const storage = {
  isEnabled,
  listTaskImages,
  deleteTaskImageObject,
} as unknown as StorageService
const service = new TaskImageCleanupService(repository, storage)

const now = new Date('2026-12-19T12:00:00.000Z')
const oldDate = new Date(now.getTime() - 8 * 86_400_000)
const freshDate = new Date(now.getTime() - 6 * 86_400_000)

beforeEach(() => {
  listDescriptions.mockReset().mockResolvedValue([])
  isEnabled.mockReset().mockReturnValue(true)
  listTaskImages.mockReset().mockResolvedValue([])
  deleteTaskImageObject.mockReset().mockResolvedValue(true)
})

describe('TaskImageCleanupService', () => {
  it('只删除超过 7 天且未被任何任务描述引用的对象', async () => {
    listDescriptions.mockResolvedValue([
      '![a](http://localhost:9000/taskflow-media/task-images/u1/keep.png)',
    ])
    listTaskImages.mockResolvedValue([
      { key: 'task-images/u1/keep.png', lastModified: oldDate },
      { key: 'task-images/u1/orphan-old.jpg', lastModified: oldDate },
      { key: 'task-images/u1/orphan-fresh.png', lastModified: freshDate },
    ])

    await expect(service.run(now)).resolves.toEqual({ scanned: 3, deleted: 1 })
    expect(deleteTaskImageObject).toHaveBeenCalledTimes(1)
    expect(deleteTaskImageObject).toHaveBeenCalledWith('task-images/u1/orphan-old.jpg')
  })

  it('存储未配置时直接跳过，不列举对象', async () => {
    isEnabled.mockReturnValue(false)
    await expect(service.run(now)).resolves.toEqual({ scanned: 0, deleted: 0 })
    expect(listTaskImages).not.toHaveBeenCalled()
    expect(deleteTaskImageObject).not.toHaveBeenCalled()
  })
})
