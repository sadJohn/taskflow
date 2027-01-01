import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getPresence } from '@/features/presence/presence-api'
import {
  applyPresenceChange,
  clearPresenceScheduler,
  mergePresenceSnapshot,
  presenceKeys,
  useIsUserOnline,
  usePresenceSync,
} from '@/features/presence/presence-query'

vi.mock('@/features/presence/presence-api', () => ({ getPresence: vi.fn() }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const getPresenceMock = vi.mocked(getPresence)

function OverlappingSubscriptions() {
  usePresenceSync(['u1', 'u2'])
  usePresenceSync(['u1', 'u2', 'u3'])
  return null
}

function TargetsSync({ ids }: { ids: string[] }) {
  usePresenceSync(ids)
  return null
}

function SingleTargetSync() {
  usePresenceSync(['u1'])
  return null
}

function Avatar({ userId }: { userId: string }) {
  const online = useIsUserOnline(userId)
  return <span data-online={online} />
}

function AvatarWithSync({ userId, ids }: { userId: string; ids: string[] }) {
  usePresenceSync(ids)
  return <Avatar userId={userId} />
}

let container: HTMLDivElement | undefined
let root: Root | undefined
let queryClient: QueryClient

async function renderApp(app: React.ReactElement): Promise<void> {
  if (root) {
    await act(async () => root?.unmount())
    container?.remove()
  }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(<QueryClientProvider client={queryClient}>{app}</QueryClientProvider>)
  })
}

async function rerenderApp(app: React.ReactElement): Promise<void> {
  await act(async () => {
    root?.render(<QueryClientProvider client={queryClient}>{app}</QueryClientProvider>)
  })
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
  root = undefined
  container = undefined
  queryClient.clear()
  clearPresenceScheduler()
  getPresenceMock.mockReset()
})

describe('presence 缓存合并', () => {
  it('mergePresenceSnapshot 只覆盖本次查询的 id，其他用户状态保留', () => {
    const prev = new Set(['a1', 'a2'])
    const next = mergePresenceSnapshot(prev, ['a2', 'a3'], ['a3'])

    expect(next).toEqual(new Set(['a1', 'a3']))
    expect(prev).toEqual(new Set(['a1', 'a2']))
  })

  it('applyPresenceChange 更新单个用户且状态无变化时保持引用不变', () => {
    const initial = new Set(['b1'])
    queryClient.setQueryData(presenceKeys.all, initial)

    applyPresenceChange(queryClient, { userId: 'b1', online: true })
    expect(queryClient.getQueryData(presenceKeys.all)).toBe(initial)

    applyPresenceChange(queryClient, { userId: 'b1', online: false })
    expect(queryClient.getQueryData(presenceKeys.all)).toEqual(new Set())

    applyPresenceChange(queryClient, { userId: 'b2', online: true })
    expect(queryClient.getQueryData(presenceKeys.all)).toEqual(new Set(['b2']))
  })
})

describe('usePresenceSync 固定 key 与差量调度', () => {
  it('多个重叠订阅共享同一个 key，只发一次请求覆盖并集', async () => {
    getPresenceMock.mockResolvedValue({ onlineUserIds: ['u1', 'u3'] })

    await renderApp(<OverlappingSubscriptions />)

    await vi.waitFor(() => expect(getPresenceMock).toHaveBeenCalledTimes(1))
    expect(getPresenceMock).toHaveBeenCalledWith(['u1', 'u2', 'u3'])
    expect(queryClient.getQueryData(presenceKeys.all)).toEqual(new Set(['u1', 'u3']))
  })

  it('集合新增一人时只查询新增的 id，已有状态保留', async () => {
    getPresenceMock
      .mockResolvedValueOnce({ onlineUserIds: ['u1'] })
      .mockResolvedValueOnce({ onlineUserIds: ['u3'] })

    await renderApp(<TargetsSync ids={['u1', 'u2']} />)
    await vi.waitFor(() =>
      expect(queryClient.getQueryData(presenceKeys.all)).toEqual(new Set(['u1'])),
    )
    expect(getPresenceMock).toHaveBeenLastCalledWith(['u1', 'u2'])

    await rerenderApp(<TargetsSync ids={['u1', 'u2', 'u3']} />)
    await vi.waitFor(() => expect(getPresenceMock).toHaveBeenCalledTimes(2))
    expect(getPresenceMock.mock.calls).toEqual([[['u1', 'u2']], [['u3']]])
    await vi.waitFor(() =>
      expect(queryClient.getQueryData(presenceKeys.all)).toEqual(new Set(['u1', 'u3'])),
    )
  })

  it('缓存被回收后再次挂载会重新拉取全量目标', async () => {
    getPresenceMock.mockResolvedValue({ onlineUserIds: ['u1'] })

    await renderApp(<SingleTargetSync />)
    await vi.waitFor(() => expect(getPresenceMock).toHaveBeenCalledTimes(1))
    await act(async () => root?.unmount())
    queryClient.removeQueries({ queryKey: presenceKeys.all })
    await renderApp(<SingleTargetSync />)

    await vi.waitFor(() => expect(getPresenceMock).toHaveBeenCalledTimes(2))
    expect(getPresenceMock).toHaveBeenLastCalledWith(['u1'])
  })
})

describe('useIsUserOnline', () => {
  it('按单个用户订阅布尔值并响应 SSE 增量', async () => {
    getPresenceMock.mockResolvedValue({ onlineUserIds: ['v1'] })

    await renderApp(<AvatarWithSync userId="v1" ids={['v1', 'v2']} />)
    await vi.waitFor(() =>
      expect(container?.querySelector('span')?.getAttribute('data-online')).toBe('true'),
    )

    await act(async () => {
      applyPresenceChange(queryClient, { userId: 'v1', online: false })
      await vi.waitFor(() =>
        expect(container?.querySelector('span')?.getAttribute('data-online')).toBe('false'),
      )
    })
  })
})
