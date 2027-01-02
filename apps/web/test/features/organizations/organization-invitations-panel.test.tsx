import type { OrganizationDto, OrganizationInvitationDto } from '@repo/shared'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrganizationInvitationsPanel } from '@/features/organizations/components/organization-invitations-panel'
import { buildInvitationLink } from '@/features/organizations/organization-form'
import { formatDateTime } from '@/features/tasks/task-format'
import { changeLanguage } from '@/i18n'

const listMock = vi.hoisted(() => vi.fn())
const createMutateAsyncMock = vi.hoisted(() => vi.fn())
const revokeMutateAsyncMock = vi.hoisted(() => vi.fn())
const toastErrorMock = vi.hoisted(() => vi.fn())
const toastSuccessMock = vi.hoisted(() => vi.fn())

vi.mock('@/features/organizations/organization-hooks', () => ({
  useOrganizationInvitations: listMock,
  useCreateOrganizationInvitation: () => ({
    isPending: false,
    mutateAsync: createMutateAsyncMock,
  }),
  useRevokeOrganizationInvitation: () => ({
    isPending: false,
    mutateAsync: revokeMutateAsyncMock,
  }),
}))
vi.mock('@/lib/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/utils')>()
  return { ...actual, toastError: toastErrorMock, toastSuccess: toastSuccessMock }
})

const organization: OrganizationDto = {
  id: 'o1',
  name: '徒步群',
  description: '周末一起爬山',
  role: 'owner',
  createdAt: '2027-01-02T10:00:00.000Z',
  updatedAt: '2027-01-02T10:00:00.000Z',
}

const invitation: OrganizationInvitationDto = {
  id: 'i1',
  orgId: 'o1',
  token: 'abc_DEF-123',
  status: 'pending',
  expiresAt: '2027-01-09T10:00:00.000Z',
  createdAt: '2027-01-02T10:00:00.000Z',
  inviterId: 'u1',
  inviterName: '张三',
}

let container: HTMLDivElement
let root: Root
const writeTextMock = vi.fn()

function mockList(data: OrganizationInvitationDto[] = []) {
  listMock.mockReturnValue({
    data,
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  })
}

async function render(org: OrganizationDto = organization) {
  await act(async () => {
    root.render(<OrganizationInvitationsPanel organization={org} />)
  })
}

function findButton(label: string, scope: ParentNode = container): HTMLButtonElement | undefined {
  return [...scope.querySelectorAll('button')].find((button) => button.textContent?.includes(label))
}

beforeEach(async () => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await changeLanguage('zh-CN')
  listMock.mockReset()
  createMutateAsyncMock.mockReset().mockResolvedValue(invitation)
  revokeMutateAsyncMock.mockReset().mockResolvedValue(undefined)
  toastErrorMock.mockReset()
  toastSuccessMock.mockReset()
  writeTextMock.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: writeTextMock },
    configurable: true,
  })
  mockList()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
  vi.restoreAllMocks()
})

describe('OrganizationInvitationsPanel', () => {
  it('owner 可生成邀请链接，生成后显示完整链接与复制按钮', async () => {
    await render()
    const generate = findButton('生成邀请链接')
    expect(generate).toBeDefined()

    await act(async () => {
      generate?.click()
    })
    await act(async () => {})

    expect(createMutateAsyncMock).toHaveBeenCalledTimes(1)
    const link = buildInvitationLink(window.location.origin, invitation.token)
    const linkInput = container.querySelector<HTMLInputElement>('input[readonly]')
    expect(linkInput?.value).toBe(link)
    expect(findButton('复制')).toBeDefined()
  })

  it('点击复制将完整链接写入剪贴板并提示成功', async () => {
    await render()
    await act(async () => {
      findButton('生成邀请链接')?.click()
    })
    await act(async () => {})
    toastSuccessMock.mockClear()

    const copy = findButton('复制')
    await act(async () => {
      copy?.click()
    })
    await act(async () => {})

    expect(writeTextMock).toHaveBeenCalledWith(
      buildInvitationLink(window.location.origin, invitation.token),
    )
    expect(toastSuccessMock).toHaveBeenCalledTimes(1)
    expect(toastSuccessMock).toHaveBeenCalledWith('organizations.invitations.copied')
  })

  it('剪贴板不可用时提示复制失败', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    await render()
    await act(async () => {
      findButton('生成邀请链接')?.click()
    })
    await act(async () => {})
    await act(async () => {
      findButton('复制')?.click()
    })
    await act(async () => {})

    expect(writeTextMock).not.toHaveBeenCalled()
    expect(toastErrorMock).toHaveBeenCalledWith('organizations.invitations.copyFailed')
  })

  it('列出待接受邀请（含时间与复制），每条撤销按钮调用撤销并提示成功', async () => {
    mockList([invitation])
    await render()

    expect(container.textContent).toContain(formatDateTime(invitation.createdAt, 'zh-CN'))
    expect(container.textContent).toContain(formatDateTime(invitation.expiresAt, 'zh-CN'))

    const copyButtons = [...container.querySelectorAll('button')].filter((button) =>
      button.textContent?.includes('复制'),
    )
    expect(copyButtons.length).toBeGreaterThan(0)
    await act(async () => {
      copyButtons[0]?.click()
    })
    await act(async () => {})
    expect(writeTextMock).toHaveBeenCalledWith(
      buildInvitationLink(window.location.origin, invitation.token),
    )

    const revoke = findButton('撤销')
    expect(revoke).toBeDefined()
    await act(async () => {
      revoke?.click()
    })
    await act(async () => {})

    expect(revokeMutateAsyncMock).toHaveBeenCalledWith('i1')
    expect(toastSuccessMock).toHaveBeenCalledWith('organizations.toast.invitationRevoked')
  })

  it('撤销失败时 toast 错误', async () => {
    revokeMutateAsyncMock.mockRejectedValue(new Error('network'))
    mockList([invitation])
    await render()

    await act(async () => {
      findButton('撤销')?.click()
    })
    await act(async () => {})

    expect(toastErrorMock).toHaveBeenCalledTimes(1)
    expect(toastSuccessMock).not.toHaveBeenCalled()
  })

  it('非 owner 不渲染邀请面板且不查询邀请列表', async () => {
    await render({ ...organization, role: 'member' })
    expect(container.innerHTML).toBe('')
    expect(listMock).not.toHaveBeenCalled()
  })
})
