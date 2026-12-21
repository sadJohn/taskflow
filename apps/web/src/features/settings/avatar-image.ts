export const AVATAR_TARGET_SIZE = 512
export const AVATAR_OUTPUT_TYPE = 'image/webp'
export const AVATAR_OUTPUT_QUALITY = 0.85
export const AVATAR_INPUT_MAX_BYTES = 5 * 1024 * 1024
export const AVATAR_CROP_VIEWPORT_SIZE = 288
export const AVATAR_MIN_ZOOM = 1
export const AVATAR_MAX_ZOOM = 3

export type AvatarValidationErrorKey =
  'settings.avatar.validation.type' | 'settings.avatar.validation.size'

export interface AvatarCropState {
  zoom: number
  offsetX: number
  offsetY: number
}

export interface AvatarCropLayout {
  scale: number
  drawWidth: number
  drawHeight: number
  drawX: number
  drawY: number
}

export const DEFAULT_AVATAR_CROP_STATE: AvatarCropState = { zoom: 1, offsetX: 0, offsetY: 0 }

const ALLOWED_AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

export function validateAvatarFile(file: File): AvatarValidationErrorKey | null {
  if (!ALLOWED_AVATAR_TYPES.has(file.type)) return 'settings.avatar.validation.type'
  if (file.size > AVATAR_INPUT_MAX_BYTES) return 'settings.avatar.validation.size'
  return null
}

export function clampCropOffset(offset: number, contentSize: number, viewportSize: number): number {
  const max = Math.max(0, (contentSize - viewportSize) / 2)
  return Math.min(max, Math.max(-max, offset))
}

/** 按最短边铺满裁剪视口，再把用户缩放与拖拽偏移换算成绘制坐标。 */
export function computeCropLayout(
  imageWidth: number,
  imageHeight: number,
  viewportSize: number,
  state: AvatarCropState,
): AvatarCropLayout {
  const baseScale = Math.max(viewportSize / imageWidth, viewportSize / imageHeight)
  const scale = baseScale * state.zoom
  const drawWidth = imageWidth * scale
  const drawHeight = imageHeight * scale
  const offsetX = clampCropOffset(state.offsetX, drawWidth, viewportSize)
  const offsetY = clampCropOffset(state.offsetY, drawHeight, viewportSize)
  return {
    scale,
    drawWidth,
    drawHeight,
    drawX: (viewportSize - drawWidth) / 2 + offsetX,
    drawY: (viewportSize - drawHeight) / 2 + offsetY,
  }
}

export function clampCropState(
  imageWidth: number,
  imageHeight: number,
  viewportSize: number,
  state: AvatarCropState,
): AvatarCropState {
  const zoom = Math.min(AVATAR_MAX_ZOOM, Math.max(AVATAR_MIN_ZOOM, state.zoom))
  const layout = computeCropLayout(imageWidth, imageHeight, viewportSize, {
    zoom,
    offsetX: 0,
    offsetY: 0,
  })
  return {
    zoom,
    offsetX: clampCropOffset(state.offsetX, layout.drawWidth, viewportSize),
    offsetY: clampCropOffset(state.offsetY, layout.drawHeight, viewportSize),
  }
}

function encodeCanvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob)
        } else {
          reject(new Error('avatar encode failed'))
        }
      },
      AVATAR_OUTPUT_TYPE,
      AVATAR_OUTPUT_QUALITY,
    )
  })
}

/** 按裁剪视口状态把原图绘制到 512×512 画布并编码为 WebP。 */
export async function renderCroppedAvatar(
  image: HTMLImageElement,
  viewportSize: number,
  crop: AvatarCropState,
): Promise<Blob> {
  const imageWidth = image.naturalWidth
  const imageHeight = image.naturalHeight
  if (imageWidth === 0 || imageHeight === 0) throw new Error('avatar load failed')

  const normalized = clampCropState(imageWidth, imageHeight, viewportSize, crop)
  const layout = computeCropLayout(imageWidth, imageHeight, viewportSize, normalized)
  const ratio = AVATAR_TARGET_SIZE / viewportSize

  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_TARGET_SIZE
  canvas.height = AVATAR_TARGET_SIZE
  const context = canvas.getContext('2d')
  if (!context) throw new Error('avatar encode failed')
  context.drawImage(
    image,
    layout.drawX * ratio,
    layout.drawY * ratio,
    layout.drawWidth * ratio,
    layout.drawHeight * ratio,
  )
  return encodeCanvasToBlob(canvas)
}
