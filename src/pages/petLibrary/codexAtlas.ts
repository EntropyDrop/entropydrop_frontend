import * as T from 'three'
import { buildCat, buildCatAnimations, disposeCat, type CatConfig } from '@entropydrop/voxel-pet/cat'
import { buildDog, buildDogAnimations, disposeDog, type DogConfig } from '@entropydrop/voxel-pet/dog'
import { createExpressionOverlay, type ExpressionOverlayHandle } from '@entropydrop/voxel-pet/workshop'
import type { CloudPet } from './api'

const width = 192
const height = 208
const elevation = .22
const columns = 8
const layouts = {
    2: [6, 8, 8, 4, 5, 8, 6, 6, 6, 8, 8],
    3: [4, 4, 4, 4, 4, 4, 4, 4, 4, 8, 8, 4, 4, 4, 4, 4, 4],
}
// V3 continues after gaze with up, down, up-right, up-left, down-right and down-left.
const travelAngles = [Math.PI, 0, .75 * Math.PI, -.75 * Math.PI, .25 * Math.PI, -.25 * Math.PI]
const gazeRow = (row: number) => row === 9 || row === 10
type Frame = { row: number, col: number, count: number }

function sampleTime({ row, col, count }: Frame, cat: boolean) {
    // Sample the actual takeoff/landing and paw extension, which vary by species.
    if (row === 1 || row === 2 || row >= 11) return col / count + .035
    if (gazeRow(row) || (row === 0 && col === 6)) return .16
    switch (row) {
        case 0: return (count === 4 ? [.1, .34, .47, .8] : [.08, .23, .38, .46, .69, .86])[col]
        case 3: return (cat ? [0, .31, .402, .95] : [.375, .125, .625, .875])[col]
        case 4: return (count === 4 ? [.12, .50, .67, .97] : [.12, .33, .50, .67, .97])[col]
        case 8: return col / count + (cat ? 0 : .08)
        default: return col / count
    }
}

function light(color: string, intensity: number, x: number, y: number, z: number) {
    const source = new T.DirectionalLight(color, intensity)
    source.position.set(x, y, z)
    return source
}

function encode(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => canvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error('codex_encode_failed')), 'image/png',
    ))
}

/** Render an isolated copy of the saved design. Never sample the interactive preview or a reference photo. */
export async function renderCodexAtlas(
    pet: Pick<CloudPet, 'species' | 'config'>,
    signal: AbortSignal,
    progress: (completed: number, total: number) => void,
    version: 2 | 3 = 2,
): Promise<Blob> {
    signal.throwIfAborted()
    const counts = layouts[version]
    const frames = counts.flatMap((count, row) => {
        const cells = Array.from({ length: count }, (_, col) => ({ row, col, count }))
        // Both formats reserve column 6 for neutral gaze. V3 leaves columns 4 and 5 empty.
        if (row === 0) cells.push({ row, col: 6, count })
        return cells
    })
    const canvas = document.createElement('canvas')
    canvas.width = columns * width
    canvas.height = counts.length * height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('codex_canvas_failed')
    const cat = pet.species === 'cat'
    const animations = cat ? buildCatAnimations : buildDogAnimations
    const states = ['idle', 'run', 'run', cat ? 'bat' : 'shake', 'happy', cat ? 'loaf' : 'guilty',
        cat ? 'listen' : 'beg', cat ? 'knead' : 'sniff', cat ? 'sit' : 'tilt', 'idle', 'idle']
    const angles = [0, 1.39, -1.39, cat ? .34 : .46, 0, -.19, .1, cat ? -.5 : .62, .05, 0, 0]
    if (version === 3) {
        for (const angle of travelAngles) {
            states.push('run')
            angles.push(angle)
        }
    }
    const model = (cat ? buildCat(pet.config as CatConfig) : buildDog(pet.config as DogConfig)) as T.Group
    const mixer = new T.AnimationMixer(model)
    let face: ExpressionOverlayHandle | undefined
    let renderer: T.WebGLRenderer | undefined
    try {
        progress(0, frames.length)
        let lastYield = performance.now()
        async function checkpoint() {
            signal.throwIfAborted()
            if (performance.now() - lastYield < 12) return
            // Let input, progress updates and cancellation run between short batches.
            await new Promise(resolve => window.setTimeout(resolve, 0))
            signal.throwIfAborted()
            lastYield = performance.now()
        }

        const clips: Record<string, T.AnimationClip> = {}
        for (const id of new Set(states)) {
            await checkpoint()
            clips[id] = animations(model, id)[id] as T.AnimationClip
        }

        const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 80)
        camera.position.set(0, Math.sin(elevation) * 34, Math.cos(elevation) * 34)
        camera.lookAt(0, 0, 0)
        camera.updateMatrixWorld()
        const scene = new T.Scene()
        const pivot = new T.Group()
        pivot.add(model)
        scene.add(light('#fff3e5', 2.3, -3.4, 5.1, 4), light('#dcecff', 1.4, 1.4, 2.7, -3),
            light('#fffbf4', .33, 3, .75, 2.5), new T.HemisphereLight('#fcfdff', '#ffede4', 1.65), pivot)

        const head = model.getObjectByName('HeadRig')!
        const paw = model.getObjectByName('LegFL')!
        function pose(frame: Frame) {
            const { row, col } = frame
            const phase = sampleTime(frame, cat)
            const clip = clips[states[row]]
            mixer.stopAllAction()
            mixer.clipAction(clip).reset().play()
            mixer.setTime(phase * clip.duration)
            pivot.rotation.y = angles[row]
            if (gazeRow(row) || (row === 0 && col === 6)) {
                // Clockwise in screen space, starting at 12 o'clock. Keep the body planted.
                head.rotation.set(-elevation, 0, 0)
                if (gazeRow(row)) {
                    const angle = ((row - 9) * columns + col) * Math.PI / 8
                    head.rotateY(.65 * Math.sin(angle))
                    head.rotateX(-.45 * Math.cos(angle))
                }
            } else if (row === 0 || row === 4) {
                head.rotateX(-elevation)
            } else if (row === 3 && !cat) {
                paw.rotateX([.69, -.18, .15, .65][col])
                paw.rotateZ([.22, .67, .94, .3][col])
            } else if (row === 5) {
                head.rotateX(.17 - .14 * Math.cos(phase * 2 * Math.PI))
            } else if (row === 8) {
                head.rotateY(.48 * Math.sin(phase * 2 * Math.PI))
                head.rotateX(.09 - .1 * Math.cos(phase * 4 * Math.PI))
            }
            pivot.updateMatrixWorld(true)
        }

        // Fit all poses before drawing. Share the baseline with idle for jumps and gaze.
        const bounds = counts.map(() => new T.Box3())
        const framing = (row: number) => bounds[row === 4 || gazeRow(row) ? 0 : row]
        const matrix = new T.Matrix4()
        const box = new T.Box3()
        for (const frame of frames) {
            await checkpoint()
            pose(frame)
            const group = framing(frame.row)
            model.traverseVisible(node => {
                const mesh = node as T.Mesh<T.BufferGeometry, T.Material>
                if (!mesh.isMesh || !mesh.material.visible) return
                const geometry = mesh.geometry
                if (!geometry.boundingBox) geometry.computeBoundingBox()
                matrix.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld)
                group.union(box.copy(geometry.boundingBox!).applyMatrix4(matrix))
            })
        }
        const scale = Math.min(...bounds.filter(b => !b.isEmpty()).map(b =>
            Math.min((width - 20) / (b.max.x - b.min.x), (height - 32) / (b.max.y - b.min.y))))
        if (!Number.isFinite(scale) || scale <= 0) throw new Error('codex_bounds_failed')

        face = createExpressionOverlay(model, { petKind: pet.species, options: { ...pet.config } })
        scene.add(face.group as T.Group)
        renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
        renderer.setSize(width, height, false)
        renderer.setClearColor(0, 0)
        for (const [index, frame] of frames.entries()) {
            await checkpoint()
            pose(frame)
            const { row, col } = frame
            const b = framing(row)
            const mid = (b.min.x + b.max.x) / 2
            camera.left = mid - width / (2 * scale)
            camera.right = mid + width / (2 * scale)
            camera.bottom = b.min.y - 19 / scale
            camera.top = camera.bottom + height / scale
            camera.updateProjectionMatrix()
            face.setMode(row === 5 ? 'teary' : row === 4 ? 'happy' : 'normal')
            face.update(0, states[row], {}, camera)
            renderer.render(scene, camera)
            if (renderer.getContext().isContextLost()) throw new Error('codex_context_lost')
            context.drawImage(renderer.domElement, col * width, row * height)
            progress(index + 1, frames.length)
        }
        signal.throwIfAborted()
        const result = await encode(canvas)
        signal.throwIfAborted()
        return result
    } finally {
        mixer.stopAllAction()
        mixer.uncacheRoot(model)
        face?.dispose()
        if (cat) disposeCat(model)
        else disposeDog(model)
        renderer?.dispose()
        renderer?.forceContextLoss()
        canvas.width = 0
    }
}
