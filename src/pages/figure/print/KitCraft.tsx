import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import type { LangData } from '../../../constants/lang'
import type { FigureOutput } from './figureEngine'
import { createAssemblyPreview } from './explodedView'

// Render two stills of this customer's actual kit with a single short-lived
// renderer. The sticker image comes from the same build as both models.
function renderKit(output: FigureOutput, blank: HTMLCanvasElement, finished: HTMLCanvasElement) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    const assembly = createAssemblyPreview(output.parts, output.isSlim, output.modelType, output.headOuterScale)
    try {
        renderer.setSize(blank.width, blank.height, false)
        const scene = new THREE.Scene()
        const group = new THREE.Group()
        group.rotation.x = -Math.PI / 2
        for (const item of assembly.items) group.add(item.pivot)
        const light = new THREE.DirectionalLight(0xfff8f0, 2.4)
        light.position.set(3, 6, 4)
        scene.add(group, light, new THREE.HemisphereLight(0xffffff, 0x8497b4, 1.7))
        for (const canvas of [blank, finished]) {
            const exploded = canvas === blank
            assembly.setAnimationProgress(exploded ? 0 : 1)
            group.updateMatrixWorld(true)
            const bounds = new THREE.Box3()
            for (const { pivot } of assembly.items) if (pivot.visible) bounds.expandByObject(pivot)
            const span = bounds.getSize(new THREE.Vector3()).y * .64
            const width = span * canvas.width / canvas.height
            const camera = new THREE.OrthographicCamera(-width, width, span, -span, .1, 1000)
            const center = bounds.getCenter(new THREE.Vector3())
            camera.position.set(300, 115, exploded ? 140 : -175).add(center)
            camera.lookAt(center)
            renderer.render(scene, camera)
            canvas.getContext('2d')!.drawImage(renderer.domElement, 0, 0)
        }
    } finally {
        assembly.dispose()
        renderer.dispose()
        renderer.forceContextLoss()
    }
}

export function KitCraft({ current, output }: { current: LangData; output: FigureOutput }) {
    const t = current.kitCraft
    const blank = useRef<HTMLCanvasElement>(null)
    const finished = useRef<HTMLCanvasElement>(null)
    const [fallback, setFallback] = useState(false)
    useEffect(() => {
        const handle = requestAnimationFrame(() => {
            if (!blank.current || !finished.current) return
            try { renderKit(output, blank.current, finished.current) }
            catch { setFallback(true) }
        })
        return () => cancelAnimationFrame(handle)
    }, [output])
    return <section className="kit-process">
        <h3>{t.process}</h3>
        <div className="kit-steps">
            <figure>
                <div>{fallback ? <img src="/images/figure_trio_showcase.webp" alt={t.examples} />
                    : <canvas width="720" height="460" ref={blank} aria-label={t.relief} />}</div>
                <figcaption><h4><span>01</span>{t.relief}</h4>{t.reliefBody}</figcaption>
            </figure>
            <figure>
                <div className="kit-sheet">
                    <img src={output.previewStickerUrl || output.stickerUrl} alt={current.figurePrint.stickerAlt} />
                </div>
                <figcaption><h4><span>02</span>{t.cutting}</h4>{t.cuttingBody}</figcaption>
            </figure>
            <figure>
                <div>{fallback ? <img src="/images/figure_duo_showcase.webp" alt={t.examples} />
                    : <canvas width="720" height="460" ref={finished} aria-label={t.joints} />}</div>
                <figcaption><h4><span>03</span>{t.joints}</h4>{t.jointsBody}</figcaption>
            </figure>
        </div>
    </section>
}
