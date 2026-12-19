import { describe, expect, it } from 'vitest'
import { canTransitionTaskStatus } from '../../src/utils/task-status.js'

describe('canTransitionTaskStatus', () => {
  it.each([
    ['todo', 'todo', true],
    ['todo', 'in_progress', true],
    ['todo', 'completed', true],
    ['in_progress', 'in_progress', true],
    ['in_progress', 'completed', true],
    ['in_progress', 'todo', false],
    ['completed', 'completed', true],
    ['completed', 'in_progress', true],
    ['completed', 'todo', false],
  ] as const)('%s -> %s 期望 %s', (from, to, expected) => {
    expect(canTransitionTaskStatus(from, to)).toBe(expected)
  })
})
