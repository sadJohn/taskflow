import { describe, expect, it, vi } from 'vitest'
import type { SessionUser } from '../../../src/modules/auth/auth.service.js'
import { ProjectController } from '../../../src/modules/projects/project.controller.js'
import type { ProjectService } from '../../../src/modules/projects/project.service.js'

const user: SessionUser = { id: 'u1', email: 'u1@example.com' }

function setup() {
  const service = { create: vi.fn() }
  const controller = new ProjectController(service as unknown as ProjectService)
  return { controller, service }
}

describe('ProjectController.create', () => {
  it('把当前用户、Idempotency-Key 与请求体传给服务', async () => {
    const { controller, service } = setup()
    const body = { name: '项目', status: 'active' as const }
    const result = { id: 'p1' }
    service.create.mockResolvedValue(result)

    await expect(controller.create(user, 'key-1', body)).resolves.toBe(result)
    expect(service.create).toHaveBeenCalledWith('u1', body, 'key-1')
  })

  it('未提供 Idempotency-Key 时透传 undefined', async () => {
    const { controller, service } = setup()
    const body = { name: '项目', status: 'active' as const }
    service.create.mockResolvedValue({ id: 'p1' })

    await controller.create(user, undefined, body)
    expect(service.create).toHaveBeenCalledWith('u1', body, undefined)
  })
})
