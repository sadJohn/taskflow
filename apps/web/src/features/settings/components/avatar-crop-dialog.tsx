import { Loader2 } from 'lucide-react'
import { type PointerEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toastError } from '@/lib/utils'
import {
  AVATAR_CROP_VIEWPORT_SIZE,
  AVATAR_MAX_ZOOM,
  AVATAR_MIN_ZOOM,
  type AvatarCropState,
  clampCropState,
  computeCropLayout,
  DEFAULT_AVATAR_CROP_STATE,
  renderCroppedAvatar,
} from '../avatar-image'

interface AvatarCropDialogProps {
  file: File | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (blob: Blob) => void
}

interface DragStart {
  pointerX: number
  pointerY: number
  offsetX: number
  offsetY: number
}

export function AvatarCropDialog({ file, open, onOpenChange, onConfirm }: AvatarCropDialogProps) {
  const { t } = useTranslation()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<DragStart | null>(null)
  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [crop, setCrop] = useState<AvatarCropState>(DEFAULT_AVATAR_CROP_STATE)
  const [isEncoding, setIsEncoding] = useState(false)

  useEffect(() => {
    if (!file) {
      setImage(null)
      return
    }
    const objectUrl = URL.createObjectURL(file)
    const nextImage = new Image()
    let cancelled = false
    setCrop(DEFAULT_AVATAR_CROP_STATE)
    nextImage.onload = () => {
      if (cancelled) return
      setImage(nextImage)
    }
    nextImage.onerror = () => {
      if (cancelled) return
      toastError('settings.avatar.uploadFailed')
      onOpenChangeRef.current(false)
    }
    nextImage.src = objectUrl
    return () => {
      cancelled = true
      nextImage.onload = null
      nextImage.onerror = null
      URL.revokeObjectURL(objectUrl)
    }
  }, [file])

  const drawPreview = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || !image) return
    const context = canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, AVATAR_CROP_VIEWPORT_SIZE, AVATAR_CROP_VIEWPORT_SIZE)
    const layout = computeCropLayout(
      image.naturalWidth,
      image.naturalHeight,
      AVATAR_CROP_VIEWPORT_SIZE,
      crop,
    )
    context.drawImage(image, layout.drawX, layout.drawY, layout.drawWidth, layout.drawHeight)
  }, [crop, image])

  useEffect(() => {
    drawPreview()
  }, [drawPreview])

  const updateCrop = (next: AvatarCropState) => {
    if (!image) return
    setCrop(
      clampCropState(image.naturalWidth, image.naturalHeight, AVATAR_CROP_VIEWPORT_SIZE, next),
    )
  }

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!image) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      offsetX: crop.offsetX,
      offsetY: crop.offsetY,
    }
  }

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const dragStart = dragRef.current
    if (!dragStart || !image) return
    const canvas = event.currentTarget
    const ratio = AVATAR_CROP_VIEWPORT_SIZE / canvas.getBoundingClientRect().width
    updateCrop({
      zoom: crop.zoom,
      offsetX: dragStart.offsetX + (event.clientX - dragStart.pointerX) * ratio,
      offsetY: dragStart.offsetY + (event.clientY - dragStart.pointerY) * ratio,
    })
  }

  const handlePointerEnd = (event: PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const handleZoomChange = (zoom: number) => {
    updateCrop({ ...crop, zoom })
  }

  const handleConfirm = async () => {
    if (!image) return
    setIsEncoding(true)
    try {
      const blob = await renderCroppedAvatar(image, AVATAR_CROP_VIEWPORT_SIZE, crop)
      onConfirm(blob)
    } catch (error) {
      toastError(error)
    } finally {
      setIsEncoding(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('settings.avatar.cropTitle')}</DialogTitle>
          <DialogDescription>{t('settings.avatar.cropHint')}</DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-4">
          <div className="flex justify-center">
            <canvas
              ref={canvasRef}
              width={AVATAR_CROP_VIEWPORT_SIZE}
              height={AVATAR_CROP_VIEWPORT_SIZE}
              className="size-64 cursor-move touch-none rounded-full border bg-muted sm:size-72"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
            />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">{t('settings.avatar.zoomLabel')}</span>
            <input
              type="range"
              min={AVATAR_MIN_ZOOM}
              max={AVATAR_MAX_ZOOM}
              step={0.01}
              value={crop.zoom}
              aria-label={t('settings.avatar.zoomLabel')}
              className="w-full accent-primary"
              disabled={!image || isEncoding}
              onChange={(event) => handleZoomChange(Number(event.target.value))}
            />
          </div>
        </div>
        <DialogFooter className="mt-6">
          <Button variant="outline" disabled={isEncoding} onClick={() => onOpenChange(false)}>
            {t('settings.avatar.cancel')}
          </Button>
          <Button disabled={!image || isEncoding} onClick={() => void handleConfirm()}>
            {isEncoding ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('settings.avatar.confirmCrop')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
