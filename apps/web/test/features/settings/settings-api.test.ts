import type { AvatarUploadUrlDto, UserProfileDto } from '@repo/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  confirmAvatar,
  createAvatarUploadUrl,
  deleteAccount,
  updateProfile,
  uploadAvatarObject,
} from '@/features/settings/settings-api'
import { ApiError } from '@/lib/api-error'

const envelope = (data: unknown) =>
  new Response(
    JSON.stringify({ code: 'SUCCESS', messageKey: 'common.ok', message: 'ok', data, timestamp: 1 }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )

function readRequest(call: unknown[] | undefined): Request {
  if (!call) throw new Error('fetch 未被调用')
  const [input, init] = call as [RequestInfo | URL, RequestInit | undefined]
  return input instanceof Request ? input : new Request(String(input), init)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const profile: UserProfileDto = {
  id: 'u1',
  email: 'user@example.com',
  name: '张三',
  imageUrl: null,
  hasPassword: true,
  isAdmin: false,
}

describe('settings-api', () => {
  it('updateProfile 请求 PATCH /api/me', async () => {
    let body: unknown
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(String(input))
      body = await request.json()
      return envelope({ ...profile, name: '李四' })
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(updateProfile({ name: '李四' })).resolves.toMatchObject({ name: '李四' })
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('PATCH')
    expect(request.url).toBe('http://localhost:3000/api/me')
    expect(body).toEqual({ name: '李四' })
  })

  it('createAvatarUploadUrl 请求 POST /api/me/avatar/upload-url', async () => {
    const data: AvatarUploadUrlDto = {
      uploadUrl: 'http://localhost:9000/taskflow-media/avatars/u1/a.webp?sig=1',
      objectKey: 'avatars/u1/a.webp',
      expiresIn: 300,
    }
    let body: unknown
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(String(input))
      body = await request.json()
      return envelope(data)
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(createAvatarUploadUrl({ contentType: 'image/webp' })).resolves.toEqual(data)
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('POST')
    expect(request.url).toBe('http://localhost:3000/api/me/avatar/upload-url')
    expect(body).toEqual({ contentType: 'image/webp' })
  })

  it('confirmAvatar 请求 PUT /api/me/avatar', async () => {
    let body: unknown
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(String(input))
      body = await request.json()
      return envelope({
        ...profile,
        imageUrl: 'http://localhost:9000/taskflow-media/avatars/u1/a.webp',
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(confirmAvatar({ objectKey: 'avatars/u1/a.webp' })).resolves.toMatchObject({
      imageUrl: 'http://localhost:9000/taskflow-media/avatars/u1/a.webp',
    })
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('PUT')
    expect(request.url).toBe('http://localhost:3000/api/me/avatar')
    expect(body).toEqual({ objectKey: 'avatars/u1/a.webp' })
  })

  it('deleteAccount 请求 DELETE /api/me 并携带 JSON body', async () => {
    let body: unknown
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(String(input))
      body = await request.json()
      return envelope(null)
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(deleteAccount({ confirmEmail: 'a@b.com' })).resolves.toBeNull()
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('DELETE')
    expect(request.url).toBe('http://localhost:3000/api/me')
    expect(body).toEqual({ confirmEmail: 'a@b.com' })
  })

  it('uploadAvatarObject 直传 PUT 到给定 URL 并携带 Content-Type', async () => {
    const blob = new Blob(['x'], { type: 'image/webp' })
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(null, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await uploadAvatarObject('http://localhost:9000/taskflow-media/avatars/u1/a.webp?sig=1', blob)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('http://localhost:9000/taskflow-media/avatars/u1/a.webp?sig=1')
    expect(init.method).toBe('PUT')
    expect(init.headers).toEqual({ 'Content-Type': 'image/webp' })
    expect(init.body).toBe(blob)
  })

  it('uploadAvatarObject 非 2xx 时抛出 ApiError', async () => {
    const blob = new Blob(['x'], { type: 'image/webp' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(null, { status: 403 })))

    const error = await uploadAvatarObject('http://localhost:9000/upload', blob).catch(
      (caught: unknown) => caught,
    )
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      code: 'AVATAR_UPLOAD_FAILED',
      messageKey: 'settings.avatar.uploadFailed',
      status: 403,
    })
  })
})
