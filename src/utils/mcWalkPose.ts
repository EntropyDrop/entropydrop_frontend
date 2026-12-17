import type * as THREE from 'three';

// Standard Minecraft shoulders pivot 2 px below the top of the arm so swinging stays seated in the torso.
export const STANDARD_SHOULDER_PIVOT_OFFSET = 2;

export interface StandardWalkPose {
    bodyPosY: number;
    bodyRot: [number, number, number];
    headRot: [number, number, number];
    leftArmRot: [number, number, number, THREE.EulerOrder];
    rightArmRot: [number, number, number, THREE.EulerOrder];
    leftLegRot: [number, number, number, THREE.EulerOrder];
    rightLegRot: [number, number, number, THREE.EulerOrder];
}

/**
 * Compute a natural walk pose for standard plane/voxel Minecraft rigs,
 * modeled after cute mode's relaxed stride, weight-shift sway, head counter-roll,
 * and outward ZYX arm clearance while staying grounded for 12-px limbs.
 */
export function computeStandardWalkPose(phase: number, isAlex: boolean, bodyPosY = 10): StandardWalkPose {
    const strideWave = Math.sin(phase);
    // Smooth double-frequency vault: rises over the vertical stance leg and settles into each stride,
    // keeping standard 12-px legs grounded near the shadow plane without sharp cusp bounces.
    const stepWave = 0.5 + 0.5 * Math.cos(phase * 2);
    const armWave = Math.sin(phase - 0.1);

    const legSwing = strideWave * 0.5;
    const armSwing = armWave * 0.42;
    // Reference cute mode's weight-shift sway and head counter-roll, scaled to the taller 32-unit rig.
    const roll = strideWave * (isAlex ? 0.045 : 0.028);
    const bob = stepWave * 0.32;
    const bodyPitch = 0.036 - stepWave * 0.012;
    // Slight outward clearance mirrors cute mode's ZYX arm swing and prevents arm overlays clipping the torso.
    const armOutZ = 0.055 + (1 - stepWave) * 0.015;
    const legYaw = isAlex ? 0.035 : 0;
    const legCounterRoll = -roll * 0.55;
    const headPitch = -bodyPitch * 0.65 + Math.sin(phase * 2 - 0.6) * 0.015;

    return {
        bodyPosY: bodyPosY + bob,
        bodyRot: [bodyPitch, 0, roll],
        headRot: [headPitch, 0, -roll * 0.55],
        leftArmRot: [-armSwing - bodyPitch * 0.5, 0, armOutZ, 'ZYX'],
        rightArmRot: [armSwing - bodyPitch * 0.5, 0, -armOutZ, 'ZYX'],
        leftLegRot: [legSwing - bodyPitch, legYaw, legCounterRoll, 'ZYX'],
        rightLegRot: [-legSwing - bodyPitch, legYaw ? -legYaw : 0, legCounterRoll, 'ZYX'],
    };
}
