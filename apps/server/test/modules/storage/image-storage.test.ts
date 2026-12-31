import { describe, expect, it } from 'vitest'
import { isExternalImageUrl, toPublicImageUrl } from '../../../src/modules/storage/image-storage.js'

describe('image-storage', () => {
  it('拼接公共访问 URL', () => {
    expect(toPublicImageUrl(null, 'http://localhost:9000/taskflow-media')).toBeNull()
    expect(toPublicImageUrl('avatars/u1/a.webp', 'http://localhost:9000/taskflow-media/')).toBe(
      'http://localhost:9000/taskflow-media/avatars/u1/a.webp',
    )
    expect(toPublicImageUrl('avatars/u1/a.webp', undefined)).toBeNull()
  })

  it('外部绝对地址原样返回', () => {
    const githubUrl = 'https://avatars.githubusercontent.com/u/1?v=4'
    expect(toPublicImageUrl(githubUrl, 'http://localhost:9000/taskflow-media')).toBe(githubUrl)
    expect(toPublicImageUrl(githubUrl, undefined)).toBe(githubUrl)
    expect(isExternalImageUrl(githubUrl)).toBe(true)
    expect(isExternalImageUrl('avatars/u1/a.webp')).toBe(false)
  })
})
