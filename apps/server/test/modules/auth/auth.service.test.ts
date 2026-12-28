import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigService } from '../../../src/config/config.service.js'
import { AuthService } from '../../../src/modules/auth/auth.service.js'

const { getSessionMock } = vi.hoisted(() => ({ getSessionMock: vi.fn() }))

// 避免加载真实 betterAuth/db 实例，仅验证会话结果到 SessionUser 的映射逻辑
vi.mock('../../../src/modules/auth/auth.js', () => ({
  auth: { api: { getSession: getSessionMock } },
}))

describe('AuthService', () => {
  const service = new AuthService({
    get: () => ['admin@example.com'],
  } as unknown as ConfigService)

  beforeEach(() => {
    getSessionMock.mockReset()
  })

  it('存在会话时映射为包含 id、email 与 isAdmin 的用户信息', async () => {
    getSessionMock.mockResolvedValue({
      user: { id: 'user-1', email: 'alice@example.com', name: 'Alice' },
      session: { id: 'session-1' },
    })

    await expect(service.getSession({ cookie: 'session=abc' })).resolves.toEqual({
      id: 'user-1',
      email: 'alice@example.com',
      isAdmin: false,
    })
  })

  it('管理员邮箱的会话 isAdmin 为 true', async () => {
    getSessionMock.mockResolvedValue({
      user: { id: 'admin-1', email: 'Admin@Example.com', name: 'Admin' },
      session: { id: 'session-2' },
    })

    await expect(service.getSession({ cookie: 'session=abc' })).resolves.toEqual({
      id: 'admin-1',
      email: 'Admin@Example.com',
      isAdmin: true,
    })
  })

  it('不存在会话时返回 null', async () => {
    getSessionMock.mockResolvedValue(null)

    await expect(service.getSession({})).resolves.toBeNull()
  })
})
