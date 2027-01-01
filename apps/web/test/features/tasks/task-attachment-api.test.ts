import { afterEach, describe, expect, it, vi } from 'vitest'
import { uploadTaskAttachment } from '@/features/tasks/task-attachment-api'

const envelope = (data: unknown) =>
  new Response(
    JSON.stringify({ code: 'SUCCESS', messageKey: 'common.ok', message: 'ok', data, timestamp: 1 }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('uploadTaskAttachment', () => {
  it('按扩展名规范 MIME 申请上传、直传并确认，不信任 file.type', async () => {
    let confirmUrl = ''
    let confirmBody: unknown
    let callCount = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const callIndex = callCount++
      if (callIndex === 0) {
        return envelope({
          uploadUrl: 'https://upload.test/put',
          objectKey: 'task-attachments/t1/u1/a.pdf',
          expiresIn: 300,
        })
      }
      if (callIndex === 1) {
        return new Response(null, { status: 200 })
      }
      const request = input instanceof Request ? input : new Request(String(input), init)
      confirmUrl = request.url
      confirmBody = await request.json()
      return envelope({
        id: 'a1',
        taskId: 't1',
        uploaderId: 'u1',
        originalName: 'a.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        createdAt: '2027-01-01T00:00:00.000Z',
        canDelete: true,
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const file = new File([new Uint8Array(1024)], 'a.pdf', { type: 'application/octet-stream' })

    await expect(uploadTaskAttachment('t1', file)).resolves.toMatchObject({ id: 'a1' })

    const uploadCall = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(uploadCall[0]).toBe('https://upload.test/put')
    expect(uploadCall[1]).toMatchObject({ method: 'PUT' })
    expect(new Headers(uploadCall[1].headers).get('Content-Type')).toBe('application/pdf')
    expect(confirmUrl).toContain('/api/tasks/t1/attachments')
    expect(confirmBody).toEqual({
      objectKey: 'task-attachments/t1/u1/a.pdf',
      originalName: 'a.pdf',
    })
  })

  it('直传失败抛 ApiError 并使用 uploadFailed 文案', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        envelope({
          uploadUrl: 'https://upload.test/put',
          objectKey: 'task-attachments/t1/u1/a.pdf',
          expiresIn: 300,
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
    vi.stubGlobal('fetch', fetchMock)
    const file = new File([new Uint8Array(1024)], 'a.pdf')
    await expect(uploadTaskAttachment('t1', file)).rejects.toMatchObject({
      code: 'TASK_ATTACHMENT_UPLOAD_FAILED',
      messageKey: 'tasks.attachments.uploadFailed',
      status: 403,
    })
  })

  it('扩展名不在白名单时直接拒绝且不发起请求', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const file = new File([new Uint8Array(16)], 'index.html', { type: 'text/html' })
    await expect(uploadTaskAttachment('t1', file)).rejects.toMatchObject({
      code: 'INVALID_TASK_ATTACHMENT_TYPE',
      messageKey: 'tasks.attachments.invalidType',
      status: 400,
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
