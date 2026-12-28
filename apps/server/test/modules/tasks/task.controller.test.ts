import { describe, expect, it, vi } from 'vitest'
import type { SessionUser } from '../../../src/modules/auth/auth.service.js'
import { TaskController } from '../../../src/modules/tasks/task.controller.js'
import type { TaskService } from '../../../src/modules/tasks/task.service.js'

const user: SessionUser = { id: 'u1', email: 'u1@example.com', isAdmin: false }

function setup() {
  const service = { create: vi.fn() }
  const controller = new TaskController(service as unknown as TaskService)
  return { controller, service }
}

describe('TaskController.create', () => {
  it('把当前用户、Idempotency-Key 与请求体传给服务', async () => {
    const { controller, service } = setup()
    const body = { title: '任务', status: 'todo' as const, priority: 'medium' as const }
    const result = { id: 't1' }
    service.create.mockResolvedValue(result)

    await expect(controller.create(user, 'key-1', body)).resolves.toBe(result)
    expect(service.create).toHaveBeenCalledWith('u1', body, 'key-1')
  })

  it('未提供 Idempotency-Key 时透传 undefined', async () => {
    const { controller, service } = setup()
    const body = { title: '任务', status: 'todo' as const, priority: 'medium' as const }
    service.create.mockResolvedValue({ id: 't1' })

    await controller.create(user, undefined, body)
    expect(service.create).toHaveBeenCalledWith('u1', body, undefined)
  })
})
