// A dedicated worker keeps encoding off the UI thread and releases the WebAssembly
// heap on completion or cancellation. The browser's canvas encoder can be lossy.
import createEncoder from '@jsquash/webp/codec/enc/webp_enc.js'
import wasmUrl from '@jsquash/webp/codec/enc/webp_enc.wasm?url'
import { defaultOptions } from '@jsquash/webp/meta.js'
import { strToU8, zipSync } from 'fflate'
import type { codexManifest } from './codexInstall'

type Job = { png: Blob, manifest: ReturnType<typeof codexManifest> }

async function pack({ png, manifest }: Job) {
    const bitmap = await createImageBitmap(png)
    const { width, height } = bitmap
    if (width !== 1536 || height !== 3536) throw Error('invalid_codex_size')
    const context = new OffscreenCanvas(width, height).getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    bitmap.close()
    const pixels = context.getImageData(0, 0, width, height)
    const encoder = await createEncoder({ noInitialRun: true, locateFile: () => wasmUrl })
    const webp = encoder.encode(pixels.data, width, height, { ...defaultOptions, lossless: 1, exact: 1, method: 2 })
    if (!webp) throw Error('codex_zip_failed')
    const bytes = zipSync({
        [manifest.id + '/pet.json']: strToU8(JSON.stringify(manifest, null, 2) + '\n'),
        [manifest.id + '/spritesheet.webp']: webp,
    }, { level: 0 })
    return new Blob([bytes], { type: 'application/zip' })
}

self.onmessage = (event: MessageEvent<Job>) => {
    pack(event.data).then(blob => self.postMessage(blob), () => self.postMessage(null))
}
