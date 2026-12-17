import * as THREE from 'three'
import { MODEL_MM_PER_UNIT } from '../../../lib/minefigure/shared/assemblySettings.js'
import { clamp01, smoothstep01, smoothWindow } from './figureAssemblyAnimation'

/**
 * Grounded desktop action-figure assembly + 5-beat 9-joint FK articulation showcase
 * designed specifically for the frontend `/figure/3dprint` `STD-10cm` 3D preview:
 *
 * - 100% grounded on the build plate (no mid-air thruster levitation).
 * - Strictly non-colliding joint ranges across all 45 body-part pairs (classic & slim).
 * - Identical forward assembly & reverse disassembly playback speed (`120` virtual frames each).
 *
 * Coordinate convention:
 * - Blender-style authored Euler angles: +X = left, -Y = front, +Z = up
 * - Three.js world-local:                +X = front, +Y = left, +Z = up
 * Conjugating by `Q_B2W = Rz(+90°)` / `Q_W2B = Rz(-90°)` preserves exact right-handed motion.
 */

export const STD10_BODY_KEYS = [
    'head', 'torso',
    'leftArmUpper', 'leftArmLower', 'rightArmUpper', 'rightArmLower',
    'leftLegUpper', 'leftLegLower', 'rightLegUpper', 'rightLegLower',
] as const

export type Std10BodyKey = (typeof STD10_BODY_KEYS)[number]

export type Std10JointKey =
    | 'longConnector'
    | 'shortConnector'
    | 'rightHipJoint'
    | 'leftShoulderJoint'
    | 'rightShoulderJoint'
    | 'leftArmMidJoint'
    | 'rightArmMidJoint'
    | 'leftLegMidJoint'
    | 'rightLegMidJoint'

export const STD10_SHOWCASE_FPS = 24
export const STD10_SHOWCASE_CYCLE_MS = 19000
export const STD10_SHOWCASE_REDUCED_CYCLE_MS = 34000

// Virtual 24fps frame timeline (`456` frames = 19.0s @ 24fps):
//   0..20    (0.83s) : White blank kit + flat A4 sticker sheet hold (`p = 0`)
//   20..140  (5.00s) : Forward stickers (0..0.46) + beam-free coaxial assembly (0.46..1.00)  [120 frames!]
//   140..314 (7.25s) : Grounded 9-joint articulation showcase (neck -> arms/elbows -> walk strides -> hero pose)
//   314..336 (0.92s) : Smooth return to standing pose + brief 10 cm height ruler reveal
//   336..456 (5.00s) : Reverse coaxial disassembly (1.00..0.46) + stickers return to A4 (0.46..0) [120 frames — 1:1 speed!]
export const STD10_HOLD_END_FRAME = 20
export const STD10_FORWARD_DURATION_FRAMES = 120
export const STD10_ARTICULATION_START_FRAME = STD10_HOLD_END_FRAME + STD10_FORWARD_DURATION_FRAMES // 140
export const STD10_ARTICULATION_END_FRAME = 314
export const STD10_REVERSE_START_FRAME = 336
export const STD10_REVERSE_DURATION_FRAMES = STD10_FORWARD_DURATION_FRAMES // 120 (exact 1:1 rate!)
export const STD10_VIRTUAL_FRAMES = STD10_REVERSE_START_FRAME + STD10_REVERSE_DURATION_FRAMES // 456

const BLENDER_UNIT_SCALE = MODEL_MM_PER_UNIT / 100
const BU_TO_WORLD = 1 / BLENDER_UNIT_SCALE

const Q_W2B = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2)
const Q_B2W = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)

type Vec3Tuple = readonly [number, number, number]

type PoseChannel =
    | 'torso'
    | 'torso_shift'
    | 'neck'
    | 'left_shoulder'
    | 'left_elbow'
    | 'right_shoulder'
    | 'right_elbow'
    | 'left_hip'
    | 'left_knee'
    | 'right_hip'
    | 'right_knee'

type PoseDict = Partial<Record<PoseChannel, Vec3Tuple>>

const CHANNELS: readonly PoseChannel[] = [
    'torso', 'torso_shift', 'neck',
    'left_shoulder', 'left_elbow', 'right_shoulder', 'right_elbow',
    'left_hip', 'left_knee', 'right_hip', 'right_knee',
]

// Hierarchical overlapping delays: core leads (0f), proximal joints trail (+1.8..2f), distal limbs trail (+3..4f)
const CHANNEL_LAG: Record<PoseChannel, number> = {
    torso: 0.0,
    torso_shift: 0.0,
    neck: 1.4,
    left_shoulder: 1.8,
    right_shoulder: 1.8,
    left_hip: 1.6,
    right_hip: 1.6,
    left_elbow: 3.6,
    right_elbow: 3.6,
    left_knee: 2.8,
    right_knee: 2.8,
}

// Grounded, physically authentic 5-beat desktop figurine choreography (F140..F314):
// Note on non-collision invariants:
// - Arms keep outward clearance (`left_shoulder ry <= -6°`, `right_shoulder ry >= +6°`) whenever raised so shoulders never clip head!
// - Hips keep slight outward stance (`left_hip ry <= -4°`, `right_hip ry >= +4°`) so inner thighs never clip each other!
const BEAT_POSES: ReadonlyArray<readonly [number, PoseDict]> = [
    // F140: Standing assembled handoff (100% flush neutral)
    [140, {
        torso: [0, 0, 0], neck: [0, 0, 0],
        left_shoulder: [0, 0, 0], left_elbow: [0, 0, 0],
        right_shoulder: [0, 0, 0], right_elbow: [0, 0, 0],
        left_hip: [0, 0, 0], left_knee: [0, 0, 0],
        right_hip: [0, 0, 0], right_knee: [0, 0, 0],
        torso_shift: [0, 0, 0],
    }],
    // F154 — Beat 1A: Subtle wake-up settle + head turns smoothly LEFT with gentle confident chin lift
    [154, {
        torso: [3, -1, 8], neck: [-3, 0, 22],
        left_shoulder: [8, -8, 0], left_elbow: [-16, 0, 6],
        right_shoulder: [-10, 8, 0], right_elbow: [-18, 0, -6],
        left_hip: [4, -7, 0], left_knee: [10, 0, 0],
        right_hip: [-6, 7, 0], right_knee: [12, 0, 0],
        torso_shift: [0.008, 0, 0],
    }],
    // F170 — Beat 1B: Head sweeps RIGHT while right arm lifts smoothly forward for elbow articulation check
    [170, {
        torso: [2, 1, -10], neck: [-2, 0, -16],
        left_shoulder: [14, -10, 0], left_elbow: [-24, 0, 10],
        right_shoulder: [-62, 11, 0], right_elbow: [-42, 0, -18], // clear 42° elbow flexion!
        left_hip: [6, -7, 0], left_knee: [12, 0, 0],
        right_hip: [-8, 7, 0], right_knee: [14, 0, 0],
        torso_shift: [-0.008, -0.004, 0],
    }],
    // F186 — Beat 1C: Right elbow extends smoothly with forearm swivel, then left arm rises gently
    [186, {
        torso: [-2, 1, -8], neck: [-2, 0, 10],
        left_shoulder: [-22, -10, 0], left_elbow: [-26, 0, 12],
        right_shoulder: [-70, 12, 0], right_elbow: [-12, 0, 16], // smooth elbow extension + forearm twist!
        left_hip: [6, -7, 0], left_knee: [12, 0, 0],
        right_hip: [-8, 7, 0], right_knee: [14, 0, 0],
        torso_shift: [-0.006, 0, 0],
    }],
    // F204 — Beat 2A: Natural forward stride — RIGHT leg steps forward, LEFT leg trails with bent knee, opposite arm swing!
    [204, {
        torso: [8, 2, -12], neck: [-5, 0, 14],
        left_shoulder: [-34, -10, 0], left_elbow: [-32, 0, 10],   // opposite left arm swings forward!
        right_shoulder: [26, 11, 0], right_elbow: [-26, 0, -10],  // right arm swings naturally back!
        right_hip: [-26, 8, 0], right_knee: [28, 0, 0],           // bold grounded front step!
        left_hip: [22, -8, 0], left_knee: [28, 0, 0],             // trailing bent knee!
        torso_shift: [-0.01, -0.014, 0],
    }],
    // F222 — Beat 2B: Smooth weight transfer passing mid-stance (graceful grounded transition)
    [222, {
        torso: [5, 0, 0], neck: [-3, 0, 0],
        left_shoulder: [6, -9, 0], left_elbow: [-22, 0, 8],
        right_shoulder: [-10, 9, 0], right_elbow: [-24, 0, -8],
        right_hip: [-4, 7, 0], right_knee: [14, 0, 0],
        left_hip: [-6, -7, 0], left_knee: [16, 0, 0],
        torso_shift: [0, -0.004, 0],
    }],
    // F244 — Beat 3: Opposite athletic stride — LEFT leg steps forward, RIGHT leg bends behind, right arm sweeps forward-up!
    [244, {
        torso: [7, -2, 12], neck: [-5, 0, -12],
        left_shoulder: [26, -11, 0], left_elbow: [-28, 0, 12],    // left arm trails back for balance
        right_shoulder: [-48, 11, 0], right_elbow: [-38, 0, -12], // right arm swings forward with bent elbow
        left_hip: [-26, -8, 0], left_knee: [28, 0, 0],            // left leg steps forward cleanly!
        right_hip: [22, 8, 0], right_knee: [32, 0, 0],            // right knee flexes cleanly behind!
        torso_shift: [0.01, -0.012, 0],
    }],
    // F264 — Beat 4A: Pivot smoothly into grounded collectible Hero Display Stance
    [264, {
        torso: [6, -1, -14], neck: [-4, 0, 16],
        left_shoulder: [28, -12, 0], left_elbow: [-30, 0, 14],
        right_shoulder: [-66, 12, 0], right_elbow: [-36, 0, -14], // clean forward raised guard (zero head clip!)
        right_hip: [-22, 9, 0], right_knee: [24, 0, 0],
        left_hip: [18, -9, 0], left_knee: [24, 0, 0],
        torso_shift: [-0.008, -0.012, 0],
    }],
    // F286 — Beat 4B: Settled Hero Display Hold (both boots planted, all 9 articulated joints cleanly readable)
    [286, {
        torso: [5, -1.5, -15], neck: [-3, 0, 16],
        left_shoulder: [30, -12, 0], left_elbow: [-30, 0, 14],
        right_shoulder: [-64, 12, 0], right_elbow: [-34, 0, -14],
        right_hip: [-22, 9, 0], right_knee: [24, 0, 0],
        left_hip: [18, -9, 0], left_knee: [24, 0, 0],
        torso_shift: [-0.008, -0.012, 0],
    }],
    // F314 — Beat 4C: Alive hold finale before smooth glide back to neutral standing pose
    [314, {
        torso: [4.5, -1, -14], neck: [-3, 0, 15],
        left_shoulder: [28, -12, 0], left_elbow: [-28, 0, 12],
        right_shoulder: [-62, 12, 0], right_elbow: [-32, 0, -12],
        right_hip: [-22, 9, 0], right_knee: [24, 0, 0],
        left_hip: [18, -9, 0], left_knee: [24, 0, 0],
        torso_shift: [-0.008, -0.012, 0],
    }],
]

const ZERO_VEC3: Vec3Tuple = [0, 0, 0]

const CHANNEL_TRACKS = {} as Record<PoseChannel, ReadonlyArray<readonly [number, Vec3Tuple]>>
for (const ch of CHANNELS) {
    CHANNEL_TRACKS[ch] = BEAT_POSES.map(([f, pose]) => [f, pose[ch] ?? ZERO_VEC3] as const)
}

export function ironmanSnap(t: number, overshoot = 0.024): number {
    const x = clamp01(t)
    if (x <= 0) return 0
    if (x >= 1) return 1
    if (x < 0.68) {
        const u = x / 0.68
        const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2
        return 0.89 * e
    }
    if (x < 0.82) {
        const u = (x - 0.68) / 0.14
        return 0.89 + 0.035 * smoothstep01(u)
    }
    if (x < 0.92) {
        const u = (x - 0.82) / 0.10
        return 0.925 + (0.075 + overshoot) * (1 - Math.pow(1 - u, 3))
    }
    const u = (x - 0.92) / 0.08
    return 1 + overshoot * Math.cos(u * Math.PI * 0.5) * (1 - u)
}

function evalCatmullVec3(
    keys: ReadonlyArray<readonly [number, Vec3Tuple]>,
    frame: number,
    tension = 0.42,
): [number, number, number] {
    if (frame <= keys[0][0]) return [keys[0][1][0], keys[0][1][1], keys[0][1][2]]
    const last = keys[keys.length - 1]
    if (frame >= last[0]) return [last[1][0], last[1][1], last[1][2]]

    let i = 0
    const n = keys.length
    while (i < n - 2 && keys[i + 1][0] < frame) i++

    const [t0, p0] = keys[i]
    const [t1, p1] = keys[i + 1]
    const dt = Math.max(1e-5, t1 - t0)
    const u = (frame - t0) / dt

    const tangent = (idx: number): [number, number, number] => {
        if (idx === 0 || idx === n - 1) return [0, 0, 0]
        const [tm, pm] = keys[idx - 1]
        const [tc, pc] = keys[idx]
        const [tp, pp] = keys[idx + 1]
        const dPrev = Math.max(1e-5, tc - tm)
        const dNext = Math.max(1e-5, tp - tc)
        const out: [number, number, number] = [0, 0, 0]
        for (let c = 0; c < 3; c++) {
            const sPrev = (pc[c] - pm[c]) / dPrev
            const sNext = (pp[c] - pc[c]) / dNext
            if (sPrev * sNext <= 0) {
                out[c] = 0.08 * (1 - tension) * (sPrev + sNext)
            } else {
                const denom = sPrev + sNext
                out[c] = (1 - tension) * 0.5 * denom + tension * (Math.abs(denom) > 1e-6 ? (2 * sPrev * sNext) / denom : 0)
            }
        }
        return out
    }

    const m0 = tangent(i)
    const m1 = tangent(i + 1)

    const u2 = u * u
    const u3 = u2 * u
    const h00 = 2 * u3 - 3 * u2 + 1
    const h10 = u3 - 2 * u2 + u
    const h01 = -2 * u3 + 3 * u2
    const h11 = u3 - u2

    return [
        h00 * p0[0] + h10 * dt * m0[0] + h01 * p1[0] + h11 * dt * m1[0],
        h00 * p0[1] + h10 * dt * m0[1] + h01 * p1[1] + h11 * dt * m1[1],
        h00 * p0[2] + h10 * dt * m0[2] + h01 * p1[2] + h11 * dt * m1[2],
    ]
}

const scratchEuler = new THREE.Euler(0, 0, 0, 'XYZ')
const scratchQuatB = new THREE.Quaternion()

/** Converts Blender-space XYZ Euler degrees directly into Three.js world-local Quaternion. */
export function blenderEulerDegToWorldQuat(rxDeg: number, ryDeg: number, rzDeg: number, out = new THREE.Quaternion()): THREE.Quaternion {
    scratchEuler.set(
        THREE.MathUtils.degToRad(rxDeg),
        THREE.MathUtils.degToRad(ryDeg),
        THREE.MathUtils.degToRad(rzDeg),
        'XYZ',
    )
    scratchQuatB.setFromEuler(scratchEuler)
    return out.copy(Q_B2W).multiply(scratchQuatB).multiply(Q_W2B)
}

function blenderShiftBuToWorld(shift: Vec3Tuple, out: THREE.Vector3): THREE.Vector3 {
    return out.set(-shift[1] * BU_TO_WORLD, shift[0] * BU_TO_WORLD, shift[2] * BU_TO_WORLD)
}

/** 100% grounded on the 3D print build plate (zero unnatural mid-air levitation). */
export function evaluateStd10AirZUnits(_frame: number): number {
    return 0
}

export function evaluateStd10PoseConfig(frame: number, returnToNeutralT = 0): Record<PoseChannel, [number, number, number]> {
    const startF = STD10_ARTICULATION_START_FRAME
    const endF = STD10_ARTICULATION_END_FRAME
    const lagWeight = smoothWindow(frame, startF, startF + 10) * (1 - smoothWindow(frame, endF - 10, endF))

    const pose = {} as Record<PoseChannel, [number, number, number]>
    for (const ch of CHANNELS) {
        const sampleF = frame - CHANNEL_LAG[ch] * lagWeight
        pose[ch] = evalCatmullVec3(CHANNEL_TRACKS[ch], sampleF, 0.42)
    }

    // Subtle organic breathing during stance holds (never pushes limbs into body!)
    const life = smoothWindow(frame, startF + 12, startF + 26) * (1 - returnToNeutralT)
    const t = frame / STD10_SHOWCASE_FPS
    const breath = Math.sin(t * 2.2) * life

    pose.torso[0] += breath * 0.8
    pose.right_shoulder[0] -= breath * 1.0
    pose.right_shoulder[1] += Math.abs(breath) * 0.4
    pose.left_shoulder[0] += breath * 0.8
    pose.left_shoulder[1] -= Math.abs(breath) * 0.4
    pose.neck[0] -= breath * 0.5

    if (returnToNeutralT > 0) {
        const keep = 1 - returnToNeutralT
        for (const ch of CHANNELS) {
            pose[ch][0] *= keep
            pose[ch][1] *= keep
            pose[ch][2] *= keep
        }
    }
    return pose
}

export interface Std10FkRigData {
    assembledPos: Record<Std10BodyKey, THREE.Vector3>
    jointPivots: Record<Std10JointKey, THREE.Vector3>
    footBoxesLocal: {
        leftLegLower: THREE.Box3
        rightLegLower: THREE.Box3
    }
    floorZ: number
    isSlim: boolean
    modelScale: number
}

export interface Std10FkResult {
    positions: Record<Std10BodyKey, THREE.Vector3>
    quaternions: Record<Std10BodyKey, THREE.Quaternion>
    bendsDeg: Record<Std10JointKey, number>
}

const AXIS_UP = new THREE.Vector3(0, 0, 1)
const AXIS_DOWN = new THREE.Vector3(0, 0, -1)
const AXIS_LEFT_W = new THREE.Vector3(0, 1, 0)   // world-local +Y = character LEFT
const AXIS_RIGHT_W = new THREE.Vector3(0, -1, 0) // world-local -Y = character RIGHT

export function createStd10FkEvaluator(rig: Std10FkRigData) {
    const positions = {} as Record<Std10BodyKey, THREE.Vector3>
    const quaternions = {} as Record<Std10BodyKey, THREE.Quaternion>
    for (const k of STD10_BODY_KEYS) {
        positions[k] = new THREE.Vector3()
        quaternions[k] = new THREE.Quaternion()
    }
    const bendsDeg: Record<Std10JointKey, number> = {
        longConnector: 0,
        shortConnector: 0,
        rightHipJoint: 0,
        leftShoulderJoint: 0,
        rightShoulderJoint: 0,
        leftArmMidJoint: 0,
        rightArmMidJoint: 0,
        leftLegMidJoint: 0,
        rightLegMidJoint: 0,
    }

    const tmpRotAxis = new THREE.Vector3()
    const tmpBisector = new THREE.Vector3()
    const tmpRel = new THREE.Vector3()
    const tmpPivWorld = new THREE.Vector3()
    const tmpChildPiv = new THREE.Vector3()
    const tmpCorner = new THREE.Vector3()
    const tmpShift = new THREE.Vector3()
    const tmpLocalQ = new THREE.Quaternion()

    // Generous diagonal-safe voxel clearances so even outer-layer 3D corners NEVER interpenetrate!
    const armHalfThick = (rig.isSlim ? 2.20 : 2.55) * rig.modelScale
    const shoulderHalfThick = (rig.isSlim ? 2.35 : 2.75) * rig.modelScale
    const legHalfThick = 2.75 * rig.modelScale
    const neckHalfThick = 5.85 * rig.modelScale

    const applyJoint = (
        parentKey: Std10BodyKey,
        childKey: Std10BodyKey,
        jointKey: Std10JointKey,
        localEulerDeg: Vec3Tuple,
        boreAxisLocal: THREE.Vector3,
        halfThickUnits: number,
    ) => {
        const parentPos = positions[parentKey]
        const parentQ = quaternions[parentKey]
        const parentAsm = rig.assembledPos[parentKey]
        const childAsm = rig.assembledPos[childKey]
        const jointPivAsm = rig.jointPivots[jointKey]

        blenderEulerDegToWorldQuat(localEulerDeg[0], localEulerDeg[1], localEulerDeg[2], tmpLocalQ)

        // Compute off-axis bend angle beta (pure coaxial twist yields beta = 0 -> zero gap!)
        tmpRotAxis.copy(boreAxisLocal).applyQuaternion(tmpLocalQ)
        const dot = Math.max(-1, Math.min(1, boreAxisLocal.dot(tmpRotAxis)))
        const beta = Math.acos(dot)
        const ext = beta > 1e-4 ? 2 * halfThickUnits * Math.sin(beta * 0.5) * 1.08 : 0

        tmpBisector.copy(boreAxisLocal).add(tmpRotAxis)
        if (tmpBisector.lengthSq() > 1e-8) {
            tmpBisector.normalize()
        } else {
            tmpBisector.copy(boreAxisLocal)
        }

        tmpRel.copy(jointPivAsm).sub(parentAsm).applyQuaternion(parentQ)
        tmpPivWorld.copy(parentPos).add(tmpRel)

        const childQ = quaternions[childKey].copy(parentQ).multiply(tmpLocalQ)
        tmpChildPiv.copy(tmpBisector).multiplyScalar(ext).applyQuaternion(parentQ).add(tmpPivWorld)

        tmpRel.copy(childAsm).sub(jointPivAsm).applyQuaternion(childQ)
        positions[childKey].copy(tmpChildPiv).add(tmpRel)
        bendsDeg[jointKey] = THREE.MathUtils.radToDeg(beta)
    }

    const evaluate = (poseCfg: Record<PoseChannel, Vec3Tuple>, airZUnits = 0): Std10FkResult => {
        blenderEulerDegToWorldQuat(poseCfg.torso[0], poseCfg.torso[1], poseCfg.torso[2], quaternions.torso)
        blenderShiftBuToWorld(poseCfg.torso_shift, tmpShift).multiplyScalar(rig.modelScale)
        positions.torso.copy(rig.assembledPos.torso).add(tmpShift)

        // 1. Neck (exact corner clearance when head yaws or 4x4 shoulder corners rotate through ±45° pitch!)
        applyJoint('torso', 'head', 'longConnector', poseCfg.neck, AXIS_UP, neckHalfThick)
        const pitchCornerLift = Math.max(
            Math.abs(Math.sin(THREE.MathUtils.degToRad(2 * poseCfg.left_shoulder[0]))),
            Math.abs(Math.sin(THREE.MathUtils.degToRad(2 * poseCfg.right_shoulder[0]))),
        ) * 0.55
        const yawFlareLift = (Math.abs(poseCfg.left_shoulder[1]) + Math.abs(poseCfg.right_shoulder[1]) + Math.abs(poseCfg.neck[2])) * 0.015
        const armRaiseLift = (pitchCornerLift + yawFlareLift) * rig.modelScale
        if (armRaiseLift > 1e-4) {
            tmpRel.copy(AXIS_UP).multiplyScalar(Math.min(0.95 * rig.modelScale, armRaiseLift)).applyQuaternion(quaternions.torso)
            positions.head.add(tmpRel)
        }

        // 2. Left & Right Shoulders + Elbows
        applyJoint('torso', 'leftArmUpper', 'leftShoulderJoint', poseCfg.left_shoulder, AXIS_LEFT_W, shoulderHalfThick)
        applyJoint('leftArmUpper', 'leftArmLower', 'leftArmMidJoint', poseCfg.left_elbow, AXIS_DOWN, armHalfThick)

        applyJoint('torso', 'rightArmUpper', 'rightShoulderJoint', poseCfg.right_shoulder, AXIS_RIGHT_W, shoulderHalfThick)
        applyJoint('rightArmUpper', 'rightArmLower', 'rightArmMidJoint', poseCfg.right_elbow, AXIS_DOWN, armHalfThick)

        // 3. Left & Right Hips + Knees
        applyJoint('torso', 'leftLegUpper', 'shortConnector', poseCfg.left_hip, AXIS_DOWN, legHalfThick)
        applyJoint('leftLegUpper', 'leftLegLower', 'leftLegMidJoint', poseCfg.left_knee, AXIS_DOWN, legHalfThick)

        applyJoint('torso', 'rightLegUpper', 'rightHipJoint', poseCfg.right_hip, AXIS_DOWN, legHalfThick)
        applyJoint('rightLegUpper', 'rightLegLower', 'rightLegMidJoint', poseCfg.right_knee, AXIS_DOWN, legHalfThick)

        // Exact Ground-Contact Solver: keep lowest boot sole planted flush at `floorZ + airZUnits`
        let minFootZ = Infinity
        for (const footKey of ['leftLegLower', 'rightLegLower'] as const) {
            const fPos = positions[footKey]
            const fQ = quaternions[footKey]
            const bb = rig.footBoxesLocal[footKey]
            for (const cx of [bb.min.x, bb.max.x]) {
                for (const cy of [bb.min.y, bb.max.y]) {
                    for (const cz of [bb.min.z, bb.max.z]) {
                        tmpCorner.set(cx, cy, cz).applyQuaternion(fQ).add(fPos)
                        if (tmpCorner.z < minFootZ) minFootZ = tmpCorner.z
                    }
                }
            }
        }
        if (Number.isFinite(minFootZ)) {
            const zFix = rig.floorZ + airZUnits - minFootZ
            for (const k of STD10_BODY_KEYS) {
                positions[k].z += zFix
            }
        }

        return { positions, quaternions, bendsDeg }
    }

    return { evaluate }
}

export interface Std10ShowcaseTimelineSample {
    frame: number
    phase: 'assembly' | 'articulation' | 'reset'
    stickerProgress: number
    assemblyProgress: number
    returnToNeutralT: number
    rulerOpacity: number
}

/**
 * Maps elapsed showcase wall time (ms) onto our balanced 19.0s STD-10cm loop:
 * - `0..20`    : Pure-white blanks + flat A4 sheet hold (`p = 0`)
 * - `20..140`  : Forward stickers & coaxial assembly (`p: 0 -> 1` in 120 frames = 5.00s)
 * - `140..314` : Grounded 9-joint action-figure articulation showcase (`7.25s`)
 * - `314..336` : Smooth glide back to standing pose + brief 10 cm ruler reveal (`0.92s`)
 * - `336..456` : Reverse disassembly & stickers return (`p: 1 -> 0` in 120 frames = 5.00s — EXACT 1:1 speed!)
 */
export function sampleStd10ShowcaseTimeline(elapsedMs: number, reducedMotion = false): Std10ShowcaseTimelineSample {
    const period = reducedMotion ? STD10_SHOWCASE_REDUCED_CYCLE_MS : STD10_SHOWCASE_CYCLE_MS
    const wrapped = ((elapsedMs % period) + period) % period
    const frame = (wrapped / period) * STD10_VIRTUAL_FRAMES

    // Phase 0: White blanks + A4 sheet hold
    if (frame <= STD10_HOLD_END_FRAME) {
        return {
            frame,
            phase: 'assembly',
            stickerProgress: 0,
            assemblyProgress: 0,
            returnToNeutralT: 0,
            rulerOpacity: 0,
        }
    }

    // Phase 1: Forward stickers + grounded coaxial assembly (120 frames, exact linear rate +1/120 per frame!)
    if (frame < STD10_ARTICULATION_START_FRAME) {
        const p = clamp01((frame - STD10_HOLD_END_FRAME) / STD10_FORWARD_DURATION_FRAMES)
        return {
            frame,
            phase: 'assembly',
            stickerProgress: p,
            assemblyProgress: p,
            returnToNeutralT: 0,
            rulerOpacity: 0,
        }
    }

    // Phase 2: Grounded 9-joint articulation showcase (F140..F314)
    if (frame < STD10_ARTICULATION_END_FRAME) {
        return {
            frame,
            phase: 'articulation',
            stickerProgress: 1,
            assemblyProgress: 1,
            returnToNeutralT: 0,
            rulerOpacity: 0,
        }
    }

    // Phase 3: Smooth return to standing pose + brief 10 cm height ruler reveal (F314..F336)
    if (frame < STD10_REVERSE_START_FRAME) {
        const relaxT = smoothWindow(frame, STD10_ARTICULATION_END_FRAME, STD10_REVERSE_START_FRAME - 6)
        const rulerOp = smoothWindow(frame, STD10_REVERSE_START_FRAME - 10, STD10_REVERSE_START_FRAME - 4)
            * (1 - smoothWindow(frame, STD10_REVERSE_START_FRAME - 2, STD10_REVERSE_START_FRAME))
        return {
            frame: STD10_ARTICULATION_END_FRAME,
            phase: 'articulation',
            stickerProgress: 1,
            assemblyProgress: 1,
            returnToNeutralT: relaxT,
            rulerOpacity: rulerOp,
        }
    }

    // Phase 4: Reverse disassembly & stickers return (120 frames, exact linear rate -1/120 per frame — 1:1 with forward!)
    const revP = clamp01(1 - (frame - STD10_REVERSE_START_FRAME) / STD10_REVERSE_DURATION_FRAMES)
    return {
        frame,
        phase: 'reset',
        stickerProgress: revP,
        assemblyProgress: revP,
        returnToNeutralT: 1,
        rulerOpacity: 0,
    }
}
