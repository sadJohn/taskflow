import { Injectable } from '@nestjs/common'
import { extractTaskImageObjectKeys } from '@repo/shared'
import { StorageService } from '../../storage/storage.service.js'
import { TASK_IMAGE_ORPHAN_RETENTION_MS } from '../schedule.constants.js'
import { TaskImageCleanupRepository } from './task-image-cleanup.repository.js'

@Injectable()
export class TaskImageCleanupService {
  constructor(
    private readonly repository: TaskImageCleanupRepository,
    private readonly storage: StorageService,
  ) {}

  async run(now: Date): Promise<{ scanned: number; deleted: number }> {
    if (!this.storage.isEnabled()) return { scanned: 0, deleted: 0 }
    const descriptions = await this.repository.listDescriptions()
    const referenced = new Set(descriptions.flatMap(extractTaskImageObjectKeys))
    const cutoff = now.getTime() - TASK_IMAGE_ORPHAN_RETENTION_MS
    const objects = await this.storage.listTaskImages()
    let deleted = 0
    for (const object of objects) {
      if (object.lastModified.getTime() >= cutoff) continue
      if (referenced.has(object.key)) continue
      if (await this.storage.deleteTaskImageObject(object.key)) deleted += 1
    }
    return { scanned: objects.length, deleted }
  }
}
