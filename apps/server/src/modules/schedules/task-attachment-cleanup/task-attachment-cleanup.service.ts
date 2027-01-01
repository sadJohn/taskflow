import { Injectable } from '@nestjs/common'
import { StorageService } from '../../storage/storage.service.js'
import { TASK_ATTACHMENT_ORPHAN_RETENTION_MS } from '../schedule.constants.js'
import { TaskAttachmentCleanupRepository } from './task-attachment-cleanup.repository.js'

@Injectable()
export class TaskAttachmentCleanupService {
  constructor(
    private readonly repository: TaskAttachmentCleanupRepository,
    private readonly storage: StorageService,
  ) {}

  async run(now: Date): Promise<{ scanned: number; deleted: number }> {
    if (!this.storage.isAttachmentsEnabled()) return { scanned: 0, deleted: 0 }
    const referenced = new Set(await this.repository.listObjectKeys())
    const cutoff = now.getTime() - TASK_ATTACHMENT_ORPHAN_RETENTION_MS
    const objects = await this.storage.listTaskAttachmentObjects()
    let deleted = 0
    for (const object of objects) {
      if (object.lastModified.getTime() >= cutoff) continue
      if (referenced.has(object.key)) continue
      if (await this.storage.deleteTaskAttachmentObject(object.key)) deleted += 1
    }
    return { scanned: objects.length, deleted }
  }
}
