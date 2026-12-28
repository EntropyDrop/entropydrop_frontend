import { useId, useLayoutEffect, useRef } from 'react'
import { Icon } from '@iconify/react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { createFold, createPaperStage } from './paperFold'
import type { PaperPart } from './types'

interface PreviewProps {
    parts: PaperPart[]
    selected: number | null
    progress: number
    onSelect: (id: number | null) => void
    label: string
    unavailable: string
    resetLabel: string
    view?: [number, number]
}

function createPreview(renderer: THREE.WebGLRenderer, marker: SVGGElement, parts: PaperPart[], yaw: number, tilt: number) {
    const canvas = renderer.domElement
    const scene = new THREE.Scene()
    const stage = new THREE.Group()
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5000)
    camera.position.setFromSphericalCoords(2500, Math.PI / 2 - tilt, yaw)
    const controls = new OrbitControls(camera, canvas)
    controls.minZoom = 0.5
    controls.maxZoom = 5
    controls.rotateSpeed = 0.65
    const nets = parts.map(createFold)
    const bounds = new THREE.Box3()
    const unprinted = new THREE.MeshLambertMaterial({ color: 0xfcf8ed, side: THREE.BackSide })
    const items = parts.map((part, i) => {
        const net = nets[i]
        const material = new THREE.MeshLambertMaterial({
            map: net.map, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
        })
        const mesh = new THREE.Mesh(net.geometry, material)
        const back = new THREE.Mesh(net.geometry, unprinted)
        mesh.name = part.name
        mesh.userData.id = back.userData.id = part.id
        mesh.castShadow = mesh.receiveShadow = true
        const seams = new THREE.LineSegments(net.edges, new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }))
        mesh.add(back, seams)
        stage.add(mesh)
        const center = new THREE.Vector3(...part.center)
        const rotation = new THREE.Quaternion(...part.rotation)
        const half = new THREE.Vector3(...part.size).multiplyScalar(0.5)
        const local = new THREE.Box3(half.clone().negate(), half)
        bounds.union(local.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(rotation).setPosition(center)))
        return { net, mesh, back, seams, center, rotation }
    })
    const origin = bounds.getCenter(new THREE.Vector3())
    for (const item of items) item.center.sub(origin)
    const extent = bounds.getSize(new THREE.Vector3()).length() || 1
    const key = new THREE.DirectionalLight(0xfff8ef, 2)
    key.position.set(0.8, 1.6, 1).multiplyScalar(extent)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    key.shadow.normalBias = extent * 0.002
    key.shadow.bias = -0.0003
    const side = extent * 0.7
    key.shadow.camera = new THREE.OrthographicCamera(-side, side, side, -side, 0.1, extent * 4)
    const fill = new THREE.DirectionalLight(0xeaf5ff, 0.75)
    fill.position.set(-3, 2, 4)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(extent * 2, extent * 2), new THREE.ShadowMaterial())
    ground.rotation.x = -Math.PI / 2
    ground.position.y = bounds.min.y - origin.y
    ground.receiveShadow = true
    scene.add(stage, key, fill, new THREE.HemisphereLight(0xfffcfa, 0xb1c2d0, 1.7), ground)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.type = THREE.PCFShadowMap

    let width = 0, height = 0, progress = 1
    let selected: number | null = null
    const setStage = createPaperStage(camera, stage, items)
    const temp = new THREE.Vector3()
    const arrow = marker.querySelector('[data-arrow]')!
    const leader = marker.querySelector('[data-leader]')!
    const badge = marker.querySelector('[data-badge]')!
    function draw() {
        if (!width || !height) return
        renderer.render(scene, camera)

        const active = items.find(item => item.mesh.userData.id === selected)
        marker.style.display = active ? '' : 'none'
        if (!active) return
        // Keep the printed number outside the part, including on large faces.
        const panel = active.net.geometry.getAttribute('position')
        bounds.makeEmpty()
        for (let i = 0; i < panel.count; i++) {
            bounds.expandByPoint(temp.fromBufferAttribute(panel, i).applyMatrix4(active.mesh.matrixWorld).project(camera))
        }
        const point = bounds.getCenter(temp)
        const px = (1 + point.x) * width / 2, py = (1 - point.y) * height / 2
        const offX = (bounds.max.x - bounds.min.x) * width / 4 + 22
        const offY = (bounds.max.y - bounds.min.y) * height / 4 + 18
        const bx = THREE.MathUtils.clamp(px + (px < width / 2 ? -offX : offX), 24, width - 24)
        const by = THREE.MathUtils.clamp(py + (py < height / 2 ? -offY : offY), 20, height - 20)
        leader.setAttribute('d', `M${(px + bx) / 2} ${(py + by) / 2}L${bx} ${by}`)
        badge.setAttribute('transform', `translate(${bx} ${by})`)
        const destination = temp.copy(active.center).applyMatrix4(stage.matrixWorld).project(camera)
        const dx = (1 + destination.x) * width / 2, dy = (1 - destination.y) * height / 2
        arrow.setAttribute('d', progress >= 0.5 && Math.hypot(px - dx, py - dy) > 12 ? `M${px} ${py}L${dx} ${dy}` : '')
    }

    function update(t: number, id: number | null) {
        const moved = progress !== t
        progress = t
        selected = id
        if (!width || !height) return
        const { fold, join } = setStage(t, width, height)
        items.forEach(({ mesh, back, seams }) => {
            back.visible = t < 0.5
            const active = mesh.userData.id === id
            mesh.material.color.setHex(id === null || active ? 0xffffff : 0x9da8a9)
            seams.material.color.setHex(active ? 0xb2ff7e : 0x182419)
            seams.material.opacity = active ? 0.96 : 0.44 - 0.33 * fold
            seams.material.depthTest = !active
            seams.renderOrder = active ? 2 : 1
        })
        ground.visible = join > 0
        ground.material.opacity = 0.28 * join
        key.shadow.intensity = 0.5 * join
        renderer.shadowMap.needsUpdate = (moved && join > 0) || !key.shadow.map
        draw()
    }

    function resize() {
        width = canvas.clientWidth
        height = canvas.clientHeight
        if (!width || !height) return
        renderer.setSize(width, height, false)
        update(progress, selected)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    function lost(event: Event) {
        event.preventDefault()
        canvas.hidden = true
    }
    function restore() {
        canvas.hidden = false
        resize()
    }
    controls.addEventListener('change', draw)
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restore)
    return {
        update,
        controls,
        reset() {
            if (width && height) setStage(progress, width, height, true)
            controls.reset()
        },
        pick(x: number, y: number) {
            const rect = canvas.getBoundingClientRect()
            const ray = new THREE.Raycaster()
            ray.setFromCamera(new THREE.Vector2((x - rect.left) * 2 / rect.width - 1, 1 - (y - rect.top) * 2 / rect.height), camera)
            const hit = ray.intersectObjects(items.flatMap(({ mesh, back }) => [mesh, back]), false)[0]
            return hit?.object.userData.id ?? null
        },
        dispose() {
            observer.disconnect()
            canvas.removeEventListener('webglcontextlost', lost)
            canvas.removeEventListener('webglcontextrestored', restore)
            controls.removeEventListener('change', draw)
            controls.dispose()
            for (const { net, mesh, seams } of items) {
                net.geometry.dispose()
                net.edges.dispose()
                net.map.dispose()
                mesh.material.dispose()
                seams.material.dispose()
            }
            ground.material.dispose()
            ground.geometry.dispose()
            key.shadow.dispose()
            unprinted.dispose()
            renderer.dispose()
        },
    }
}

export function PaperPreview({ parts, selected, progress, onSelect, label, unavailable, resetLabel, view }: PreviewProps) {
    const canvas = useRef<HTMLCanvasElement>(null)
    const marker = useRef<SVGGElement>(null)
    const preview = useRef<ReturnType<typeof createPreview> | null>(null)
    const press = useRef<THREE.Vector2 | null>(null)
    const arrowId = useId()
    const [yaw, tilt] = view ?? [-0.59, 0.277]
    useLayoutEffect(() => {
        const node = canvas.current!
        let renderer: THREE.WebGLRenderer
        try {
            renderer = new THREE.WebGLRenderer({ canvas: node, alpha: true, antialias: true })
        } catch {
            node.hidden = true
            return
        }
        node.hidden = false
        const instance = createPreview(renderer, marker.current!, parts, yaw, tilt)
        preview.current = instance
        return () => {
            instance.dispose()
            preview.current = null
        }
    }, [parts, yaw, tilt])
    useLayoutEffect(() => {
        preview.current?.update(progress, selected)
    }, [progress, selected, parts, yaw, tilt])

    return (
        <div className="relative size-full overflow-hidden">
            <canvas ref={canvas} className="peer size-full cursor-grab active:cursor-grabbing focus-visible:-outline-offset-2" tabIndex={0} aria-label={label}
                onPointerDown={event => {
                    press.current = event.isPrimary && event.button === 0 ? new THREE.Vector2(event.clientX, event.clientY) : null
                }}
                onPointerMove={event => {
                    if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 5) press.current = null
                }}
                onPointerCancel={() => { press.current = null }}
                onPointerUp={event => {
                    if (!press.current || !preview.current) return
                    press.current = null
                    const hit = preview.current.pick(event.clientX, event.clientY)
                    onSelect(hit === selected ? null : hit)
                }}
                onKeyDown={event => {
                    const controls = preview.current?.controls
                    if (!controls || event.metaKey || event.ctrlKey || event.altKey) return
                    switch (event.key) {
                        case 'ArrowLeft': controls.rotateLeft(0.16); break
                        case 'ArrowRight': controls.rotateLeft(-0.16); break
                        case 'ArrowUp': controls.rotateUp(0.16); break
                        case 'ArrowDown': controls.rotateUp(-0.16); break
                        case '+': case '=': controls.dollyIn(0.85); break
                        case '-': controls.dollyOut(0.85); break
                        case 'Home': preview.current?.reset(); break
                        case 'Escape': onSelect(null); break
                        default: return
                    }
                    event.preventDefault()
                }}
            />
            <p role="status" className="hidden size-full place-items-center px-6 text-center text-sm peer-[[hidden]]:grid">{unavailable}</p>
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full peer-[[hidden]]:hidden">
                <defs>
                    <marker id={arrowId} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                        <path d="M0 0L6 3L0 6Z" fill="#bcff91" />
                    </marker>
                </defs>
                <g ref={marker} className="drop-shadow-[0_1px_2px_#000]">
                    <path data-arrow="" stroke="#bcff91" strokeWidth="2" strokeDasharray="4 3" markerEnd={`url(#${arrowId})`} />
                    <path data-leader="" stroke="#bcff91" strokeWidth="1.5" />
                    <g data-badge="">
                        <rect x="-16" y="-12" width="32" height="24" fill="#bcff91" stroke="#172515" />
                        <text y="5" textAnchor="middle" fontWeight="bold" fontSize="14" fill="#172515">{selected?.toString().padStart(2, '0')}</text>
                    </g>
                </g>
            </svg>
            <button type="button" onClick={() => preview.current?.reset()}
                className="absolute top-2 left-2 inline-flex min-h-9 cursor-pointer items-center gap-1.5 border border-white/20 bg-black/60 px-2 text-xs text-white/90 hover:bg-black/90 peer-[[hidden]]:hidden">
                <Icon icon="pixelarticons:reload" aria-hidden="true" />
                {resetLabel}
            </button>
        </div>
    )
}
