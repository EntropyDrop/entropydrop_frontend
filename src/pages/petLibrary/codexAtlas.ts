import * as T from 'three'
import { buildCat, buildCatAnimations, disposeCat, type CatConfig } from '@entropydrop/voxel-pet/cat'
import { buildDog, buildDogAnimations, disposeDog, type DogConfig } from '@entropydrop/voxel-pet/dog'
import { createExpressionOverlay, type ExpressionId, type ExpressionOverlayHandle } from '@entropydrop/voxel-pet/workshop'
import type { CloudPet } from './api'
import { codexMotions, codexStates, motionFrames, type CodexState, type Motion, type MotionChoices } from './codexMotions'

const width = 192
const height = 208
const elevation = .22
const columns = 8
const travelAngles: Record<number, number> = {
    1: 1.39, 2: -1.39, 11: Math.PI, 12: 0,
    13: .75 * Math.PI, 14: -.75 * Math.PI, 15: .25 * Math.PI, 16: -.25 * Math.PI,
}
const angles: Partial<Record<Motion, number>> = {
    shake: .46, bat: .34, bow: .68, bark: .38, stretch: .68, groom: -.38, yawn: .3,
    guilty: -.19, loaf: -.19, beg: .1, listen: .1, knead: -.42, dig: .72, sniff: .62,
    hug: .16, stalk: .54, eat: .56, scratch: -.64, howl: .65, playdead: -.45,
    roll: .23, belly: -.32, sleep: .44, pant: .25, sneeze: -.28,
}
type Frame = { row: number, col: number, motion: Motion, state?: CodexState }
const gaze = ({ row, col }: Frame) => row === 9 || row === 10 || (row === 0 && col === 6)

// Sample the peaks of each gesture. A uniform four-frame sample can miss
// an entire paw stroke, or all of the cat's short flight between .631 and .727.
function sampleTime(frame: Frame, cat: boolean) {
    const { motion, col } = frame
    if (gaze(frame)) return .16
    const u = col / 4
    switch (motion) {
        case 'idle': return [.03, .22, .46, cat ? .74 : .68][col]
        case 'walk': case 'run': return u + .035
        case 'bat': return [0, .31, .402, .95][col]
        case 'shake': return cat ? u + .075 : [.375, .125, .625, .875][col]
        case 'happy': return [.12, .50, .67, .97][col]
        case 'hug': return [.16, .41, .57, .92][col]
        case 'stalk': return [.56, .67, .763, .98][col]
        case 'beg': case 'eat': return u + .1
        case 'dig': return .03 + u / 2
        case 'sniff': return u + (col % 2 ? -.03 : .03)
        case 'knead': return [0, .22, .5, .72][col]
        case 'groom': return [.03, .27, .56, .76][col]
        case 'listen': return [.09, .31, .525, .74][col]
        case 'bark': return [.13, .22, .41, .5][col]
        case 'bow': return [.04, .2, .44, .74][col]
        case 'sneeze': return [.2, .355, .45, .78][col]
        case 'roll': return (cat ? [.12, .32, .47, .72] : [.06, .39, .5, .61])[col]
        case 'scratch': return (u + .08) / 6
        // The legs stiffen, then relax in the first 17% of this clip.
        case 'playdead': return [.01, .09, .12, .15][col]
        case 'shakeoff': case 'pant': case 'belly': return u + .045
        case 'tilt': return u + .06
        default: return u
    }
}

function expression({ motion, col, row }: Frame): ExpressionId {
    switch (motion) {
        case 'idle': return row === 0 && col === 1 ? 'grin' : 'normal'
        case 'shake': case 'bat': return col > 0 && col < 3 ? 'wink' : 'normal'
        case 'happy': case 'knead': case 'belly': case 'roll': return 'happy'
        case 'hug': return 'love'
        case 'dig': case 'beg': case 'bow': return 'sparkle'
        case 'listen': return 'surprised'
        case 'loaf': return row === 5 ? 'teary' : 'sleepy'
        case 'guilty': return 'teary'
        case 'spin': return 'dizzy'
        case 'eat': case 'scratch': return 'grin'
        default: return 'normal'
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

/** One isolated model and WebGL context for the lifetime of the dialog. */
export function createCodexAtlas(pet: Pick<CloudPet, 'species' | 'config'>) {
    const rows = 17
    const canvas = document.createElement('canvas')
    canvas.width = columns * width
    canvas.height = rows * height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('codex_canvas_failed')
    const context = ctx
    const cat = pet.species === 'cat'
    const animations = cat ? buildCatAnimations : buildDogAnimations
    const model = (cat ? buildCat(pet.config as CatConfig) : buildDog(pet.config as DogConfig)) as T.Group
    const mixer = new T.AnimationMixer(model)
    let face: ExpressionOverlayHandle | undefined
    let renderer: T.WebGLRenderer | undefined
    const clips: Record<string, T.AnimationClip> = {}
    const rendered: string[] = []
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
    const lids = model.getObjectByName('Eyelids')
    const openEyes = lids?.scale.y
    function pose(frame: Frame) {
        const { row, col, motion } = frame
        const phase = sampleTime(frame, cat)
        mixer.stopAllAction()
        // The clip builder reads the model's rest transforms.
        const clip = clips[motion] ??= animations(model, motion)[motion] as T.AnimationClip
        mixer.clipAction(clip).reset().play()
        mixer.setTime(phase * clip.duration)
        // A breed-specific blink can fall on a two-second hold. Keep the
        // eyes open here and use the short second frame for a smile.
        if (motion === 'idle' && lids && openEyes !== undefined) lids.scale.y = openEyes
        pivot.rotation.y = travelAngles[row] ?? angles[motion] ?? 0
        if (gaze(frame)) {
            // Clockwise in screen space, starting at 12 o'clock. Keep the body planted.
            head.rotation.set(-elevation, 0, 0)
            if (row !== 0) {
                const angle = ((row - 9) * columns + col) * Math.PI / 8
                head.rotateY(.65 * Math.sin(angle))
                head.rotateX(-.45 * Math.cos(angle))
            }
        } else if (motion === 'idle' || (motion === 'sit' && row !== 8)) {
            const sway = Math.sin(phase * 2 * Math.PI)
            head.rotateX(-elevation)
            head.rotateY(.19 * sway)
            head.rotateZ(.095 * sway)
        } else if (motion === 'happy') {
            head.rotateX(-elevation)
        } else if (motion === 'shake') {
            if (!cat) {
                paw.rotateX([.69, -.18, .15, .65][col])
                paw.rotateZ([.22, .67, .94, .3][col])
            }
            head.rotateZ(.19 * Math.sin(phase * 2 * Math.PI))
            head.rotateX(-.12)
        } else if (motion === 'dig' || motion === 'knead') {
            // Lift the muzzle between paw strokes so the eyes stay visible.
            head.rotateX(-.19 - .14 * Math.cos(phase * 4 * Math.PI))
        } else if (row === 5 && (motion === 'guilty' || motion === 'loaf')) {
            head.rotateX(.17 - .14 * Math.cos(phase * 2 * Math.PI))
        } else if (row === 8 && (motion === 'sit' || motion === 'tilt')) {
            head.rotateY(.48 * Math.sin(phase * 2 * Math.PI))
            head.rotateX(.09 - .1 * Math.cos(phase * 4 * Math.PI))
        }
        pivot.updateMatrixWorld(true)
    }

    async function render(
        choices: MotionChoices,
        signal: AbortSignal,
        progress: (completed: number, total: number, finished?: CodexState) => void,
        first?: CodexState,
    ) {
        signal.throwIfAborted()
        const order = first ? [first, ...codexStates.filter(state => state !== first)] : codexStates
        const frames: Frame[] = order.flatMap(state => {
            const options: readonly Motion[] = codexMotions[pet.species][state]
            const motion = choices[state] ?? options[0]
            if (!options.includes(motion)) throw new Error('invalid_codex_motion')
            return motionFrames(state).map(({ row, col }) => ({ row, col, motion, state }))
        })
        // Gaze always uses the standing pose, even with a custom idle.
        frames.push({ row: 0, col: 6, motion: 'idle' })
        for (const row of [9, 10]) {
            for (let col = 0; col < columns; col++) frames.push({ row, col, motion: 'idle' })
        }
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

        // Fit all poses before drawing. Share the baseline with idle for jumps and gaze.
        const bounds = Array.from({ length: rows }, () => new T.Box3())
        const framing = (row: number) => bounds[row === 4 || row === 9 || row === 10 ? 0 : row]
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

        if (!renderer) {
            face = createExpressionOverlay(model, { petKind: pet.species, options: { ...pet.config } })
            scene.add(face.group as T.Group)
            renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
            renderer.setSize(width, height, false)
            renderer.setClearColor(0, 0)
        }
        for (const [index, frame] of frames.entries()) {
            await checkpoint()
            const { row, col } = frame
            const b = framing(row)
            const mid = (b.min.x + b.max.x) / 2
            // A different pose can change the global scale or shared jump
            // baseline. Reuse a cell only when its projection still matches.
            const key = [frame.motion, scale, mid, b.min.y].join('/')
            const cell = row * columns + col
            if (rendered[cell] !== key) {
                pose(frame)
                camera.left = mid - width / (2 * scale)
                camera.right = mid + width / (2 * scale)
                camera.bottom = b.min.y - 19 / scale
                camera.top = camera.bottom + height / scale
                camera.updateProjectionMatrix()
                face!.setMode(expression(frame))
                face!.update(0, frame.motion, {}, camera)
                renderer.render(scene, camera)
                if (renderer.getContext().isContextLost()) throw new Error('codex_context_lost')
                context.clearRect(col * width, row * height, width, height)
                context.drawImage(renderer.domElement, col * width, row * height)
                rendered[cell] = key
            }
            const finished = frame.state !== frames[index + 1]?.state
            progress(index + 1, frames.length, finished ? frame.state : undefined)
        }
        signal.throwIfAborted()
    }

    function dispose() {
        mixer.stopAllAction()
        mixer.uncacheRoot(model)
        face?.dispose()
        if (cat) disposeCat(model)
        else disposeDog(model)
        renderer?.dispose()
        renderer?.forceContextLoss()
        canvas.width = 0
    }

    return { canvas, render, encode: () => encode(canvas), dispose }
}
