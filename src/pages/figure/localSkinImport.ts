export const SKIN_PNG_ACCEPT = 'image/png,.png'
export const MAX_LOCAL_SKIN_PNG_BYTES = 512 * 1024

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const
const IHDR_TYPE = [0x49, 0x48, 0x44, 0x52] as const

export type LocalSkinImportFailure = 'invalidSkin' | 'fileTooLarge'

export class LocalSkinImportError extends Error {
    readonly code: LocalSkinImportFailure

    constructor(code: LocalSkinImportFailure, message?: string) {
        super(message || code)
        this.name = 'LocalSkinImportError'
        this.code = code
    }
}

export interface ImportedLocalSkin {
    textureUrl: string
    name: string
}

export function inspectPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
    if (bytes.byteLength < 24) return null
    for (let i = 0; i < PNG_SIGNATURE.length; i++) {
        if (bytes[i] !== PNG_SIGNATURE[i]) return null
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const ihdrLength = view.getUint32(8, false)
    if (ihdrLength !== 13) return null
    for (let i = 0; i < IHDR_TYPE.length; i++) {
        if (bytes[12 + i] !== IHDR_TYPE[i]) return null
    }
    return {
        width: view.getUint32(16, false),
        height: view.getUint32(20, false),
    }
}

export function isValidSkinDimensions(width: number, height: number): boolean {
    return width === 64 && (height === 64 || height === 32)
}

function encodeBase64(bytes: Uint8Array): string {
    let binary = ''
    const chunkSize = 0x2000
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
    }
    return btoa(binary)
}

function decodeImage(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
            return
        }
        const image = new Image()
        const onAbort = () => {
            cleanup()
            reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
        }
        const cleanup = () => {
            signal?.removeEventListener('abort', onAbort)
            image.onload = null
            image.onerror = null
        }
        signal?.addEventListener('abort', onAbort, { once: true })
        image.onload = () => {
            cleanup()
            resolve(image)
        }
        image.onerror = () => {
            cleanup()
            reject(new LocalSkinImportError('invalidSkin', 'Image decode failed'))
        }
        image.src = url
    })
}

export function sanitizeLocalSkinName(filename: string): string {
    return filename
        .replace(/\.png$/i, '')
        .replace(/\p{Cc}/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 255)
}

export async function readLocalSkinPng(file: File, signal?: AbortSignal): Promise<ImportedLocalSkin> {
    signal?.throwIfAborted()
    const isPng = file.type === 'image/png' || (!file.type && /\.png$/i.test(file.name))
    if (!isPng || file.size <= 0) {
        throw new LocalSkinImportError('invalidSkin')
    }
    if (file.size > MAX_LOCAL_SKIN_PNG_BYTES) {
        throw new LocalSkinImportError('fileTooLarge')
    }

    const buffer = await file.arrayBuffer()
    signal?.throwIfAborted()
    const bytes = new Uint8Array(buffer)
    const dims = inspectPngDimensions(bytes)
    if (!dims || !isValidSkinDimensions(dims.width, dims.height)) {
        throw new LocalSkinImportError('invalidSkin')
    }

    const objectUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }))
    try {
        const img = await decodeImage(objectUrl, signal)
        signal?.throwIfAborted()
        if (!isValidSkinDimensions(img.width, img.height)) {
            throw new LocalSkinImportError('invalidSkin')
        }
    } finally {
        URL.revokeObjectURL(objectUrl)
    }

    return {
        textureUrl: `data:image/png;base64,${encodeBase64(bytes)}`,
        name: sanitizeLocalSkinName(file.name),
    }
}
