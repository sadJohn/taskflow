import { describe, expect, it, vi } from 'vitest'
import type { SessionUser } from '../../../src/modules/auth/auth.service.js'
import { TaskAttachmentController } from '../../../src/modules/tasks/task-attachment.controller.js'
import type { TaskAttachmentService } from '../../../src/modules/tasks/task-attachment.service.js'

const user: SessionUser = { id: 'u1', email: 'u1@example.com', isAdmin: false }

describe('TaskAttachmentController', () => {
  it('把当前用户、taskId 与请求体透传给服务，删除返回 null', async () => {
    const service = {
      createUploadUrl: vi.fn(),
      confirmUpload: vi.fn(),
      list: vi.fn(),
      createDownloadUrl: vi.fn(),
      remove: vi.fn(),
    }
    const controller = new TaskAttachmentController(service as unknown as TaskAttachmentService)
    const upload = {
      uploadUrl: 'https://upload.test',
      objectKey: 'task-attachments/t1/u1/a.pdf',
      expiresIn: 300,
    }
    const dto = {
      id: 'a1',
      taskId: 't1',
      uploaderId: 'u1',
      originalName: 'a.pdf',
      contentType: 'application/pdf' as const,
      sizeBytes: 1024,
      createdAt: '2027-01-01T00:00:00.000Z',
      canDelete: true,
    }
    service.createUploadUrl.mockResolvedValue(upload)
    service.confirmUpload.mockResolvedValue(dto)
    service.list.mockResolvedValue([dto])
    service.createDownloadUrl.mockResolvedValue({ url: 'https://download.test', expiresIn: 300 })
    service.remove.mockResolvedValue(undefined)

    await expect(
      controller.createUploadUrl(user, 't1', { contentType: 'application/pdf', sizeBytes: 1024 }),
    ).resolves.toEqual(upload)
    expect(service.createUploadUrl).toHaveBeenCalledWith('u1', 't1', {
      contentType: 'application/pdf',
      sizeBytes: 1024,
    })

    await expect(
      controller.confirmUpload(user, 't1', {
        objectKey: 'task-attachments/t1/u1/a.pdf',
        originalName: 'a.pdf',
      }),
    ).resolves.toEqual(dto)
    expect(service.confirmUpload).toHaveBeenCalledWith('u1', 't1', {
      objectKey: 'task-attachments/t1/u1/a.pdf',
      originalName: 'a.pdf',
    })

    await expect(controller.list(user, 't1')).resolves.toEqual([dto])
    expect(service.list).toHaveBeenCalledWith('u1', 't1')

    await expect(controller.createDownloadUrl(user, 't1', 'a1')).resolves.toEqual({
      url: 'https://download.test',
      expiresIn: 300,
    })
    expect(service.createDownloadUrl).toHaveBeenCalledWith('u1', 't1', 'a1')

    await expect(controller.remove(user, 't1', 'a1')).resolves.toBeNull()
    expect(service.remove).toHaveBeenCalledWith('u1', 't1', 'a1')
  })
})
