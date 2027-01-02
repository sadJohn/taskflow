import type {
  AddProjectMemberInput,
  CreateProjectPayload,
  ProjectListQuery,
  TransferOwnershipInput,
  UpdateProjectInput,
} from '@repo/shared'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { dashboardKeys } from '@/features/dashboard/dashboard-hooks'
import { taskKeys } from '@/features/tasks/task-hooks'
import {
  addProjectMember,
  createProject,
  getProject,
  listProjectMembers,
  listProjects,
  removeProject,
  removeProjectMember,
  transferProjectOwnership,
  updateProject,
} from './project-api'

export const projectKeys = {
  all: ['projects'] as const,
  lists: () => [...projectKeys.all, 'list'] as const,
  list: (query: ProjectListQuery) => [...projectKeys.lists(), query] as const,
  detail: (id: string | null) => [...projectKeys.all, 'detail', id] as const,
  members: (projectId: string | null) => [...projectKeys.all, 'members', projectId] as const,
}

export function useProjectList(query: ProjectListQuery) {
  return useQuery({
    queryKey: projectKeys.list(query),
    queryFn: () => listProjects(query),
    placeholderData: keepPreviousData,
  })
}

export function useProject(id: string | null) {
  return useQuery({
    queryKey: projectKeys.detail(id),
    queryFn: () => getProject(id as string),
    enabled: id !== null,
  })
}

export function useCreateProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      input,
      idempotencyKey,
    }: {
      input: CreateProjectPayload
      idempotencyKey: string
    }) => createProject(input, idempotencyKey),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      ]),
  })
}

export function useUpdateProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateProjectInput }) =>
      updateProject(id, input),
    onSuccess: (updated, { id }) => {
      queryClient.setQueryData(projectKeys.detail(id), updated)
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      ])
    },
  })
}

export function useDeleteProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => removeProject(id),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: projectKeys.detail(id) })
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      ])
    },
  })
}

export function useProjectMembers(projectId: string | null) {
  return useQuery({
    queryKey: projectKeys.members(projectId),
    queryFn: () => listProjectMembers(projectId as string),
    enabled: projectId !== null,
  })
}

export function useAddProjectMember(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: AddProjectMemberInput) => addProjectMember(projectId, input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.members(projectId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
        // 成员变更会改变项目可见性与项目统计
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      ]),
  })
}

export function useRemoveProjectMember(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (userId: string) => removeProjectMember(projectId, userId),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.members(projectId) }),
        // 移除成员会将其在项目内负责的任务负责人置空，任务列表需重新拉取
        queryClient.invalidateQueries({ queryKey: taskKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      ]),
  })
}

export function useTransferProjectOwnership(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: TransferOwnershipInput) => transferProjectOwnership(projectId, input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.members(projectId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
      ]),
  })
}
