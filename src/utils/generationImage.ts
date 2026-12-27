const GENERATION_IMAGE_SIZE = 768
// Leave room for form fields and multipart boundaries in the 512 KiB request.
export const MAX_GENERATION_IMAGE_BYTES = 480 * 1024
const INITIAL_JPEG_QUALITY = 0.82
const MIN_JPEG_QUALITY = 0.1
const JPEG_QUALITY_STEP = 0.08

/** Fit the entire reference on white and send only freshly encoded pixels. */
export async function encodeGenerationImage(
    source: HTMLImageElement | HTMLCanvasElement | ImageBitmap,
    filename: string,
) {
    const canvas = document.createElement('canvas')
    const size = GENERATION_IMAGE_SIZE
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unavailable')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, size, size)
    const scale = size / Math.max(source.width, source.height)
    const width = source.width * scale
    const height = source.height * scale
    ctx.drawImage(source, (size - width) / 2, (size - height) / 2, width, height)

    let quality = INITIAL_JPEG_QUALITY
    while (true) {
        const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(result => {
                if (result) resolve(result)
                else reject(new Error('Failed to encode image as JPEG'))
            }, 'image/jpeg', quality)
        })
        if (blob.size <= MAX_GENERATION_IMAGE_BYTES) {
            const file = new File([blob], filename, { type: 'image/jpeg' })
            return { file, canvas, quality }
        }
        if (quality <= MIN_JPEG_QUALITY) {
            throw new Error('Unable to compress image below the upload limit')
        }
        quality = Math.max(MIN_JPEG_QUALITY, Number((quality - JPEG_QUALITY_STEP).toFixed(2)))
    }
}
