import * as THREE from 'three'
import { connectorFrame } from '../../../lib/minefigure/web_model/src/mcModel/connectorFrame'
import type { FigurePart } from './figureEngine'

// Three stores vertex colors in linear space. Keep the same plastic shade on
// the bare model, exposed edges, and connectors without tinting white stickers.
export const BLANK_COLOR = new THREE.Color(0xe8e8e8)

export function createPreviewPart(part: FigurePart, options?: { cloneGeometry?: boolean }) {
    const content = new THREE.Group()
    const ownedGeometries: THREE.BufferGeometry[] = []
    const colors: { geometry: THREE.BufferGeometry; printed: THREE.BufferAttribute | THREE.InterleavedBufferAttribute; voxel: THREE.BufferAttribute | THREE.InterleavedBufferAttribute }[] = []
    const isConnector = part.id === 'shortConnector' || part.id === 'longConnector'
    const meshes = part.meshes.map(({ geometry: source }) => {
        // Each viewport owns its color binding; never mutate shared export data.
        const needsColorCopy = source.hasAttribute('color') && (source.hasAttribute('stickerCoverage') || options?.cloneGeometry)
        const shouldClone = !isConnector && (source.hasAttribute('voxelColor') || needsColorCopy)
        const geometry = shouldClone ? source.clone() : source
        if (geometry !== source) ownedGeometries.push(geometry)
        const printed = geometry.getAttribute('color')
        const coverage = geometry.getAttribute('stickerCoverage')
        if (geometry !== source && printed && coverage) {
            for (let i = 0; i < printed.count; i++) {
                if (coverage.getX(i) < 0.5) printed.setXYZ(i, BLANK_COLOR.r, BLANK_COLOR.g, BLANK_COLOR.b)
            }
        }
        if (geometry !== source && geometry.hasAttribute('voxelColor')) {
            colors.push({ geometry, printed, voxel: geometry.getAttribute('voxelColor') })
        }
        if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
        const hasColor = !isConnector && !!printed
        const material = new THREE.MeshLambertMaterial({
            vertexColors: hasColor,
            ...(hasColor ? {} : { color: BLANK_COLOR }),
        })
        const mesh = new THREE.Mesh(geometry, material)
        mesh.castShadow = true
        mesh.receiveShadow = true
        content.add(mesh)
        return mesh
    })
    // The printing flat makes the connector bounds asymmetric about the mating centres.
    const center = isConnector
        ? connectorFrame(part.id === 'shortConnector').origin
        : new THREE.Box3().setFromObject(content).getCenter(new THREE.Vector3())
    const pivot = new THREE.Group()
    // Geometry contains the assembled offsets. Move the pivot, not the shared STL geometry.
    content.position.copy(center).negate()
    pivot.position.copy(center).add(new THREE.Vector3(...part.position))
    pivot.add(content)
    return {
        part, content, pivot, meshes, initialPosition: pivot.position.clone(),
        setVoxelMode(value: boolean) {
            colors.forEach(({ geometry, printed, voxel }) => geometry.setAttribute('color', value ? voxel : printed))
        },
        dispose() {
            meshes.forEach(mesh => mesh.material.dispose())
            colors.forEach(({ geometry, printed }) => {
                // Keep both color buffers attached so Three can release either
                // mode's GPU allocation, including one switched out of view.
                geometry.setAttribute('color', printed)
            })
            ownedGeometries.forEach(geometry => geometry.dispose())
        },
    }
}
