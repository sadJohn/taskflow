import type { UseFormRegisterReturn } from 'react-hook-form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { translateKey } from '@/i18n'

interface AuthFieldProps {
  id: string
  label: string
  registration: UseFormRegisterReturn
  error?: string
  type?: string
  autoComplete?: string
}

export function AuthField({
  id,
  label,
  registration,
  error,
  type = 'text',
  autoComplete,
}: AuthFieldProps) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} autoComplete={autoComplete} {...registration} />
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {translateKey(error)}
        </p>
      ) : null}
    </div>
  )
}
