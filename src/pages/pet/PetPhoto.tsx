import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { Icon } from '@iconify/react'
import type { DogConfig } from '@entropydrop/voxel-pet/dog'
import { sampleDogCoat } from './dogCoat'
import type { PetLocale } from './petLocaleHelpers'

type Point = readonly [number, number]
type Labels = PetLocale['photo']

async function decodePhoto(file: File) {
    if (file.size > 20 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        throw new Error('Unsupported photo')
    }
    const bitmap = await createImageBitmap(file)
    try {
        const scale = Math.min(1, 1500 / Math.max(bitmap.width, bitmap.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(bitmap.width * scale)
        canvas.height = Math.round(bitmap.height * scale)
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Canvas unavailable')
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        return context.getImageData(0, 0, canvas.width, canvas.height)
    } finally {
        bitmap.close()
    }
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const directions: Record<string, Point> = {
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}

function PhotoBoard({ photo, pins, step, hint, onPin }: {
    photo: ImageData, pins: readonly Point[], step: string, hint: string, onPin: (point: Point) => void
}) {
    const canvas = useRef<HTMLCanvasElement>(null)
    const hintId = useId()
    const [cursor, setCursor] = useState<Point>([0.5, 0.5])
    useEffect(() => {
        canvas.current?.getContext('2d')?.putImageData(photo, 0, 0)
    }, [photo])

    function move(event: KeyboardEvent<HTMLButtonElement>) {
        if (!Object.hasOwn(directions, event.key)) return
        event.preventDefault()
        const [dx, dy] = directions[event.key]
        const delta = event.shiftKey ? 0.04 : 0.005
        setCursor(([x, y]) => [clamp(x + dx * delta), clamp(y + dy * delta)])
    }

    function place(event: MouseEvent<HTMLButtonElement>) {
        if (pins.length === 3) return
        const rect = event.currentTarget.getBoundingClientRect()
        const point: Point = event.detail === 0 ? cursor : [
            clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height),
        ]
        setCursor(point)
        onPin(point)
    }

    const position = ([x, y]: Point) => ({ left: `${x * 100}%`, top: `${y * 100}%` })
    return <>
        <button
            type="button" className="pet-photo-board" aria-label={step} aria-describedby={hintId}
            aria-disabled={pins.length === 3} onClick={place} onKeyDown={move}
            style={{ inlineSize: `min(100%, min(49dvh, 30rem) * ${photo.width / photo.height})` }}
        >
            <canvas ref={canvas} width={photo.width} height={photo.height} aria-hidden="true" />
            {pins.map((pin, index) => (
                <span key={index} className="pet-photo-pin" style={position(pin)} aria-hidden="true">{index + 1}</span>
            ))}
            {pins.length < 3 && <span className="pet-photo-cursor" style={position(cursor)} aria-hidden="true" />}
        </button>
        <span id={hintId} className="pet-photo-keys">{hint}</span>
    </>
}

export function PetPhoto({ dog, labels, onApply }: {
    dog: DogConfig, labels: Labels, onApply: (next: DogConfig) => void
}) {
    const title = useId()
    const dialog = useRef<HTMLDialogElement>(null)
    const input = useRef<HTMLInputElement>(null)
    const revision = useRef(0)
    const [photo, setPhoto] = useState<ImageData | null>(null)
    const [pins, setPins] = useState<Point[]>([])
    const [status, setStatus] = useState<'ready' | 'loading' | 'failed'>('ready')
    const result = useMemo(() => photo ? sampleDogCoat(photo, pins, dog) : null, [photo, pins, dog])
    const step = [labels.eye, labels.otherEye, labels.nose, result ? labels.ready : labels.invalidPoints][pins.length]
    const colors = result ? [...new Set([result.coat, result.accent, ...Object.values(result.marks ?? {})])].slice(0, 6) : []

    useEffect(() => () => { revision.current++ }, [])

    async function choose(event: ChangeEvent<HTMLInputElement>) {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (!file) return
        const id = ++revision.current
        setStatus('loading')
        try {
            const data = await decodePhoto(file)
            if (id !== revision.current) return
            setPhoto(data)
            setPins([])
            setStatus('ready')
        } catch {
            if (id === revision.current) setStatus('failed')
        }
    }

    function clear() {
        revision.current++
        setPhoto(null)
        setPins([])
        setStatus('ready')
    }

    return <>
        <button type="button" className="pet-tool-btn pet-photo-open" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
            <Icon icon="pixelarticons:camera" aria-hidden="true" className="text-base" />
            {labels.title}
        </button>
        <dialog ref={dialog} aria-labelledby={title} className="pet-photo" onClose={clear}>
            <h2 id={title} className="text-base font-semibold">{labels.title}</h2>
            <p>{labels.help}</p>
            <input type="file" accept="image/jpeg,image/png,image/webp" ref={input} hidden onChange={choose} />
            <button type="button" className="pet-tool-btn pet-photo-choose" onClick={() => input.current?.click()}>
                <Icon icon="pixelarticons:folder" aria-hidden="true" className="text-base" />
                {labels.choose}
                <span>JPG / PNG / WebP · 20 MB</span>
            </button>
            {status === 'failed' && <p role="alert">{labels.failed}</p>}
            {status === 'loading' && <p role="status">{labels.loading}</p>}
            {photo && <>
                <div className="pet-photo-step">
                    <span role="status" className={pins.length === 3 && !result ? 'text-orange-300' : ''}>
                        {pins.length < 3 && `${pins.length + 1}/3 · `}{step}
                    </span>
                    {colors.length > 0 && <div className="flex shrink-0">
                        {colors.map(color => <span key={color} title={color} className="size-4" style={{ background: color }} />)}
                    </div>}
                </div>
                <PhotoBoard photo={photo} pins={pins} step={step} hint={labels.keys} onPin={point => setPins([...pins, point])} />
            </>}
            <div className="pet-photo-actions">
                <button type="button" className="pet-tool-btn" onClick={() => dialog.current?.close()}>{labels.cancel}</button>
                {photo && <>
                    <button type="button" className="pet-tool-btn" disabled={!pins.length} onClick={() => setPins(pins.slice(0, -1))}>
                        <Icon icon="pixelarticons:undo" aria-hidden="true" className="text-sm" />
                        {labels.back}
                    </button>
                    <button type="button" className="pet-tool-btn pet-primary" disabled={!result || status === 'loading'} onClick={() => {
                        if (result) onApply(result)
                        dialog.current?.close()
                    }}>{labels.apply}</button>
                </>}
            </div>
        </dialog>
    </>
}
