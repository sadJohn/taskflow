import { describe, expect, it, vi } from 'vitest'
import type { MeService } from '../../../src/modules/me/me.service.js'
import { UsersController } from '../../../src/modules/me/users.controller.js'

const user = { id: 'u9', email: 'u9@example.com', isAdmin: false }

describe('UsersController', () => {
  it('getBatch 解析 userIds 去重去空后交给服务，并包装为 { users }', async () => {
    const service = {
      listUserSummaries: vi.fn().mockResolvedValue([
        { id: 'u1', name: '张三', imageUrl: null },
        { id: 'u2', name: '李四', imageUrl: 'http://media.test/avatars/u2/a.webp' },
        { id: 'u3', name: '王五', imageUrl: null },
      ]),
    }
    const controller = new UsersController(service as unknown as MeService)

    await expect(controller.getBatch(user, { userIds: 'u1,u2,,u2,u3' })).resolves.toEqual({
      users: [
        { id: 'u1', name: '张三', imageUrl: null },
        { id: 'u2', name: '李四', imageUrl: 'http://media.test/avatars/u2/a.webp' },
        { id: 'u3', name: '王五', imageUrl: null },
      ],
    })
    expect(service.listUserSummaries).toHaveBeenCalledWith('u9', ['u1', 'u2', 'u3'])
  })
})
