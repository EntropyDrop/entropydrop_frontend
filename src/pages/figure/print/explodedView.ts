import * as THREE from 'three'
import { assemblySockets, MODEL_MM_PER_UNIT, normalizeAssemblySettings, type HoleId } from '../../../lib/minefigure/shared/assemblySettings.js'
import { cuteModelPose } from '../../../lib/minefigure/web_model/src/mcModel/cute'
import { standardPartOrigin, STANDARD_SPLIT_GAP } from '../../../lib/minefigure/web_model/src/mcModel/standard'
import { connectorFrame } from '../../../lib/minefigure/web_model/src/mcModel/connectorFrame'
import type { FigurePart, PrintPartId } from './figureEngine'
import { createPreviewPart } from './previewParts'
import { createFigureStickerSheet, isStickerPartId, type StickerSourcePart } from './previewStickers'
import { DEFAULT_PRINT_MODEL, getPrintModelProfile, type PrintModelType } from './figureModels'
import { clamp01, evaluateFigureAssemblyStage, smoothWindow, type FigureAssemblyStage } from './figureAssemblyAnimation'
import {
    blenderEulerDegToWorldQuat,
    createStd10FkEvaluator,
    evaluateStd10AirZUnits,
    evaluateStd10PoseConfig,
    ironmanSnap,
    sampleStd10ShowcaseTimeline,
    STD10_ARTICULATION_START_FRAME,
    STD10_BODY_KEYS,
    type Std10BodyKey,
    type Std10JointKey,
} from './std10Showcase'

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
export const ARM_TUBE_OUTER_DIAMETER_MM = 4
export const ARM_TUBE_LENGTH_MM = 12

function socketPosition(socket: Socket, exploded: boolean) {
    return socket.anchor.clone().add(exploded ? socket.item.exploded : socket.item.assembled)
}

/** Separate preview instances own their poses/materials, never the exported STL geometry. */
export function createAssemblyPreview(parts: FigurePart[], isSlim: boolean, modelType: PrintModelType = DEFAULT_PRINT_MODEL, headOuterScale?: number) {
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
    const settings = normalizeAssemblySettings({ headOuterScale }, cuteMode, modelScale)
    const stickerSheet = createFigureStickerSheet(stickerSources, isSlim, modelType, settings)
    const byId = new Map(items.map(item => [item.key, item]))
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
            : { position: standardPartOrigin(index, isSlim, modelScale), rotationX: 0 }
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

    // The split planes move with the body, but their clearance stays fixed.
    const splitGap = STANDARD_SPLIT_GAP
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
        const origin = standardPartOrigin(index, isSlim, modelScale)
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
        localAxis: THREE.Vector3
        seatedOffsetFromAnchor: THREE.Vector3
        seatedRotation: THREE.Quaternion
        boreDirAsm: THREE.Vector3
        fromBallLocal: THREE.Vector3
        toBallLocal: THREE.Vector3
        artBaseQuat: THREE.Quaternion
    }[] = []
    function connect(fromId: SocketKey, toId: SocketKey, key: string, color: string, group: JointGroup) {
        const from = sockets.get(fromId), to = sockets.get(toId), item = byId.get(key)
        if (!from || !to || !item) return
        const start = socketPosition(from, true), end = socketPosition(to, true)
        const frame = item.tubeLengthMm ? null : connectorFrame(key !== 'longConnector')
        // The flat end goes into the upper arm or thigh. Elbows are anchored
        // upper-to-lower, while knees are anchored lower-to-upper.
        const elbow = fromId.endsWith('UpperBottom')
        const localAxis = frame ? frame.axis.clone().multiplyScalar(elbow ? 1 : -1) : UP
        item.exploded.copy(start).lerp(end, 0.5)
        item.explodedRotation.setFromUnitVectors(localAxis, end.sub(start).normalize())
        const startAsm = socketPosition(from, false), endAsm = socketPosition(to, false)
        const seamMidAsm = startAsm.clone().lerp(endAsm, 0.5)
        const seatedOffsetFromAnchor = seamMidAsm.clone().sub(startAsm)
        const boreDirAsm = from.normal.clone().normalize()
        const seatedRotation = new THREE.Quaternion().setFromUnitVectors(localAxis, boreDirAsm)
        if (frame && group === 'limb') {
            // The split bores are vertical. Roll the curved rod about that axis
            // so its concave side faces forward at elbows and backward at knees.
            const inward = new THREE.Vector3(-frame.axis.y, frame.axis.x, 0)
            const roll = new THREE.Quaternion().setFromUnitVectors(inward, new THREE.Vector3(elbow ? 1 : -1, 0, 0))
            seatedRotation.premultiply(roll)
            item.explodedRotation.premultiply(roll)
        }
        // Both printable joints keep their physical span across body sizes.
        const ballDepth = frame?.halfSpan ?? ARM_TUBE_LENGTH_MM / MODEL_MM_PER_UNIT / 2
        const fromBallLocal = seamMidAsm.clone().sub(from.item.assembled).addScaledVector(boreDirAsm, -ballDepth)
        const toBallLocal = seamMidAsm.clone().sub(to.item.assembled).addScaledVector(boreDirAsm, ballDepth)
        // For shoulder clips, pre-roll 90° around the bore axis so the 145° knuckle stays vertical inside the arm/torso!
        const artBaseQuat = group === 'shoulder'
            ? new THREE.Quaternion().setFromAxisAngle(boreDirAsm, Math.PI * 0.5).multiply(seatedRotation)
            : seatedRotation.clone()
        connections.push({
            from, to, item, color, group, localAxis,
            seatedOffsetFromAnchor, seatedRotation,
            boreDirAsm, fromBallLocal, toBallLocal, artBaseQuat,
        })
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
    const scratchBoreWorld = new THREE.Vector3()
    const scratchBallA = new THREE.Vector3()
    const scratchBallB = new THREE.Vector3()
    const scratchRot = new THREE.Quaternion()
    const scratchSwing = new THREE.Quaternion()
    const scratchUpperPos = new THREE.Vector3()
    const scratchRelAsm = new THREE.Vector3()
    const scratchSplitLocal = new THREE.Vector3()
    const scratchLocalTilt = new THREE.Quaternion()
    const scratchBodyQuat = new THREE.Quaternion()
    const identityQuat = new THREE.Quaternion()

    // Both Standard sizes share the same 10 body parts and 9 printable joints.
    const std10Fk = (() => {
        if (cuteMode || !hasSplitLimbs) return null
        const assembledPos = {} as Record<Std10BodyKey, THREE.Vector3>
        for (const k of STD10_BODY_KEYS) {
            const it = byId.get(k)
            if (!it) return null
            assembledPos[k] = it.assembled.clone()
        }
        const jointPivots = {} as Record<Std10JointKey, THREE.Vector3>
        for (const c of connections) {
            const fromAsm = c.from.anchor.clone().add(c.from.item.assembled)
            const toAsm = c.to.anchor.clone().add(c.to.item.assembled)
            jointPivots[c.item.key as Std10JointKey] = fromAsm.lerp(toAsm, 0.5)
        }
        const requiredJoints: Std10JointKey[] = [
            'longConnector', 'shortConnector', 'rightHipJoint',
            'leftShoulderJoint', 'rightShoulderJoint',
            'leftArmMidJoint', 'rightArmMidJoint',
            'leftLegMidJoint', 'rightLegMidJoint',
        ]
        for (const jk of requiredJoints) {
            if (!jointPivots[jk]) return null
        }
        const computeLocalBox = (key: 'leftLegLower' | 'rightLegLower') => {
            const item = byId.get(key)!
            const content = item.pivot.children[0]
            const contentPos = content ? content.position : new THREE.Vector3()
            const box = new THREE.Box3()
            const tmp = new THREE.Box3()
            for (const mesh of item.meshes) {
                mesh.geometry.computeBoundingBox()
                if (!mesh.geometry.boundingBox) continue
                tmp.copy(mesh.geometry.boundingBox).translate(contentPos)
                box.union(tmp)
            }
            return box
        }
        const leftFootBox = computeLocalBox('leftLegLower')
        const rightFootBox = computeLocalBox('rightLegLower')
        const floorZ = Math.min(
            assembledPos.leftLegLower.z + leftFootBox.min.z,
            assembledPos.rightLegLower.z + rightFootBox.min.z,
        )
        return createStd10FkEvaluator({
            assembledPos,
            jointPivots,
            footBoxesLocal: { leftLegLower: leftFootBox, rightLegLower: rightFootBox },
            floorZ,
            isSlim,
            modelScale,
        })
    })()

    const hasArticulatedShowcase = std10Fk !== null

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
            item.pivot.scale.setScalar(1)
            item.pivot.visible = exploded || !item.explodedOnly
        })
        lines.forEach(({ line }) => {
            line.visible = true
            ;(line.material as THREE.LineDashedMaterial).opacity = 0.7
        })
        guides.visible = exploded
        updateGuides()
    }

    /**
     * Standard coaxial assembly pose (no dashed beams, winged hover arms,
     * 100% coaxially parented elbows & knees with zero shear offset, optional mid-air hover
     * & seamless handoff into the 6-beat Iron Man FK articulation sequence).
     */
    function applyStd10Assembly(
        progress: number,
        stickerProgress: number,
        options?: { baseHoverZ?: number; tSec?: number; handoffT?: number; showRuler?: boolean },
    ): FigureAssemblyStage {
        const baseStage = evaluateFigureAssemblyStage(progress)
        const stage: FigureAssemblyStage = {
            ...baseStage,
            limbJointConnectorInsert: ironmanSnap(baseStage.limbJointConnectorInsert, 0.024),
            hipConnectorInsert: ironmanSnap(baseStage.hipConnectorInsert, 0.024),
            shoulderConnectorInsert: ironmanSnap(baseStage.shoulderConnectorInsert, 0.026),
            neckConnectorInsert: ironmanSnap(baseStage.neckConnectorInsert, 0.028),
            limbJoin: ironmanSnap(baseStage.limbJoin, 0.024),
            legAlign: ironmanSnap(baseStage.legAlign, 0.016),
            legSeat: ironmanSnap(baseStage.legSeat, 0.026),
            armSeat: ironmanSnap(baseStage.armSeat, 0.028),
            headSeat: ironmanSnap(baseStage.headSeat, 0.030),
            limbGuideOpacity: 0,
            hipGuideOpacity: 0,
            shoulderGuideOpacity: 0,
            neckGuideOpacity: 0,
            rulerOpacity: options?.showRuler === false ? 0 : baseStage.rulerOpacity,
        }

        const p = clamp01(progress)
        const baseHoverZ = options?.baseHoverZ ?? 0
        const tSec = options?.tSec ?? 0
        const handoffT = options?.handoffT ?? 0
        const isStaticEndpoint = p <= 0 || (p >= 1 && baseHoverZ === 0 && handoffT === 0)
        const floatAmp = isStaticEndpoint ? 0 : 0.16 * modelScale * (1 - smoothWindow(p, 0.72, 0.96))

        const stickerLiftZ = baseLegDropZ > 0
            ? 2.4 * modelScale * (1 - smoothWindow(p, 0.43, 0.58))
            : 0
        const limbLiftZ = baseLimbDropZ * (1 - stage.limbJoin)
        const torsoLiftZ = baseHoverZ + baseLegDropZ * (1 - stage.legSeat) + limbLiftZ + stickerLiftZ

        const bobs = new Map<string, number>()
        STD10_BODY_KEYS.forEach((k, idx) => {
            bobs.set(k, floatAmp * Math.sin(tSec * 2.5 + idx * 0.8))
        })

        // Evaluate exact parent-before-child transforms so elbows & knees stay 100% coaxially flush
        const upperArmPos = new Map<string, THREE.Vector3>()
        const upperArmQuat = new Map<string, THREE.Quaternion>()
        const upperArmAsm = new Map<string, THREE.Vector3>()
        const upperLegPos = new Map<string, THREE.Vector3>()
        const upperLegQuat = new Map<string, THREE.Quaternion>()
        const upperLegAsm = new Map<string, THREE.Vector3>()

        const handoffFk = handoffT > 0 && std10Fk
            ? std10Fk.evaluate(evaluateStd10PoseConfig(STD10_ARTICULATION_START_FRAME), baseHoverZ)
            : null

        for (const k of STD10_BODY_KEYS) {
            const item = byId.get(k)
            if (!item) continue
            const bob = bobs.get(k) ?? 0
            item.pivot.scale.setScalar(1)
            item.pivot.visible = true

            if (k === 'torso') {
                item.pivot.position.set(item.assembled.x, item.assembled.y, item.assembled.z + torsoLiftZ + bob)
                item.pivot.quaternion.copy(identityQuat)
            } else if (k === 'head') {
                scratchDelta.copy(item.exploded).sub(item.assembled)
                item.pivot.position.copy(item.assembled).addScaledVector(scratchDelta, 1 - stage.headSeat)
                item.pivot.position.z += torsoLiftZ + bob * 1.1
                item.pivot.quaternion.copy(identityQuat)
            } else if (k === 'leftArmUpper' || k === 'rightArmUpper') {
                scratchDelta.copy(item.exploded).sub(item.assembled)
                item.pivot.position.copy(item.assembled).addScaledVector(scratchDelta, 1 - stage.armSeat)
                item.pivot.position.z += torsoLiftZ + bob * 1.05
                const sign = k === 'leftArmUpper' ? -1 : 1
                const wingRy = isStaticEndpoint && p >= 1 ? 0 : sign * 8 * (1 - clamp01(stage.armSeat))
                blenderEulerDegToWorldQuat(0, wingRy, 0, item.pivot.quaternion)
                upperArmPos.set(k, item.pivot.position.clone())
                upperArmQuat.set(k, item.pivot.quaternion.clone())
                upperArmAsm.set(k, item.assembled)
            } else if (k === 'leftArmLower' || k === 'rightArmLower') {
                // Coaxial child of upper arm: glides straight along tilted upper-arm centerline and locks 100% flush!
                const upK = k === 'leftArmLower' ? 'leftArmUpper' : 'rightArmUpper'
                const pUp = upperArmPos.get(upK) ?? item.assembled
                const qUp = upperArmQuat.get(upK) ?? identityQuat
                const asmUp = upperArmAsm.get(upK) ?? item.assembled
                const upBob = bobs.get(upK) ?? 0
                const openT = 1 - stage.limbJoin
                scratchRelAsm.copy(item.assembled).sub(asmUp)
                scratchSplitLocal.set(0, 0, -limbSplitGap * openT + (bob - upBob) * 0.6 * clamp01(openT))
                scratchUpperPos.copy(scratchRelAsm).add(scratchSplitLocal).applyQuaternion(qUp).add(pUp)
                item.pivot.position.copy(scratchUpperPos)
                const localBendRx = isStaticEndpoint ? 0 : -4 * clamp01(openT)
                blenderEulerDegToWorldQuat(localBendRx, 0, 0, scratchLocalTilt)
                item.pivot.quaternion.copy(qUp).multiply(scratchLocalTilt)
            } else if (k === 'leftLegUpper' || k === 'rightLegUpper') {
                const lateralY = item.exploded.y - item.assembled.y
                item.pivot.position.set(
                    item.assembled.x,
                    item.assembled.y + lateralY * (1 - stage.legAlign),
                    item.assembled.z + baseHoverZ + limbLiftZ + stickerLiftZ + bob * 0.8,
                )
                item.pivot.quaternion.copy(identityQuat)
                upperLegPos.set(k, item.pivot.position.clone())
                upperLegQuat.set(k, item.pivot.quaternion.clone())
                upperLegAsm.set(k, item.assembled)
            } else if (k === 'leftLegLower' || k === 'rightLegLower') {
                const upK = k === 'leftLegLower' ? 'leftLegUpper' : 'rightLegUpper'
                const pUp = upperLegPos.get(upK) ?? item.assembled
                const qUp = upperLegQuat.get(upK) ?? identityQuat
                const asmUp = upperLegAsm.get(upK) ?? item.assembled
                const upBob = bobs.get(upK) ?? 0
                const openT = 1 - stage.limbJoin
                scratchRelAsm.copy(item.assembled).sub(asmUp)
                scratchSplitLocal.set(0, 0, -limbSplitGap * openT + (bob * 0.6 - upBob * 0.8) * clamp01(openT))
                scratchUpperPos.copy(scratchRelAsm).add(scratchSplitLocal).applyQuaternion(qUp).add(pUp)
                item.pivot.position.copy(scratchUpperPos)
                item.pivot.quaternion.copy(qUp)
            }

            if (handoffFk && handoffT > 0) {
                item.pivot.position.lerp(handoffFk.positions[k], handoffT)
                scratchBodyQuat.copy(handoffFk.quaternions[k])
                item.pivot.quaternion.slerp(scratchBodyQuat, handoffT)
            }
        }

        // Update flat sticker sheet & flying patches AFTER body pivots move (accounts for winged arm tilt!)
        stickerSheet.update(stickerProgress)

        // Position all 9 pure-white PLA connectors using non-crossing internal ball centers (ZERO 180° flips!)
        for (const { from, to, item, group, seatedOffsetFromAnchor, boreDirAsm, fromBallLocal, toBallLocal, artBaseQuat, line } of lines) {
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

            scratchBallA.copy(fromBallLocal).applyQuaternion(from.item.pivot.quaternion).add(from.item.pivot.position)
            scratchBallB.copy(toBallLocal).applyQuaternion(to.item.pivot.quaternion).add(to.item.pivot.position)
            scratchFloating.copy(scratchBallA).lerp(scratchBallB, 0.5)

            scratchStart.copy(from.anchor).applyQuaternion(from.item.pivot.quaternion).add(from.item.pivot.position)
            scratchSeated.copy(seatedOffsetFromAnchor).applyQuaternion(from.item.pivot.quaternion).add(scratchStart)
            item.pivot.position.copy(scratchFloating).lerp(scratchSeated, clamp01(insertT))

            scratchBoreWorld.copy(boreDirAsm).applyQuaternion(from.item.pivot.quaternion).normalize()
            scratchDir.copy(scratchBallB).sub(scratchBallA)
            scratchBodyQuat.copy(from.item.pivot.quaternion).multiply(artBaseQuat)
            if (scratchDir.lengthSq() > 1e-8) {
                scratchDir.normalize()
                scratchSwing.setFromUnitVectors(scratchBoreWorld, scratchDir)
                scratchRot.copy(scratchSwing).multiply(scratchBodyQuat)
            } else {
                scratchRot.copy(scratchBodyQuat)
            }
            item.pivot.quaternion.copy(scratchRot).slerp(scratchBodyQuat, clamp01(insertT))
            item.pivot.scale.setScalar(1)
            item.pivot.visible = partSeatT < 0.992
            line.visible = false
        }

        guides.visible = false
        return stage
    }

    /**
     * Evaluates the balanced 19.0s Standard showcase:
     * - Forward assembly (5.0s) -> Grounded 5-beat 9-joint articulation (7.25s)
     * - Smooth standing return + ruler reveal (0.92s) -> Reverse disassembly (5.0s, exact 1:1 speed!)
     */
    function setShowcaseTime(elapsedMs: number, reducedMotion = false): { rulerOpacity: number } {
        if (!std10Fk) {
            return { rulerOpacity: setAnimationProgress(1).rulerOpacity }
        }
        const sample = sampleStd10ShowcaseTimeline(elapsedMs, reducedMotion)

        if (sample.phase === 'assembly' || sample.phase === 'reset') {
            const st = applyStd10Assembly(sample.assemblyProgress, sample.stickerProgress, {
                baseHoverZ: 0,
                tSec: sample.frame / 24,
                handoffT: 0,
                showRuler: false,
            })
            return { rulerOpacity: st.rulerOpacity }
        }

        // Phase: Grounded 5-Beat Articulation (F140..F336)
        const poseCfg = evaluateStd10PoseConfig(sample.frame, sample.returnToNeutralT)
        const airZ = evaluateStd10AirZUnits() * modelScale * (1 - sample.returnToNeutralT)
        const fk = std10Fk.evaluate(poseCfg, airZ)

        for (const k of STD10_BODY_KEYS) {
            const item = byId.get(k)!
            item.pivot.position.copy(fk.positions[k])
            item.pivot.quaternion.copy(fk.quaternions[k])
            item.pivot.scale.setScalar(1)
            item.pivot.visible = true
        }

        // Ensure native printed skin textures stay active & A4 backing remains hidden
        stickerSheet.update(1)

        // Position all 9 pure-white 145° clips using non-crossing internal socket ball centers + smooth swing
        // relative to parent bore -> ZERO 180° spin flips, ZERO wall pokes!
        for (const { from, to, item, boreDirAsm, fromBallLocal, toBallLocal, artBaseQuat, line } of lines) {
            scratchBallA.copy(fromBallLocal).applyQuaternion(from.item.pivot.quaternion).add(from.item.pivot.position)
            scratchBallB.copy(toBallLocal).applyQuaternion(to.item.pivot.quaternion).add(to.item.pivot.position)
            item.pivot.position.copy(scratchBallA).lerp(scratchBallB, 0.5)

            scratchBoreWorld.copy(boreDirAsm).applyQuaternion(from.item.pivot.quaternion).normalize()
            scratchDir.copy(scratchBallB).sub(scratchBallA)
            scratchBodyQuat.copy(from.item.pivot.quaternion).multiply(artBaseQuat)
            if (scratchDir.lengthSq() > 1e-8) {
                scratchDir.normalize()
                scratchSwing.setFromUnitVectors(scratchBoreWorld, scratchDir)
                item.pivot.quaternion.copy(scratchSwing).multiply(scratchBodyQuat)
            } else {
                item.pivot.quaternion.copy(scratchBodyQuat)
            }
            item.pivot.scale.setScalar(1)
            const bendDeg = fk.bendsDeg[item.key as Std10JointKey] ?? 0
            item.pivot.visible = bendDeg >= 6.0
            line.visible = false
        }

        guides.visible = false
        return { rulerOpacity: sample.rulerOpacity }
    }

    function setAnimationProgress(progress: number): FigureAssemblyStage {
        if (hasArticulatedShowcase) {
            return applyStd10Assembly(progress, progress, { baseHoverZ: 0, tSec: 0, handoffT: 0, showRuler: true })
        }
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
        for (const { from, to, item, group, localAxis, seatedOffsetFromAnchor, seatedRotation, line } of lines) {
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
                scratchRot.setFromUnitVectors(localAxis, scratchDir)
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
        hasArticulatedShowcase,
        stickerSheet: stickerSheet.group,
        stickerPatches: stickerSheet.patches,
        stickerSheetZ: stickerSheet.sheetZ,
        stickerSheetLayout: stickerSheet.sheetLayout,
        setAnimationProgress,
        setShowcaseTime,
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
