import { trackPetExport } from '../../petLibrary/metrics'
import type { PetSpecies } from '../../../utils/petRoute'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import type { FrozenPose } from '@entropydrop/voxel-pet/workshop'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { LangData } from '../../../constants/lang'
import { FigureDownloadDialog } from '../print/FigureDownloadDialog'
import { downloadUrl } from '../print/download'
import { coloredObj, type PetMesh, type PrintBlocks } from './mesh'
import './petPrint.css'

const heights = [50, 75, 100, 125, 150, 200]

type Props = {
    species: PetSpecies
    current: LangData
    pose: FrozenPose
    name: string
    credit: string
    edit: (height: number) => void
    initialHeight?: number
    blocks: PrintBlocks
}

function Preview({ mesh, pose, current, name }: Pick<Props, 'pose' | 'current' | 'name'> & { mesh: PetMesh }) {
    const canvas = useRef<HTMLCanvasElement>(null)
    const orbit = useRef<OrbitControls | null>(null)
    const [failed, setFailed] = useState(false)
    useEffect(() => {
        const element = canvas.current!
        let renderer: THREE.WebGLRenderer
        try { renderer = new THREE.WebGLRenderer({ canvas: element, antialias: true, alpha: true }) }
        catch { queueMicrotask(() => setFailed(true)); return }
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
        const geometry = new THREE.BufferGeometry()
        const positions = new Float32Array(mesh.triangles.length * 3)
        const colors = new Float32Array(positions.length)
        const color = new THREE.Color()
        mesh.triangles.forEach((vertex, i) => {
            positions.set(mesh.positions.subarray(vertex * 3, vertex * 3 + 3), i * 3)
            if (i % 3 === 0) color.setHex(mesh.colors[i / 3])
            color.toArray(colors, i * 3)
        })
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
        geometry.computeVertexNormals()
        geometry.computeBoundingSphere()
        const { radius, center } = geometry.boundingSphere!
        const object = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }))
        object.position.copy(center).negate()
        const scene = new THREE.Scene()
        const key = new THREE.DirectionalLight(0xfff5e9, 2.1)
        key.position.set(4, 7, 5).setLength(radius * 3)
        key.castShadow = object.castShadow = renderer.shadowMap.enabled = true
        key.shadow.mapSize.set(1024, 1024)
        key.shadow.camera = new THREE.OrthographicCamera(-radius, radius, radius, -radius, .1, 6 * radius)
        const ground = new THREE.Mesh(new THREE.PlaneGeometry(radius * 5, radius * 5), new THREE.ShadowMaterial({ opacity: .32 }))
        ground.position.y = -center.y
        ground.rotation.x = -Math.PI / 2
        ground.receiveShadow = true
        scene.add(object, ground, key, new THREE.HemisphereLight(0xffffff, 0xd1ddec, 1.95))
        const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10 * radius)
        camera.position.setFromSphericalCoords(radius * 4, Math.PI / 2 - pose.camera.elevation, pose.camera.azimuth)
        const controls = new OrbitControls(camera, element)
        controls.enablePan = false
        controls.minZoom = .5
        controls.maxZoom = 5
        controls.rotateSpeed = .7
        orbit.current = controls
        const draw = () => renderer.render(scene, camera)
        function onKey(event: KeyboardEvent) {
            if (event.metaKey || event.ctrlKey || event.altKey) return
            switch (event.key) {
                case 'ArrowLeft': controls.rotateLeft(.16); break
                case 'ArrowRight': controls.rotateLeft(-.16); break
                case 'ArrowUp': controls.rotateUp(.16); break
                case 'ArrowDown': controls.rotateUp(-.16); break
                case 'Home': controls.reset(); break
                case '+': case '=': camera.zoom = Math.min(controls.maxZoom, camera.zoom * 1.1); break
                case '-': camera.zoom = Math.max(controls.minZoom, camera.zoom / 1.1); break
                default: return
            }
            event.preventDefault()
            camera.updateProjectionMatrix()
            draw()
        }
        const resize = () => {
            const { clientWidth: w, clientHeight: h } = element
            if (!w || !h) return
            const unit = radius * 1.02 / Math.min(w, h)
            camera.right = w * unit
            camera.left = -camera.right
            camera.top = h * unit
            camera.bottom = -camera.top
            camera.updateProjectionMatrix()
            renderer.setSize(w, h, false)
            draw()
        }
        const observer = new ResizeObserver(resize)
        observer.observe(element)
        controls.addEventListener('change', draw)
        element.addEventListener('keydown', onKey)
        element.addEventListener('webglcontextrestored', resize)
        resize()
        return () => {
            observer.disconnect()
            element.removeEventListener('keydown', onKey)
            element.removeEventListener('webglcontextrestored', resize)
            controls.removeEventListener('change', draw)
            controls.dispose()
            orbit.current = null
            geometry.dispose()
            object.material.dispose()
            ground.geometry.dispose()
            ground.material.dispose()
            key.shadow.dispose()
            renderer.dispose()
        }
    }, [mesh, pose])
    return failed ? <p role="status">{current.mcmodal.previewUnavailable}</p> : <>
        <canvas ref={canvas} tabIndex={0} aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home + -" aria-label={name + ' · ' + current.pet.viewport.title} />
        <button type="button" className="vp-btn vp-icon" aria-label={current.headSymmetry.resetView}
            onClick={() => orbit.current?.reset()}>
            <Icon icon="pixelarticons:reload" aria-hidden="true" />
        </button>
    </>
}

export default function PetPrintDesk({ species, current, blocks, name, pose, credit, edit, initialHeight }: Props) {
    const [mesh, setMesh] = useState<PetMesh | null>()
    const [height, setHeight] = useState(() => heights.find(mm => mm === initialHeight) ?? 100)
    const [pending, setPending] = useState(false)
    const [failed, setFailed] = useState(false)
    const [attempt, setAttempt] = useState(0)
    const t = current.petPrint
    useEffect(() => {
        let worker: Worker | undefined
        let cancelled = false
        function finish(data: PetMesh | null) {
            worker?.terminate()
            if (!cancelled) setMesh(data)
        }
        queueMicrotask(() => {
            if (cancelled) return
            try {
                worker = new Worker(new URL('./mesh.worker.ts', import.meta.url), { type: 'module' })
                worker.onmessage = e => finish(e.data)
                worker.onerror = () => finish(null)
                worker.postMessage(blocks)
            } catch { finish(null) }
        })
        return () => {
            cancelled = true
            worker?.terminate()
        }
    }, [blocks, attempt])

    function download() {
        setPending(false)
        if (!mesh) return
        try {
            const blob = new Blob([coloredObj(mesh, height, credit)], { type: 'model/obj' })
            const url = URL.createObjectURL(blob)
            try {
                downloadUrl(url, name.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 64) + '_' + height + 'mm.obj')
                trackPetExport(species, 'obj')
            }
            finally { setTimeout(() => URL.revokeObjectURL(url), 1000) }
            setFailed(false)
        } catch { setFailed(true) }
    }
    return <section className="pp-panel pet-print">
        <header>
            <h2 dir="auto">{name}</h2>
            <button className="vp-btn" type="button" onClick={() => edit(height)}>
                <Icon icon="pixelarticons:edit" aria-hidden="true" />{current.petPaper.edit}
            </button>
        </header>
        <div className="pet-print-stage">
            {mesh ? <Preview {...{ current, name, mesh, pose }} />
                : mesh === null ? <div role="alert">{current.petPaper.failed}
                    <button className="vp-btn" type="button" onClick={() => {
                        setMesh(undefined)
                        setAttempt(n => n + 1)
                    }}>{current.figurePrint.retry}</button>
                </div> : <p role="status">{t.generating}</p>}
        </div>
        <div className="pp-tools">
            <div className="pp-row">
                <label>{t.height}
                    <select value={height} onChange={e => setHeight(Number(e.target.value))}>
                        {heights.map(mm => <option key={mm} value={mm}>{mm} mm</option>)}
                    </select>
                </label>
                <button className="vp-btn vp-main" type="button" disabled={!mesh || pending} onClick={() => setPending(true)}>
                    <Icon icon="pixelarticons:download" aria-hidden="true" />{t.download}
                </button>
            </div>
            <p>{t.hint}</p>
            {mesh && mesh.shells > 1 && <p role="status" className="pet-print-warning">{t.separate}</p>}
            {failed && <p role="alert">{current.figureOrigami.exportFailed}</p>}
        </div>
        {mesh && pending && <FigureDownloadDialog current={current} onClose={() => setPending(false)} onDownload={download} />}
    </section>
}
