import { describe, expect, it, vi } from 'vitest'
import type { SessionUser } from '../../../src/modules/auth/auth.service.js'
import { TaskImageController } from '../../../src/modules/tasks/task-image.controller.js'
import type { TaskImageService } from '../../../src/modules/tasks/task-image.service.js'

const user: SessionUser = { id: 'u1', email: 'u1@example.com', isAdmin: false }

describe('TaskImageController', () => {
  it('把当前用户与请求体透传给服务', async () => {
    const service = { createUploadUrl: vi.fn(), confirmUpload: vi.fn() }
    const controller = new TaskImageController(service as unknown as TaskImageService)
    const upload = {
      uploadUrl: 'https://upload.test',
      objectKey: 'task-images/u1/a.png',
      expiresIn: 300,
    }
    service.createUploadUrl.mockResolvedValue(upload)
    service.confirmUpload.mockResolvedValue({ url: 'https://media.test/task-images/u1/a.png' })

    await expect(controller.createUploadUrl(user, { contentType: 'image/png' })).resolves.toEqual(
      upload,
    )
    expect(service.createUploadUrl).toHaveBeenCalledWith('u1', { contentType: 'image/png' })

    await expect(
      controller.confirmUpload(user, { objectKey: 'task-images/u1/a.png' }),
    ).resolves.toEqual({ url: 'https://media.test/task-images/u1/a.png' })
    expect(service.confirmUpload).toHaveBeenCalledWith('u1', { objectKey: 'task-images/u1/a.png' })
  })
})
