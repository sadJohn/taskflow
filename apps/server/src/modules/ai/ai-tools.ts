import type { ProjectListQuery } from '@repo/shared'
import {
  ErrorCode,
  type ProjectRole,
  type ProjectStatus,
  projectStatusSchema,
  type TaskListQuery,
  type TaskPriority,
  type TaskStatus,
  taskPrioritySchema,
  taskStatusSchema,
} from '@repo/shared'
import { type ToolSet, tool } from 'ai'
import { z } from 'zod'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import type { ProjectService } from '../projects/project.service.js'
import type { TaskService } from '../tasks/task.service.js'

export const AI_TOOL_NAMES = ['list_projects', 'get_project', 'list_tasks', 'get_task'] as const

export interface AssistantToolDeps {
  projects: ProjectService
  tasks: TaskService
}

export interface ListProjectsToolInput {
  status?: ProjectStatus
  limit?: number
}

export interface GetProjectToolInput {
  projectId: string
}

export interface ListTasksToolInput {
  status?: TaskStatus
  priority?: TaskPriority
  projectId?: string
  q?: string
  dueFrom?: string
  dueTo?: string
  limit?: number
}

export interface GetTaskToolInput {
  taskId: string
}

const PROJECT_DESCRIPTION_MAX_LENGTH = 200
const TASK_SUMMARY_DESCRIPTION_MAX_LENGTH = 300
const TASK_DETAIL_DESCRIPTION_MAX_LENGTH = 1000
const DEFAULT_TOOL_LIST_LIMIT = 20

export function truncateText(value: string | null, maxLength: number): string | null {
  if (value === null) return null
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value
}

function isNotFoundError(error: unknown): boolean {
  return error instanceof BusinessException && error.code === ErrorCode.NotFound
}

export async function executeListProjects(
  userId: string,
  input: ListProjectsToolInput,
  deps: AssistantToolDeps,
): Promise<{
  items: Array<{
    id: string
    name: string
    description: string | null
    status: ProjectStatus
    role: ProjectRole
    updatedAt: string
  }>
}> {
  const query: ProjectListQuery = {
    page: 1,
    pageSize: input.limit ?? DEFAULT_TOOL_LIST_LIMIT,
    sortBy: 'updatedAt',
    sortOrder: 'desc',
  }
  if (input.status !== undefined) query.status = input.status
  const { items } = await deps.projects.list(userId, query)
  return {
    items: items.map((project) => ({
      id: project.id,
      name: project.name,
      description: truncateText(project.description, PROJECT_DESCRIPTION_MAX_LENGTH),
      status: project.status,
      role: project.role,
      updatedAt: project.updatedAt,
    })),
  }
}

export async function executeGetProject(
  userId: string,
  input: GetProjectToolInput,
  deps: AssistantToolDeps,
): Promise<
  | {
      found: true
      project: {
        id: string
        name: string
        description: string | null
        status: ProjectStatus
        role: ProjectRole
        updatedAt: string
      }
      members: Array<{ name: string; email: string; role: ProjectRole }>
    }
  | { found: false }
> {
  try {
    const project = await deps.projects.get(userId, input.projectId)
    const members = await deps.projects.listMembers(userId, input.projectId)
    return {
      found: true,
      project: {
        id: project.id,
        name: project.name,
        description: truncateText(project.description, PROJECT_DESCRIPTION_MAX_LENGTH),
        status: project.status,
        role: project.role,
        updatedAt: project.updatedAt,
      },
      members: members.map((member) => ({
        name: member.name,
        email: member.email,
        role: member.role,
      })),
    }
  } catch (error) {
    if (isNotFoundError(error)) return { found: false }
    throw error
  }
}

export async function executeListTasks(
  userId: string,
  input: ListTasksToolInput,
  deps: AssistantToolDeps,
): Promise<{
  total: number
  items: Array<{
    id: string
    title: string
    status: TaskStatus
    priority: TaskPriority
    dueAt: string | null
    projectId: string | null
    assigneeId: string | null
    description: string | null
  }>
}> {
  const query: TaskListQuery = {
    page: 1,
    pageSize: input.limit ?? DEFAULT_TOOL_LIST_LIMIT,
    sortBy: 'dueAt',
    sortOrder: 'asc',
  }
  if (input.status !== undefined) query.status = input.status
  if (input.priority !== undefined) query.priority = input.priority
  if (input.projectId !== undefined) query.projectId = input.projectId
  if (input.q !== undefined) query.q = input.q
  if (input.dueFrom !== undefined) query.dueFrom = input.dueFrom
  if (input.dueTo !== undefined) query.dueTo = input.dueTo
  try {
    const { items, total } = await deps.tasks.list(userId, query)
    return {
      total,
      items: items.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        priority: task.priority,
        dueAt: task.dueAt,
        projectId: task.projectId,
        assigneeId: task.assigneeId,
        description: truncateText(task.description, TASK_SUMMARY_DESCRIPTION_MAX_LENGTH),
      })),
    }
  } catch (error) {
    if (isNotFoundError(error)) return { total: 0, items: [] }
    throw error
  }
}

export async function executeGetTask(
  userId: string,
  input: GetTaskToolInput,
  deps: AssistantToolDeps,
): Promise<
  | {
      found: true
      task: {
        id: string
        title: string
        description: string | null
        status: TaskStatus
        priority: TaskPriority
        dueAt: string | null
        projectId: string | null
        assigneeId: string | null
        createdAt: string
        updatedAt: string
      }
    }
  | { found: false }
> {
  try {
    const task = await deps.tasks.get(userId, input.taskId)
    return {
      found: true,
      task: {
        id: task.id,
        title: task.title,
        description: truncateText(task.description, TASK_DETAIL_DESCRIPTION_MAX_LENGTH),
        status: task.status,
        priority: task.priority,
        dueAt: task.dueAt,
        projectId: task.projectId,
        assigneeId: task.assigneeId,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      },
    }
  } catch (error) {
    if (isNotFoundError(error)) return { found: false }
    throw error
  }
}

const limitSchema = z.number().int().min(1).max(50).default(DEFAULT_TOOL_LIST_LIMIT)

const listProjectsInputSchema = z.object({
  status: projectStatusSchema.optional(),
  limit: limitSchema,
})

const getProjectInputSchema = z.object({
  projectId: z.string().min(1),
})

const listTasksInputSchema = z.object({
  status: taskStatusSchema.optional(),
  priority: taskPrioritySchema.optional(),
  projectId: z.string().min(1).optional(),
  q: z.string().min(1).optional(),
  dueFrom: z.iso.datetime({ offset: true }).optional(),
  dueTo: z.iso.datetime({ offset: true }).optional(),
  limit: limitSchema,
})

const getTaskInputSchema = z.object({
  taskId: z.string().min(1),
})

export function createAssistantTools(userId: string, deps: AssistantToolDeps): ToolSet {
  return {
    list_projects: tool({
      description: '查询当前用户可见的项目列表，可按状态筛选，返回项目基本信息。',
      inputSchema: listProjectsInputSchema,
      execute: (input) => executeListProjects(userId, input, deps),
    }),
    get_project: tool({
      description: '查询指定项目的详情与成员列表；无权限或不存在时返回 found=false。',
      inputSchema: getProjectInputSchema,
      execute: (input) => executeGetProject(userId, input, deps),
    }),
    list_tasks: tool({
      description: '查询当前用户可见的任务列表，可按状态、优先级、项目、关键词与截止时间范围筛选。',
      inputSchema: listTasksInputSchema,
      execute: (input) => executeListTasks(userId, input, deps),
    }),
    get_task: tool({
      description: '查询指定任务的详情；无权限或不存在时返回 found=false。',
      inputSchema: getTaskInputSchema,
      execute: (input) => executeGetTask(userId, input, deps),
    }),
  }
}
