import type { ActivityDto } from '@repo/shared'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ActivityList } from '@/features/activities/components/activity-list'
import { changeLanguage } from '@/i18n'

const deletedActorActivity: ActivityDto = {
  id: 'a1',
  projectId: null,
  taskId: 't1',
  actorId: null,
  actorName: null,
  type: 'task_created',
  data: { taskId: 't1', title: '历史任务' },
  createdAt: '2027-01-01T00:00:00.000Z',
}

let container: HTMLDivElement
let root: Root

beforeEach(async () => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await changeLanguage('zh-CN')
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
})

describe('ActivityList 已注销操作者', () => {
  it('actorId / actorName 为 null 时显示已注销用户且不抛错', async () => {
    await act(async () => {
      root.render(<ActivityList activities={[deletedActorActivity]} />)
    })

    expect(container.textContent).toContain('已注销用户')
    expect(container.textContent).toContain('历史任务')
  })

  it('英文语言包下显示 Deleted user', async () => {
    await changeLanguage('en-US')
    await act(async () => {
      root.render(<ActivityList activities={[deletedActorActivity]} />)
    })

    expect(container.textContent).toContain('Deleted user')
  })
})
