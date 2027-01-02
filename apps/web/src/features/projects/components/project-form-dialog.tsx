import { zodResolver } from '@hookform/resolvers/zod'
import {
  PERSONAL_ORGANIZATION_FILTER,
  PROJECT_STATUSES,
  type ProjectDto,
  type ProjectStatus,
} from '@repo/shared'
import { Loader2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useOrganizations } from '@/features/organizations/organization-hooks'
import type { TranslationKey } from '@/i18n'
import { type PendingSubmission, resolveIdempotencyKey } from '@/lib/idempotency'
import { toastError, toastSuccess } from '@/lib/utils'
import {
  emptyProjectFormValues,
  type ProjectFormInput,
  type ProjectFormValues,
  projectFormSchema,
  projectToFormValues,
  toCreateProjectInput,
  toUpdateProjectInput,
} from '../project-form'
import { useCreateProject, useUpdateProject } from '../project-hooks'

const STATUS_LABEL_KEYS: Record<ProjectStatus, TranslationKey> = {
  active: 'projects.status.active',
  archived: 'projects.status.archived',
}

interface ProjectFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  project?: ProjectDto
  defaultStatus?: ProjectStatus
}

export function ProjectFormDialog({
  open,
  onOpenChange,
  project,
  defaultStatus,
}: ProjectFormDialogProps) {
  const { t } = useTranslation()
  const createMutation = useCreateProject()
  const updateMutation = useUpdateProject()
  const isEdit = project !== undefined
  // 组织列表加载失败不阻塞个人项目创建，退化为仅提供「个人项目」选项
  const { data: organizations = [] } = useOrganizations()
  const pendingKeyRef = useRef<PendingSubmission | null>(null)

  const form = useForm<ProjectFormInput, unknown, ProjectFormValues>({
    resolver: zodResolver(projectFormSchema),
    defaultValues: project
      ? projectToFormValues(project)
      : { ...emptyProjectFormValues, status: defaultStatus ?? 'active' },
  })
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isSubmitting },
  } = form

  useEffect(() => {
    if (open) {
      reset(
        project
          ? projectToFormValues(project)
          : { ...emptyProjectFormValues, status: defaultStatus ?? 'active' },
      )
    }
  }, [open, project, defaultStatus, reset])

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (project) {
        await updateMutation.mutateAsync({ id: project.id, input: toUpdateProjectInput(values) })
        toastSuccess('projects.toast.updated')
      } else {
        const input = toCreateProjectInput(values)
        const submission = resolveIdempotencyKey(pendingKeyRef.current, JSON.stringify(input))
        pendingKeyRef.current = submission
        await createMutation.mutateAsync({ input, idempotencyKey: submission.key })
        pendingKeyRef.current = null
        toastSuccess('projects.toast.created')
      }
      onOpenChange(false)
    } catch (error) {
      // 失败时保留弹窗以便重试，业务错误按后端 messageKey 本地化展示
      toastError(error)
    }
  })

  const isPending = isSubmitting || createMutation.isPending || updateMutation.isPending
  const ownershipLabel = project?.orgId
    ? (organizations.find((organization) => organization.id === project.orgId)?.name ??
      project.orgId)
    : t('projects.form.spacePersonal')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader className="gap-2">
          <DialogTitle>
            {t(isEdit ? 'projects.form.editTitle' : 'projects.form.createTitle')}
          </DialogTitle>
          <DialogDescription>{t('projects.form.dialogHint')}</DialogDescription>
        </DialogHeader>

        <form className="mt-4 grid gap-4" onSubmit={onSubmit} noValidate>
          <div className="grid gap-2">
            <Label htmlFor="project-form-name">{t('projects.form.name')}</Label>
            <Input
              id="project-form-name"
              placeholder={t('projects.form.namePlaceholder')}
              {...register('name')}
            />
            {errors.name?.message ? (
              <p className="text-xs text-destructive" role="alert">
                {t(errors.name.message as TranslationKey)}
              </p>
            ) : null}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="project-form-description">{t('projects.form.description')}</Label>
            <Textarea
              id="project-form-description"
              placeholder={t('projects.form.descriptionPlaceholder')}
              rows={4}
              {...register('description')}
            />
            {errors.description?.message ? (
              <p className="text-xs text-destructive" role="alert">
                {t(errors.description.message as TranslationKey)}
              </p>
            ) : null}
          </div>

          {isEdit ? (
            <div className="grid gap-2">
              <Label>{t('projects.form.space')}</Label>
              <p className="rounded-md border border-input px-3 py-2 text-sm text-muted-foreground">
                {ownershipLabel}
              </p>
            </div>
          ) : (
            <div className="grid gap-2">
              <Label htmlFor="project-form-space">{t('projects.form.space')}</Label>
              <Controller
                control={control}
                name="orgId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="project-form-space" onBlur={field.onBlur}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={PERSONAL_ORGANIZATION_FILTER}>
                        {t('projects.form.spacePersonal')}
                      </SelectItem>
                      {organizations.map((organization) => (
                        <SelectItem key={organization.id} value={organization.id}>
                          {organization.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.orgId?.message ? (
                <p className="text-xs text-destructive" role="alert">
                  {t(errors.orgId.message as TranslationKey)}
                </p>
              ) : null}
            </div>
          )}

          <div className="grid gap-2">
            <Label htmlFor="project-form-status">{t('projects.form.status')}</Label>
            <Controller
              control={control}
              name="status"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="project-form-status" onBlur={field.onBlur}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROJECT_STATUSES.map((status) => (
                      <SelectItem key={status} value={status}>
                        {t(STATUS_LABEL_KEYS[status])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.status?.message ? (
              <p className="text-xs text-destructive" role="alert">
                {t(errors.status.message as TranslationKey)}
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t('common.cancel')}</Button>
            </DialogClose>
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t(isEdit ? 'projects.form.submitEdit' : 'projects.form.submitCreate')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
