import { describe, expect, it } from 'vitest'
import {
  buildAvatarObjectKey,
  isOwnedAvatarKey,
  toPublicImageUrl,
  validateAvatarMetadata,
} from '../../../src/modules/storage/avatar-storage.js'

describe('avatar-storage', () => {
  it('按用户目录生成对象 key', () => {
    expect(buildAvatarObjectKey('u1', 'id-1', 'image/webp')).toBe('avatars/u1/id-1.webp')
    expect(buildAvatarObjectKey('u1', 'id-1', 'image/jpeg')).toBe('avatars/u1/id-1.jpg')
  })

  it('仅允许当前用户目录下的合法对象 key', () => {
    expect(isOwnedAvatarKey('u1', 'avatars/u1/id-1.webp')).toBe(true)
    expect(isOwnedAvatarKey('u1', 'avatars/u2/id-1.webp')).toBe(false)
    expect(isOwnedAvatarKey('u1', 'avatars/u1/../u2/id-1.webp')).toBe(false)
    expect(isOwnedAvatarKey('u1', 'avatars/u1/a/b.webp')).toBe(false)
    expect(isOwnedAvatarKey('u1', 'avatars/u1/id.svg')).toBe(false)
  })

  it('校验头像元数据', () => {
    expect(validateAvatarMetadata({ contentLength: 1024, contentType: 'image/webp' })).toEqual({
      ok: true,
      contentType: 'image/webp',
    })
    expect(validateAvatarMetadata({ contentLength: 1024, contentType: 'text/html' })).toMatchObject(
      {
        ok: false,
        code: 'INVALID_AVATAR_TYPE',
      },
    )
    expect(
      validateAvatarMetadata({ contentLength: 512 * 1024 + 1, contentType: 'image/webp' }),
    ).toMatchObject({ ok: false, code: 'AVATAR_TOO_LARGE' })
    expect(validateAvatarMetadata({ contentLength: 0, contentType: 'image/webp' })).toMatchObject({
      ok: false,
      code: 'AVATAR_NOT_FOUND',
    })
  })

  it('拼接公共访问 URL', () => {
    expect(toPublicImageUrl(null, 'http://localhost:9000/taskflow-media')).toBeNull()
    expect(toPublicImageUrl('avatars/u1/a.webp', 'http://localhost:9000/taskflow-media/')).toBe(
      'http://localhost:9000/taskflow-media/avatars/u1/a.webp',
    )
    expect(toPublicImageUrl('avatars/u1/a.webp', undefined)).toBeNull()
  })

  it('外部头像绝对地址原样返回', () => {
    const githubUrl = 'https://avatars.githubusercontent.com/u/1?v=4'
    expect(toPublicImageUrl(githubUrl, 'http://localhost:9000/taskflow-media')).toBe(githubUrl)
    expect(toPublicImageUrl(githubUrl, undefined)).toBe(githubUrl)
  })
})
