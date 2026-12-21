import { zodResolver } from '@hookform/resolvers/zod'
import type { UserProfileDto } from '@repo/shared'
import { Loader2 } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { UserAvatar } from '@/components/user-avatar'
import { translateKey } from '@/i18n'
import { cn, toastError, toastSuccess } from '@/lib/utils'
import { AVATAR_INPUT_MAX_BYTES, validateAvatarFile } from '../avatar-image'
import { type ProfileFormValues, profileFormSchema } from '../settings-forms'
import { useUpdateProfile, useUploadAvatar } from '../settings-hooks'
import { AvatarCropDialog } from './avatar-crop-dialog'

interface SettingsProfileCardProps {
  profile: UserProfileDto
}

export function SettingsProfileCard({ profile }: SettingsProfileCardProps) {
  const { t } = useTranslation()
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [cropOpen, setCropOpen] = useState(false)
  const updateProfileMutation = useUpdateProfile()
  const uploadAvatarMutation = useUploadAvatar()

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: { name: profile.name },
  })

  const isAvatarPending = uploadAvatarMutation.isPending

  const handleSelectedFile = useCallback((file: File) => {
    const validationError = validateAvatarFile(file)
    if (validationError) {
      toastError(validationError)
      return
    }
    setCropFile(file)
    setCropOpen(true)
  }, [])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: {
      'image/jpeg': [],
      'image/png': [],
      'image/webp': [],
    },
    maxSize: AVATAR_INPUT_MAX_BYTES,
    multiple: false,
    disabled: isAvatarPending,
    onDropAccepted: (files) => {
      const file = files[0]
      if (file) handleSelectedFile(file)
    },
    onDropRejected: (rejections) => {
      const firstError = rejections[0]?.errors[0]
      toastError(
        firstError?.code === 'file-too-large'
          ? 'settings.avatar.validation.size'
          : 'settings.avatar.validation.type',
      )
    },
  })

  const handleCropOpenChange = (open: boolean) => {
    setCropOpen(open)
    if (!open) setCropFile(null)
  }

  const handleCropConfirm = async (blob: Blob) => {
    setCropOpen(false)
    setCropFile(null)
    try {
      await uploadAvatarMutation.mutateAsync(blob)
      toastSuccess('settings.avatar.updated')
    } catch (error) {
      toastError(error)
    }
  }

  const isProfilePending = form.formState.isSubmitting || updateProfileMutation.isPending

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const updated = await updateProfileMutation.mutateAsync(values)
      toastSuccess('settings.profile.updated')
      form.reset({ name: updated.name })
    } catch (error) {
      toastError(error)
    }
  })

  const nameError = form.formState.errors.name?.message

  return (
    <>
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('settings.avatar.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div
              {...getRootProps()}
              className={cn(
                'flex cursor-pointer items-center gap-4 rounded-lg border border-dashed p-4 transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isDragActive && 'border-primary bg-accent/50',
                isAvatarPending && 'pointer-events-none opacity-60',
              )}
            >
              <input {...getInputProps()} />
              <UserAvatar name={profile.name} imageUrl={profile.imageUrl} size="lg" />
              <div className="flex-1 space-y-1">
                <p className="text-sm font-medium">{t('settings.avatar.dropTitle')}</p>
                <p className="text-xs text-muted-foreground">{t('settings.avatar.dropHint')}</p>
              </div>
              {isAvatarPending ? (
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('settings.profile.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid max-w-md gap-4" onSubmit={onSubmit} noValidate>
              <div className="grid gap-2">
                <Label htmlFor="settings-profile-name">{t('settings.profile.nameLabel')}</Label>
                <Input
                  id="settings-profile-name"
                  placeholder={t('settings.profile.namePlaceholder')}
                  autoComplete="name"
                  {...form.register('name')}
                />
                {nameError ? (
                  <p className="text-xs text-destructive" role="alert">
                    {translateKey(nameError)}
                  </p>
                ) : null}
              </div>
              <div className="flex justify-start">
                <Button type="submit" disabled={isProfilePending}>
                  {isProfilePending ? <Loader2 className="size-4 animate-spin" /> : null}
                  {t('settings.profile.save')}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
      <AvatarCropDialog
        file={cropFile}
        open={cropOpen}
        onOpenChange={handleCropOpenChange}
        onConfirm={(blob) => {
          void handleCropConfirm(blob)
        }}
      />
    </>
  )
}
