import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { useAnimations, useFBX } from '@react-three/drei';
import * as THREE from 'three';

export default function DanceController({ partsRefs, fbxUrl = '/fbx/Thriller Part 3.fbx' }: { partsRefs: RefObject<Record<string, THREE.Object3D | null>>, fbxUrl?: string }) {
    const source = useFBX(fbxUrl);
    // Cached FBX assets can be used by multiple previews; animate a private hierarchy.
    const fbx = useMemo(() => source.clone(true), [source]);
    const { actions } = useAnimations(fbx.animations, fbx);
    const initialPosRef = useRef<THREE.Vector3 | null>(null);
    const bindings = useMemo(() => {
        const mapping: Record<string, string> = {
            'head': 'head', 'body': 'body',
            'left up arm': 'left_arm', 'left low arm': 'left_low_arm',
            'right up arm': 'right_arm', 'right low arm': 'right_low_arm',
            'left up leg': 'left_leg', 'left low leg': 'left_low_leg',
            'right up leg': 'right_leg', 'right low leg': 'right_low_leg',
        };
        const normalizedBones = new Map<string, THREE.Object3D>();
        fbx.traverse(child => normalizedBones.set(child.name.replace(/[_ ]/g, '').toLowerCase(), child));
        const flipY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI).invert();
        return Object.entries(mapping).map(([name, refName]) => ({
            refName,
            bone: fbx.getObjectByName(name) || fbx.getObjectByName(name.replace(/ /g, '_'))
                || normalizedBones.get(name.replace(/ /g, '').toLowerCase()),
            alignment: refName === 'head' || refName === 'body' ? new THREE.Quaternion() : flipY,
        }));
    }, [fbx]);
    const scratch = useMemo(() => ({
        world: new THREE.Quaternion(), parent: new THREE.Quaternion(),
        position: new THREE.Vector3(), scale: new THREE.Vector3(), delta: new THREE.Vector3(),
    }), []);

    useEffect(() => {
        // We no longer need to record restQuatInverses because we will use absolute world rotations.
        // But if we need to handle the initial offset of body displacement, we can record the initial position of the body here.
        const bodyBone = fbx.getObjectByName('body') || fbx.getObjectByName('Spine');
        if (bodyBone) {
            initialPosRef.current = bodyBone.position.clone();
        }

        const clipAction = actions && Object.values(actions)[0];
        if (clipAction) {
            clipAction.reset().play();
        }
        const parts = partsRefs.current;
        return () => {
            if (clipAction) clipAction.stop();
            // Reset rotation and position of all parts when exiting dance mode
            bindings.forEach(({ refName }) => {
                const mcPart = parts[refName];
                if (mcPart) {
                    mcPart.quaternion.set(0, 0, 0, 1);
                    if (refName === 'body') {
                        mcPart.position.set(0, 10, 0);
                    }
                }
            });
        };
    }, [actions, fbx, bindings, partsRefs]);

    useFrame(() => {
        // Resolve bones once and reuse math objects rather than allocating each frame.
        fbx.updateMatrixWorld(true);
        for (const { bone, refName, alignment } of bindings) {
            const mcPart = partsRefs.current[refName];
            if (!bone || !mcPart) continue;
            bone.matrixWorld.decompose(scratch.position, scratch.world, scratch.scale);
            scratch.world.multiply(alignment);
            scratch.parent.identity();
            if (mcPart.parent) mcPart.parent.getWorldQuaternion(scratch.parent);
            mcPart.quaternion.copy(scratch.parent.invert().multiply(scratch.world));
            if (refName === 'body') {
                if (!initialPosRef.current) initialPosRef.current = bone.position.clone();
                scratch.delta.subVectors(bone.position, initialPosRef.current).multiplyScalar(0.125);
                mcPart.position.set(0, 10, 0).add(scratch.delta);
            }
        }
    });

    return (
        <group>
            <primitive object={fbx} visible={false} />
        </group>
    );
}

DanceController.clear = useFBX.clear;
