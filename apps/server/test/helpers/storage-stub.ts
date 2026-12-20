import type { StorageService } from '../../src/modules/storage/storage.service.js'

export const storageStub = {
  toPublicUrl: (key: string | null) => (key ? `http://media.test/${key}` : null),
  tryDeleteObject: async () => undefined,
} as unknown as StorageService
