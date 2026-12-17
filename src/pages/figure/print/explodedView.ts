import * as THREE from 'three'
import { assemblySockets, MODEL_MM_PER_UNIT, normalizeAssemblySettings, type HoleId } from '../../../lib/minefigure/shared/assemblySettings.js'
import { cuteModelPose } from '../../../lib/minefigure/web_model/src/mcModel/cute'
import type { FigurePart, PrintPartId } from './figureEngine'
import { createPreviewPart } from './previewParts'
import { createFigureStickerSheet, isStickerPartId, type StickerSourcePart } from './previewStickers'
import { DEFAULT_PRINT_MODEL, getPrintModelProfile, type PrintModelType } from './figureModels'
import { evaluateFigureAssemblyStage, smoothWindow, type FigureAssemblyStage } from './figureAssemblyAnimation'

export type AssemblyLabel =
    | PrintPartId
    | 'leftHipJoint'
    | 'rightHipJoint'
    | 'leftShoulderJoint'
    | 'rightShoulderJoint'
    | 'leftArmMidJoint'
    | 'rightArmMidJoint'
    | 'leftLegMidJoint'
    | 'rightLegMidJoint'
    | 'leftTube'
    | 'rightTube'

export interface AssemblyItem {
    key: string
    label: AssemblyLabel
    pivot: THREE.Group
    meshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]
    assembled: THREE.Vector3
    exploded: THREE.Vector3
    explodedRotation: THREE.Quaternion
    explodedOnly: boolean
    tubeLengthMm?: number
}

type SocketKey =
    | HoleId
    | 'leftArmUpperBottom' | 'leftArmLowerTop'
    | 'rightArmUpperBottom' | 'rightArmLowerTop'
    | 'leftLegUpperBottom' | 'leftLegLowerTop'
    | 'rightLegUpperBottom' | 'rightLegLowerTop'

interface Socket { item: AssemblyItem; anchor: THREE.Vector3; normal: THREE.Vector3 }

const PART_INDICES = { head: 0, torso: 1, leftArm: 2, rightArm: 3, leftLeg: 4, rightLeg: 5 } as const
const UP = new THREE.Vector3(0, 1, 0)
// The two clip halves are mirrored and rotated 145° in buildConnector.
const CONNECTOR_AXIS = new THREE.Vector3(Math.sin(THREE.MathUtils.degToRad(17.5)), Math.cos(THREE.MathUtils.degToRad(17.5)), 0)
export const ARM_TUBE_OUTER_DIAMETER_MM = 4
export const ARM_TUBE_LENGTH_MM = 12

function standardPartOrigin(partIndex: number, isSlim: boolean): [number, number, number] {
    const armY = isSlim ? 5.5 : 6
    if (partIndex === 0) return [0, 0, 14]
    if (partIndex === 1) return [0, 0, 4]
    if (partIndex === 2) return [0, armY, 4]
    if (partIndex === 3) return [0, -armY, 4]
    if (partIndex === 4) return [0, 2, -8]
    return [0, -2, -8]
}

function socketPosition(socket: Socket, exploded: boolean) {
    return socket.anchor.clone().add(exploded ? socket.item.exploded : socket.item.assembled)
}

/** Separate preview instances own their poses/materials, never the exported STL geometry. */
export function createAssemblyPreview(parts: FigurePart[], isSlim: boolean, modelType: PrintModelType = DEFAULT_PRINT_MODEL) {
    const { cuteMode, modelScale } = getPrintModelProfile(modelType)
    const previews: ReturnType<typeof createPreviewPart>[] = []
    const stickerSources: StickerSourcePart[] = []
    const items: AssemblyItem[] = parts.map(part => {
        const stickerPartId = isStickerPartId(part.id) ? part.id : null
        const preview = createPreviewPart(part, { cloneGeometry: stickerPartId !== null })
        previews.push(preview)
        if (stickerPartId) {
            stickerSources.push({
                partId: stickerPartId,
                pivot: preview.pivot,
                content: preview.content,
                meshes: preview.meshes,
            })
        }
        return { key: part.id, label: part.id as PrintPartId, pivot: preview.pivot, meshes: preview.meshes,
            assembled: preview.initialPosition, exploded: preview.initialPosition.clone(),
            explodedRotation: new THREE.Quaternion(), explodedOnly: false }
    })
    const stickerSheet = createFigureStickerSheet(stickerSources, isSlim, modelType)
    const byId = new Map(items.map(item => [item.key, item]))
    const settings = normalizeAssemblySettings({}, cuteMode, modelScale)
    const hasSplitArms = byId.has('leftArmUpper') || byId.has('rightArmUpper')
    const hasSplitLegs = byId.has('leftLegUpper') || byId.has('rightLegUpper')
    const hasSplitLimbs = hasSplitArms || hasSplitLegs

    const sockets = new Map<SocketKey, Socket>()
    for (const [id, index] of Object.entries(PART_INDICES)) {
        const splitKey = `${id}Upper`
        const item = byId.get(id) ?? byId.get(splitKey)
        const part = parts.find(entry => entry.id === id) ?? parts.find(entry => entry.id === splitKey)
        if (!item || !part) continue
        const pose = cuteMode
            ? cuteModelPose(index, isSlim, modelScale)
            : { position: standardPartOrigin(index, isSlim), rotationX: 0 }
        const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pose.rotationX)
        for (const socket of assemblySockets(index, settings, isSlim, cuteMode, modelScale)) {
            const wideShoulder = !cuteMode && !isSlim && (socket.id === 'leftArm' || socket.id === 'rightArm')
            const depthMm = wideShoulder ? settings.wideArmHoleDepthMm : settings.holeDepths[socket.id]
            const depth = depthMm / MODEL_MM_PER_UNIT
            const normal = new THREE.Vector3(...socket.normal)
            const surface = new THREE.Vector3(...socket.center).addScaledVector(normal, depth - socket.length / 2)
                .applyQuaternion(rotation).add(new THREE.Vector3(...pose.position)).add(new THREE.Vector3(...part.position))
            sockets.set(socket.id, { item, anchor: surface.sub(item.assembled), normal: normal.applyQuaternion(rotation) })
        }
    }

    // Register mid-limb split sockets for STD-10cm (upper <-> lower halves).
    const splitGap = 0.01 * modelScale
    const splitSpecs = [
        ['leftArm', 2, 'leftArmUpperBottom', 'leftArmLowerTop'],
        ['rightArm', 3, 'rightArmUpperBottom', 'rightArmLowerTop'],
        ['leftLeg', 4, 'leftLegUpperBottom', 'leftLegLowerTop'],
        ['rightLeg', 5, 'rightLegUpperBottom', 'rightLegLowerTop'],
    ] as const
    for (const [limb, index, upperKey, lowerKey] of splitSpecs) {
        const upperItem = byId.get(`${limb}Upper`), lowerItem = byId.get(`${limb}Lower`)
        const upperPart = parts.find(entry => entry.id === `${limb}Upper`)
        const lowerPart = parts.find(entry => entry.id === `${limb}Lower`)
        if (!upperItem || !lowerItem || !upperPart || !lowerPart) continue
        const origin = standardPartOrigin(index, isSlim)
        const upperSurface = new THREE.Vector3(origin[0], origin[1], origin[2] + splitGap / 2)
            .add(new THREE.Vector3(...upperPart.position))
        const lowerSurface = new THREE.Vector3(origin[0], origin[1], origin[2] - splitGap / 2)
            .add(new THREE.Vector3(...lowerPart.position))
        sockets.set(upperKey, { item: upperItem, anchor: upperSurface.sub(upperItem.assembled), normal: new THREE.Vector3(0, 0, -1) })
        sockets.set(lowerKey, { item: lowerItem, anchor: lowerSurface.sub(lowerItem.assembled), normal: new THREE.Vector3(0, 0, 1) })
    }

    const legHipGap = (hasSplitLegs ? 7 : 8) * modelScale
    const limbSplitGap = 6 * modelScale
    byId.get('head')?.exploded.add(new THREE.Vector3(0, 0, 9 * modelScale))
    byId.get('leftLeg')?.exploded.add(new THREE.Vector3(0, 2 * modelScale, -legHipGap))
    byId.get('rightLeg')?.exploded.add(new THREE.Vector3(0, -2 * modelScale, -legHipGap))
    byId.get('leftLegUpper')?.exploded.add(new THREE.Vector3(0, 2 * modelScale, -legHipGap))
    byId.get('leftLegLower')?.exploded.add(new THREE.Vector3(0, 2 * modelScale, -(legHipGap + limbSplitGap)))
    byId.get('rightLegUpper')?.exploded.add(new THREE.Vector3(0, -2 * modelScale, -legHipGap))
    byId.get('rightLegLower')?.exploded.add(new THREE.Vector3(0, -2 * modelScale, -(legHipGap + limbSplitGap)))
    for (const [limb, hole] of [['leftArm', 'torsoLeftArm'], ['rightArm', 'torsoRightArm']] as const) {
        const normal = sockets.get(hole)?.normal
        if (!normal) continue
        byId.get(limb)?.exploded.addScaledVector(normal, 8 * modelScale)
        byId.get(`${limb}Upper`)?.exploded.addScaledVector(normal, 8 * modelScale)
        byId.get(`${limb}Lower`)?.exploded.addScaledVector(normal, 8 * modelScale).add(new THREE.Vector3(0, 0, -limbSplitGap))
    }

    // Reuse one printable short-joint geometry for hips, cute10/standard shoulders, and split limb joints.
    const shortPart = parts.find(part => part.id === 'shortConnector')
    const leftJoint = byId.get('shortConnector')
    if (shortPart && leftJoint) {
        leftJoint.label = 'leftHipJoint'
        const extraJoints: AssemblyLabel[] = ['rightHipJoint']
        if (modelType !== 'cute7') {
            extraJoints.push('leftShoulderJoint', 'rightShoulderJoint')
        }
        if (hasSplitArms) extraJoints.push('leftArmMidJoint', 'rightArmMidJoint')
        if (hasSplitLegs) extraJoints.push('leftLegMidJoint', 'rightLegMidJoint')
        for (const key of extraJoints) {
            const preview = createPreviewPart(shortPart)
            previews.push(preview)
            const joint: AssemblyItem = { key, label: key, pivot: preview.pivot, meshes: preview.meshes,
                assembled: preview.initialPosition, exploded: preview.initialPosition.clone(), explodedRotation: new THREE.Quaternion(), explodedOnly: true }
            items.push(joint)
            byId.set(key, joint)
        }
    }
    const ownedGeometries: THREE.BufferGeometry[] = []
    type JointGroup = 'neck' | 'hip' | 'shoulder' | 'limb'
    const connections: {
        from: Socket
        to: Socket
        item: AssemblyItem
        color: string
        group: JointGroup
        seatedOffsetFromAnchor: THREE.Vector3
        seatedRotation: THREE.Quaternion
    }[] = []
    function connect(fromId: SocketKey, toId: SocketKey, key: string, color: string, group: JointGroup) {
        const from = sockets.get(fromId), to = sockets.get(toId), item = byId.get(key)
        if (!from || !to || !item) return
        const start = socketPosition(from, true), end = socketPosition(to, true)
        const axisVec = item.tubeLengthMm ? UP : CONNECTOR_AXIS
        item.exploded.copy(start).lerp(end, 0.5)
        item.explodedRotation.setFromUnitVectors(axisVec, end.sub(start).normalize())
        const startAsm = socketPosition(from, false), endAsm = socketPosition(to, false)
        const seatedOffsetFromAnchor = startAsm.clone().lerp(endAsm, 0.5).sub(startAsm)
        const boreDir = from.normal.clone().normalize()
        const seatedRotation = new THREE.Quaternion().setFromUnitVectors(axisVec, boreDir)
        connections.push({ from, to, item, color, group, seatedOffsetFromAnchor, seatedRotation })
    }
    connect('torsoTop', 'headBottom', 'longConnector', '#9bd278', 'neck')
    connect('torsoLeftLeg', 'leftLeg', 'shortConnector', '#8cbbe8', 'hip')
    connect('torsoRightLeg', 'rightLeg', 'rightHipJoint', '#8cbbe8', 'hip')

    if (modelType !== 'cute7') {
        connect('torsoLeftArm', 'leftArm', 'leftShoulderJoint', '#e9c37b', 'shoulder')
        connect('torsoRightArm', 'rightArm', 'rightShoulderJoint', '#e9c37b', 'shoulder')
    } else for (const [fromId, toId, key] of [['torsoLeftArm', 'leftArm', 'leftTube'], ['torsoRightArm', 'rightArm', 'rightTube']] as const) {
        const from = sockets.get(fromId), to = sockets.get(toId)
        if (!from || !to) continue
        // Purchased tubes keep their specified dimensions in either preview pose.
        const start = socketPosition(from, false), end = socketPosition(to, false)
        const length = ARM_TUBE_LENGTH_MM / MODEL_MM_PER_UNIT
        const outerRadius = ARM_TUBE_OUTER_DIAMETER_MM / MODEL_MM_PER_UNIT / 2
        const ring = new THREE.Shape()
        ring.absarc(0, 0, outerRadius, 0, Math.PI * 2, false)
        const bore = new THREE.Path()
        bore.absarc(0, 0, outerRadius / 2, 0, Math.PI * 2, true)
        ring.holes.push(bore)
        const geometry = new THREE.ExtrudeGeometry(ring, { depth: length, bevelEnabled: false, curveSegments: 24 })
            .rotateX(-Math.PI / 2).translate(0, -length / 2, 0)
        ownedGeometries.push(geometry)
        const material = new THREE.MeshLambertMaterial({ color: '#dbece6' })
        const mesh = new THREE.Mesh(geometry, material)
        mesh.castShadow = true
        mesh.receiveShadow = true
        const pivot = new THREE.Group()
        pivot.add(mesh)
        const assembled = start.clone().lerp(end, 0.5)
        const item: AssemblyItem = { key, label: key, pivot, meshes: [mesh], assembled, exploded: assembled.clone(),
            explodedRotation: new THREE.Quaternion(), explodedOnly: true, tubeLengthMm: length * MODEL_MM_PER_UNIT }
        items.push(item)
        byId.set(key, item)
        connect(fromId, toId, key, '#e9c37b', 'shoulder')
    }

    if (hasSplitArms) {
        connect('leftArmUpperBottom', 'leftArmLowerTop', 'leftArmMidJoint', '#c8a6e8', 'limb')
        connect('rightArmUpperBottom', 'rightArmLowerTop', 'rightArmMidJoint', '#c8a6e8', 'limb')
    }
    if (hasSplitLegs) {
        // Anchor mid-leg connectors into the grounded lower legs so upper legs lower straight onto them.
        connect('leftLegLowerTop', 'leftLegUpperBottom', 'leftLegMidJoint', '#c8a6e8', 'limb')
        connect('rightLegLowerTop', 'rightLegUpperBottom', 'rightLegMidJoint', '#c8a6e8', 'limb')
    }

    const guides = new THREE.Group()
    const lines = connections.map(connection => {
        const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3))
        const line = new THREE.LineSegments(geometry, new THREE.LineDashedMaterial({ color: connection.color, dashSize: 0.35, gapSize: 0.22, transparent: true, opacity: 0.7 }))
        guides.add(line)
        return { ...connection, line }
    })
    function updateGuides() {
        for (const { from, to, item, line } of lines) {
            const start = from.anchor.clone().applyQuaternion(from.item.pivot.quaternion).add(from.item.pivot.position)
            const end = to.anchor.clone().applyQuaternion(to.item.pivot.quaternion).add(to.item.pivot.position)
            const positions = line.geometry.getAttribute('position') as THREE.BufferAttribute
            ;[start, item.pivot.position, item.pivot.position, end].forEach((point, index) => positions.setXYZ(index, point.x, point.y, point.z))
            positions.needsUpdate = true
            line.computeLineDistances()
            line.geometry.computeBoundingSphere()
        }
    }
    const connectedKeys = new Set(lines.map(entry => entry.item.key))
    const hasLegs = byId.has('torso') && (byId.has('leftLeg') || byId.has('rightLeg') || hasSplitLegs)
    const baseLegDropZ = hasLegs ? legHipGap : 0
    const baseLimbDropZ = hasLegs && hasSplitLegs ? limbSplitGap : 0
    const scratchDelta = new THREE.Vector3()
    const scratchStart = new THREE.Vector3()
    const scratchEnd = new THREE.Vector3()
    const scratchFloating = new THREE.Vector3()
    const scratchSeated = new THREE.Vector3()
    const scratchDir = new THREE.Vector3()
    const scratchRot = new THREE.Quaternion()
    const identityQuat = new THREE.Quaternion()

    let exploded = false
    const saved = {
        assembled: items.map(item => item.assembled.clone()),
        exploded: items.map(item => item.exploded.clone()),
    }
    function applyPositions() {
        stickerSheet.resetToPrinted()
        items.forEach((item, index) => {
            item.pivot.position.copy(saved[exploded ? 'exploded' : 'assembled'][index])
            item.pivot.quaternion.copy(exploded ? item.explodedRotation : identityQuat)
            item.pivot.visible = exploded || !item.explodedOnly
        })
        lines.forEach(({ line }) => {
            line.visible = true
            ;(line.material as THREE.LineDashedMaterial).opacity = 0.7
        })
        guides.visible = exploded
        updateGuides()
    }
    function setAnimationProgress(progress: number): FigureAssemblyStage {
        const stage = evaluateFigureAssemblyStage(progress)
        // Gently elevate the separated kit during Act 1 so foot-sole stickers glide cleanly above the floor grid
        const stickerLiftZ = baseLegDropZ > 0 ? 2.4 * modelScale * (1 - smoothWindow(progress, 0.43, 0.58)) : 0
        const limbLiftZ = baseLimbDropZ * (1 - stage.limbJoin)
        const torsoLiftZ = baseLegDropZ * (1 - stage.legSeat) + limbLiftZ + stickerLiftZ

        for (const item of items) {
            if (connectedKeys.has(item.key)) continue
            if (item.key === 'torso') {
                item.pivot.position.set(item.assembled.x, item.assembled.y, item.assembled.z + torsoLiftZ)
                item.pivot.quaternion.copy(identityQuat)
                item.pivot.visible = true
            } else if (item.key === 'head') {
                scratchDelta.copy(item.exploded).sub(item.assembled)
                item.pivot.position.copy(item.assembled).addScaledVector(scratchDelta, 1 - stage.headSeat)
                item.pivot.position.z += torsoLiftZ
                item.pivot.quaternion.copy(identityQuat)
                item.pivot.visible = true
            } else if (item.key === 'leftArm' || item.key === 'rightArm' || item.key === 'leftArmUpper' || item.key === 'rightArmUpper') {
                scratchDelta.copy(item.exploded).sub(item.assembled)
                item.pivot.position.copy(item.assembled).addScaledVector(scratchDelta, 1 - stage.armSeat)
                item.pivot.position.z += torsoLiftZ
                item.pivot.quaternion.copy(identityQuat)
                item.pivot.visible = true
            } else if (item.key === 'leftArmLower' || item.key === 'rightArmLower') {
                const lateralY = item.exploded.y - item.assembled.y
                item.pivot.position.set(
                    item.assembled.x,
                    item.assembled.y + lateralY * (1 - stage.armSeat),
                    item.assembled.z + torsoLiftZ - limbSplitGap * (1 - stage.limbJoin),
                )
                item.pivot.quaternion.copy(identityQuat)
                item.pivot.visible = true
            } else if (item.key === 'leftLeg' || item.key === 'rightLeg') {
                scratchDelta.copy(item.exploded).sub(item.assembled)
                item.pivot.position.set(
                    item.assembled.x + scratchDelta.x * (1 - stage.legAlign),
                    item.assembled.y + scratchDelta.y * (1 - stage.legAlign),
                    item.assembled.z + torsoLiftZ + scratchDelta.z * (1 - stage.legSeat),
                )
                item.pivot.quaternion.copy(identityQuat)
                item.pivot.visible = true
            } else if (item.key === 'leftLegUpper' || item.key === 'rightLegUpper') {
                const lateralY = item.exploded.y - item.assembled.y
                item.pivot.position.set(
                    item.assembled.x,
                    item.assembled.y + lateralY * (1 - stage.legAlign),
                    item.assembled.z + limbLiftZ + stickerLiftZ,
                )
                item.pivot.quaternion.copy(identityQuat)
                item.pivot.visible = true
            } else if (item.key === 'leftLegLower' || item.key === 'rightLegLower') {
                const lateralY = item.exploded.y - item.assembled.y
                item.pivot.position.set(
                    item.assembled.x,
                    item.assembled.y + lateralY * (1 - stage.legAlign),
                    item.assembled.z + stickerLiftZ,
                )
                item.pivot.quaternion.copy(identityQuat)
                item.pivot.visible = true
            } else {
                // Standalone fallback when connectors are previewed without a full body
                item.pivot.position.copy(item.assembled)
                item.pivot.quaternion.copy(identityQuat)
                item.pivot.visible = !item.explodedOnly
            }
        }

        // Update flat sticker sheet & flying patches AFTER body pivots move so trajectories target exact live faces
        stickerSheet.update(progress)

        let anyGuideVisible = false
        for (const { from, to, item, group, seatedOffsetFromAnchor, seatedRotation, line } of lines) {
            const insertT = group === 'limb'
                ? stage.limbJointConnectorInsert
                : group === 'hip'
                    ? stage.hipConnectorInsert
                    : group === 'shoulder'
                        ? stage.shoulderConnectorInsert
                        : stage.neckConnectorInsert
            const partSeatT = group === 'limb'
                ? stage.limbJoin
                : group === 'hip'
                    ? stage.legSeat
                    : group === 'shoulder'
                        ? stage.armSeat
                        : stage.headSeat
            const guideOpacity = group === 'limb'
                ? stage.limbGuideOpacity
                : group === 'hip'
                    ? stage.hipGuideOpacity
                    : group === 'shoulder'
                        ? stage.shoulderGuideOpacity
                        : stage.neckGuideOpacity

            scratchStart.copy(from.anchor).add(from.item.pivot.position)
            scratchEnd.copy(to.anchor).add(to.item.pivot.position)
            scratchFloating.copy(scratchStart).lerp(scratchEnd, 0.5)
            scratchSeated.copy(scratchStart).add(seatedOffsetFromAnchor)
            item.pivot.position.copy(scratchFloating).lerp(scratchSeated, insertT)

            scratchDir.copy(scratchEnd).sub(scratchStart)
            if (scratchDir.lengthSq() > 1e-8) {
                scratchDir.normalize()
                scratchRot.setFromUnitVectors(item.tubeLengthMm ? UP : CONNECTOR_AXIS, scratchDir)
            } else {
                scratchRot.copy(seatedRotation)
            }
            item.pivot.quaternion.copy(scratchRot).slerp(seatedRotation, insertT)
            // Hide internal connectors once their mating part is fully seated to avoid wall bleed
            item.pivot.visible = partSeatT < 0.995

            const showGuide = guideOpacity > 0.01
            line.visible = showGuide
            ;(line.material as THREE.LineDashedMaterial).opacity = guideOpacity
            if (showGuide) anyGuideVisible = true
        }

        guides.visible = anyGuideVisible
        updateGuides()
        return stage
    }
    applyPositions()
    return {
        items, guides, connections, updateGuides,
        hasSplitLimbs,
        stickerSheet: stickerSheet.group,
        stickerPatches: stickerSheet.patches,
        stickerSheetZ: stickerSheet.sheetZ,
        stickerSheetLayout: stickerSheet.sheetLayout,
        setAnimationProgress,
        setVoxelMode(value: boolean) {
            stickerSheet.resetToPrinted()
            previews.forEach(preview => preview.setVoxelMode(value))
        },
        setExploded(value: boolean) {
            if (value === exploded) return
            items.forEach((item, index) => saved[exploded ? 'exploded' : 'assembled'][index].copy(item.pivot.position))
            exploded = value
            applyPositions()
        },
        resetPositions() {
            items.forEach((item, index) => saved[exploded ? 'exploded' : 'assembled'][index].copy(exploded ? item.exploded : item.assembled))
            applyPositions()
        },
        dispose() {
            stickerSheet.dispose()
            previews.forEach(preview => preview.dispose())
            items.filter(item => item.tubeLengthMm).forEach(item => item.meshes.forEach(mesh => mesh.material.dispose()))
            ownedGeometries.forEach(geometry => geometry.dispose())
            lines.forEach(({ line }) => { line.geometry.dispose(); line.material.dispose() })
        },
    }
}
