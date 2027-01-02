import { zodResolver } from '@hookform/resolvers/zod'
import type { OrganizationDto } from '@repo/shared'
import { Loader2 } from 'lucide-react'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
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
import { Textarea } from '@/components/ui/textarea'
import type { TranslationKey } from '@/i18n'
import { toastError, toastSuccess } from '@/lib/utils'
import {
  emptyOrganizationFormValues,
  type OrganizationFormValues,
  organizationFormSchema,
  organizationToFormValues,
  toCreateOrganizationInput,
  toUpdateOrganizationInput,
} from '../organization-form'
import { useCreateOrganization, useUpdateOrganization } from '../organization-hooks'

interface OrganizationFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  organization?: OrganizationDto
}

export function OrganizationFormDialog({
  open,
  onOpenChange,
  organization,
}: OrganizationFormDialogProps) {
  const { t } = useTranslation()
  const createMutation = useCreateOrganization()
  const updateMutation = useUpdateOrganization()
  const isEdit = organization !== undefined

  const form = useForm<OrganizationFormValues>({
    resolver: zodResolver(organizationFormSchema),
    defaultValues: organization
      ? organizationToFormValues(organization)
      : { ...emptyOrganizationFormValues },
  })
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = form

  useEffect(() => {
    if (open) {
      reset(
        organization ? organizationToFormValues(organization) : { ...emptyOrganizationFormValues },
      )
    }
  }, [open, organization, reset])

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (organization) {
        await updateMutation.mutateAsync({
          id: organization.id,
          input: toUpdateOrganizationInput(values),
        })
      } else {
        await createMutation.mutateAsync(toCreateOrganizationInput(values))
      }
      toastSuccess('organizations.toast.saved')
      onOpenChange(false)
    } catch (error) {
      // 失败时保留弹窗以便重试，业务错误按后端 messageKey 本地化展示
      toastError(error)
    }
  })

  const isPending = isSubmitting || createMutation.isPending || updateMutation.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader className="gap-2">
          <DialogTitle>
            {t(isEdit ? 'organizations.form.editTitle' : 'organizations.form.createTitle')}
          </DialogTitle>
          <DialogDescription>{t('organizations.form.dialogHint')}</DialogDescription>
        </DialogHeader>

        <form className="mt-4 grid gap-4" onSubmit={onSubmit} noValidate>
          <div className="grid gap-2">
            <Label htmlFor="organization-form-name">{t('organizations.form.name')}</Label>
            <Input
              id="organization-form-name"
              placeholder={t('organizations.form.namePlaceholder')}
              {...register('name')}
            />
            {errors.name?.message ? (
              <p className="text-xs text-destructive" role="alert">
                {t(errors.name.message as TranslationKey)}
              </p>
            ) : null}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="organization-form-description">
              {t('organizations.form.description')}
            </Label>
            <Textarea
              id="organization-form-description"
              placeholder={t('organizations.form.descriptionPlaceholder')}
              rows={4}
              {...register('description')}
            />
            {errors.description?.message ? (
              <p className="text-xs text-destructive" role="alert">
                {t(errors.description.message as TranslationKey)}
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t('common.cancel')}</Button>
            </DialogClose>
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t(isEdit ? 'organizations.form.submitEdit' : 'organizations.form.submitCreate')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
