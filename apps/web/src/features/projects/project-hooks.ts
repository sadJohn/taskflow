import type { CreateProjectInput, ProjectListQuery, UpdateProjectInput } from '@repo/shared'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createProject,
  getProject,
  listProjects,
  removeProject,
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
    mutationFn: (input: CreateProjectInput) => createProject(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
  })
}

export function useUpdateProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateProjectInput }) =>
      updateProject(id, input),
    onSuccess: (updated, { id }) => {
      queryClient.setQueryData(projectKeys.detail(id), updated)
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() })
    },
  })
}

export function useDeleteProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => removeProject(id),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: projectKeys.detail(id) })
      return queryClient.invalidateQueries({ queryKey: projectKeys.lists() })
    },
  })
}
