import type { TaskStatus } from '../schemas/task.js'

const ALLOWED_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  todo: ['todo', 'in_progress', 'completed'],
  in_progress: ['in_progress', 'completed'],
  completed: ['completed', 'in_progress'],
}

export function canTransitionTaskStatus(from: TaskStatus, to: TaskStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to)
}
