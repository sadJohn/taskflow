import type {
  AddProjectMemberInput,
  CreateProjectPayload,
  Paginated,
  ProjectDto,
  ProjectListQuery,
  ProjectMemberDto,
  TransferOwnershipInput,
  UpdateProjectInput,
} from '@repo/shared'
import { request } from '@/lib/api-client'

export function toProjectListSearchParams(query: ProjectListQuery): URLSearchParams {
  const params = new URLSearchParams()
  params.set('page', String(query.page))
  params.set('pageSize', String(query.pageSize))
  if (query.status) params.set('status', query.status)
  if (query.orgId) params.set('orgId', query.orgId)
  params.set('sortBy', query.sortBy)
  params.set('sortOrder', query.sortOrder)
  return params
}

export function listProjects(query: ProjectListQuery): Promise<Paginated<ProjectDto>> {
  return request<Paginated<ProjectDto>>('projects', {
    searchParams: toProjectListSearchParams(query),
  })
}

export function createProject(
  input: CreateProjectPayload,
  idempotencyKey: string,
): Promise<ProjectDto> {
  return request<ProjectDto>('projects', {
    method: 'POST',
    json: input,
    headers: { 'Idempotency-Key': idempotencyKey },
  })
}

export function getProject(id: string): Promise<ProjectDto> {
  return request<ProjectDto>(`projects/${encodeURIComponent(id)}`)
}

export function updateProject(id: string, input: UpdateProjectInput): Promise<ProjectDto> {
  return request<ProjectDto>(`projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    json: input,
  })
}

export async function removeProject(id: string): Promise<void> {
  await request<null>(`projects/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function listProjectMembers(projectId: string): Promise<ProjectMemberDto[]> {
  return request<ProjectMemberDto[]>(`projects/${encodeURIComponent(projectId)}/members`)
}

export function addProjectMember(
  projectId: string,
  input: AddProjectMemberInput,
): Promise<ProjectMemberDto> {
  return request<ProjectMemberDto>(`projects/${encodeURIComponent(projectId)}/members`, {
    method: 'POST',
    json: input,
  })
}

export async function removeProjectMember(projectId: string, userId: string): Promise<void> {
  await request<null>(
    `projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  )
}

export function transferProjectOwnership(
  projectId: string,
  input: TransferOwnershipInput,
): Promise<ProjectDto> {
  return request<ProjectDto>(`projects/${encodeURIComponent(projectId)}/transfer-ownership`, {
    method: 'POST',
    json: input,
  })
}
