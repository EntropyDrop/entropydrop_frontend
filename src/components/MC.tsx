import type { RefObject } from 'react';
import type { OrbitControls as OrbitControlsInstance } from 'three-stdlib';
import type { SkinImageSource } from '../utils/skin2dRenderer';
import { useMemo, useRef, useEffect, Suspense } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, useTexture, Stage, useFBX, useAnimations } from '@react-three/drei';
import { ensureSkinVoxelModeConsistency, isSlim } from './utils';
import { EditorLighting } from './EditorLighting';
import { createVoxelGeometry } from '../utils/voxelGeometry';
import { computeStandardWalkPose, STANDARD_SHOULDER_PIVOT_OFFSET } from '../utils/mcWalkPose';
import { useCanvasContextHandlers } from '../hooks/useCanvasContextHandlers';

const CUTE_BODY_WIDTH = 8;
const CUTE_BODY_HEIGHT = 8;
const CUTE_BODY_TAPER = 0.3;
const CUTE_LIMB_SCALE = 0.85;
// The torso and arms use the same X/Y scale, so this is also the rendered side angle.
const CUTE_ARM_TILT = Math.atan(CUTE_BODY_WIDTH * CUTE_BODY_TAPER / (2 * CUTE_BODY_HEIGHT));

function DanceController({ action, partsRefs, fbxUrl }: { action: string, partsRefs: RefObject<Record<string, THREE.Object3D | null>>, fbxUrl?: string }) {
    if (action !== 'dance') return null;
    return <DanceControllerInner key={fbxUrl} partsRefs={partsRefs} fbxUrl={fbxUrl} />;
}

function DanceControllerInner({ partsRefs, fbxUrl = '/fbx/Thriller Part 3.fbx' }: { partsRefs: RefObject<Record<string, THREE.Object3D | null>>, fbxUrl?: string }) {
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

// --- Helper functions extracted outside the component to avoid repeated rendering ---

type FaceName = 'right' | 'front' | 'left' | 'top' | 'bottom' | 'back';
type FaceUV = [number, number, number, number, number?, number?];
type Pos = Partial<Record<FaceName, FaceUV>>;
type VoxelPixel = { x: number; y: number; z: number; color: number; u: number; v: number };
type VoxelCell = Pick<VoxelPixel, 'x' | 'y' | 'z'> & Partial<Record<FaceName | `${FaceName}_u` | `${FaceName}_v`, number>>;
type CharacterPart = 'head' | 'body' | 'leftArm' | 'leftArmLow' | 'rightArm' | 'rightArmLow' | 'leftLeg' | 'leftLegLow' | 'rightLeg' | 'rightLegLow';

function shiftpos(pos: Pos, x: number, y: number): Pos {
    const result: Pos = {};
    for (const [face, uv] of Object.entries(pos) as [FaceName, FaceUV][]) {
        result[face] = [uv[0] + x, uv[1] + y, ...uv.slice(2)] as FaceUV;
    }
    return result;
}

function uvTo3d(imageData: ImageData | null, pos: Pos, targetBoxHeight?: number) {
    const box_width = pos.front![2];
    const box_depth = pos.right![2];
    const source_box_height = pos.front![3];
    const box_height = targetBoxHeight ?? source_box_height;

    const result: Partial<Record<FaceName, VoxelPixel[]>> = {};
    if (!imageData) return result;

    const data = imageData.data;
    const width = imageData.width;

    for (const [face, uv] of Object.entries(pos) as [FaceName, FaceUV][]) {
        const [u, v, w, h, x_flip, y_flip] = uv;
        const startX = Math.floor(u);
        const startY = Math.floor(v);
        const faceWidth = Math.floor(w);
        const faceHeight = Math.floor(h);
        const isVerticalSide = face === 'left' || face === 'right' || face === 'front' || face === 'back';
        const outputHeight = isVerticalSide && targetBoxHeight && targetBoxHeight !== faceHeight
            ? targetBoxHeight
            : faceHeight;

        const pixels: VoxelPixel[] = [];
        result[face] = pixels;

        for (let y = 0; y < outputHeight; y++) {
            const sampledY = isVerticalSide && outputHeight !== faceHeight
                ? Math.min(faceHeight - 1, Math.floor((y + 0.5) * faceHeight / outputHeight))
                : y;

            for (let x = 0; x < faceWidth; x++) {
                const readX = x_flip ? faceWidth - 1 - x : x;
                const readY = y_flip ? faceHeight - 1 - sampledY : sampledY;

                const index = ((startY + readY) * width + (startX + readX)) * 4;
                const r = data[index];
                const g = data[index + 1];
                const b = data[index + 2];
                const a = data[index + 3];

                if (a < 255) continue;

                pixels.push({
                    ...(face === 'front' ? { z: box_depth / 2, x: x - box_width / 2 + 1, y: box_height / 2 - y }
                        : face === 'back' ? { z: -box_depth / 2 + 1, x: -x + box_width / 2, y: box_height / 2 - y }
                            : face === 'left' ? { z: -x + box_depth / 2, y: box_height / 2 - y, x: box_width / 2 }
                                : face === 'right' ? { z: -box_depth / 2 + x + 1, y: box_height / 2 - y, x: -box_width / 2 + 1 }
                                    : face === 'top' ? { y: box_height / 2, x: x - box_width / 2 + 1, z: -box_depth / 2 + y + 1 }
                                        : { y: -box_height / 2 + 1, x: x - box_width / 2 + 1, z: -y + box_depth / 2 }),
                    color: (r << 16) + (g << 8) + b,
                    u: startX + readX,
                    v: startY + readY
                });
            }
        }
    }
    return result;
}

function createFaceMaterials(texture: THREE.Texture, textureSize: number, uvMap: Pos, missingColor?: { [face: string]: number }, litMaterials = false) {
    const Material = litMaterials ? THREE.MeshLambertMaterial : THREE.MeshBasicMaterial;
    const order = ['left', 'right', 'top', 'bottom', 'front', 'back'] as const;
    const materials = [];

    for (const face of order) {
        const uv = uvMap[face];
        if (!uv) {
            if (missingColor && missingColor[face] !== undefined) {
                materials.push(new Material({ color: missingColor[face] }));
            } else {
                materials.push(new THREE.MeshBasicMaterial({ visible: false }));
            }
            continue;
        }

        const [u, v, w, h, x_flip, y_flip] = uv;
        const eps = 0.01; // Small offset to prevent texture edges from being clipped due to floating point precision when alphaTest=0.5
        const faceTexture = texture.clone();
        faceTexture.needsUpdate = true;

        const width = w - 2 * eps;
        const height = h - 2 * eps;
        const startX = u + eps;
        const startY = (textureSize - v - h) + eps;

        faceTexture.repeat.set(width / textureSize, height / textureSize);
        faceTexture.offset.set(startX / textureSize, startY / textureSize);

        if (y_flip) {
            faceTexture.repeat.y = -height / textureSize;
            faceTexture.offset.y = ((textureSize - v) - eps) / textureSize;
        }
        if (x_flip) {
            faceTexture.repeat.x = -width / textureSize;
            faceTexture.offset.x = (u + w - eps) / textureSize;
        }

        materials.push(new Material({
            map: faceTexture,
            side: THREE.DoubleSide,
            alphaTest: 0.5,
        }));
    }
    return materials;
}

function createCuteFaceMaterials(imageData: ImageData | null, texture: THREE.Texture, textureSize: number, uvMap: Pos, missingColor?: { [face: string]: number }, litMaterials = false) {
    const Material = litMaterials ? THREE.MeshLambertMaterial : THREE.MeshBasicMaterial;
    if (!imageData) return createFaceMaterials(texture, textureSize, uvMap, missingColor, litMaterials);
    const order = ['left', 'right', 'top', 'bottom', 'front', 'back'] as const;
    const materials = [];

    for (const face of order) {
        const uv = uvMap[face];
        if (!uv) {
            if (missingColor && missingColor[face] !== undefined) {
                materials.push(new Material({ color: missingColor[face] }));
            } else {
                materials.push(new THREE.MeshBasicMaterial({ visible: false }));
            }
            continue;
        }

        const [u, v, w, h, x_flip, y_flip] = uv;
        const width = Math.floor(w);
        const sourceHeight = Math.floor(h);
        const isVerticalSide = face === 'left' || face === 'right' || face === 'front' || face === 'back';
        const outputHeight = isVerticalSide && (sourceHeight === 12 || sourceHeight === 6)
            ? (sourceHeight === 12 ? 8 : 4)
            : sourceHeight;

        if (!isVerticalSide || outputHeight === sourceHeight) {
            const eps = 0.01;
            const faceTexture = texture.clone();
            faceTexture.needsUpdate = true;
            const tw = width - 2 * eps;
            const th = sourceHeight - 2 * eps;
            faceTexture.repeat.set(tw / textureSize, th / textureSize);
            faceTexture.offset.set((u + eps) / textureSize, (textureSize - v - sourceHeight + eps) / textureSize);
            if (y_flip) {
                faceTexture.repeat.y = -th / textureSize;
                faceTexture.offset.y = ((textureSize - v) - eps) / textureSize;
            }
            if (x_flip) {
                faceTexture.repeat.x = -tw / textureSize;
                faceTexture.offset.x = (u + width - eps) / textureSize;
            }
            materials.push(new Material({
                map: faceTexture,
                side: THREE.DoubleSide,
                alphaTest: 0.5,
            }));
            continue;
        }

        const pixels = new Uint8Array(width * outputHeight * 4);

        for (let y = 0; y < outputHeight; y++) {
            const sampledY = Math.min(sourceHeight - 1, Math.floor((y + 0.5) * sourceHeight / outputHeight));
            for (let x = 0; x < width; x++) {
                const srcIdx = ((v + sampledY) * imageData.width + u + x) * 4;
                const dstIdx = (y * width + x) * 4;
                pixels[dstIdx] = imageData.data[srcIdx];
                pixels[dstIdx + 1] = imageData.data[srcIdx + 1];
                pixels[dstIdx + 2] = imageData.data[srcIdx + 2];
                pixels[dstIdx + 3] = imageData.data[srcIdx + 3];
            }
        }

        const faceTexture = new THREE.DataTexture(
            pixels,
            width,
            outputHeight,
            THREE.RGBAFormat,
            THREE.UnsignedByteType
        );
        faceTexture.colorSpace = THREE.SRGBColorSpace;
        faceTexture.magFilter = THREE.NearestFilter;
        faceTexture.minFilter = THREE.NearestFilter;
        faceTexture.generateMipmaps = false;
        faceTexture.flipY = true;
        if (x_flip) {
            faceTexture.repeat.x = -1;
            faceTexture.offset.x = 1;
        }
        if (y_flip) {
            faceTexture.repeat.y = -1;
            faceTexture.offset.y = 1;
        }
        faceTexture.needsUpdate = true;

        materials.push(new Material({
            map: faceTexture,
            side: THREE.DoubleSide,
            alphaTest: 0.5
        }));
    }
    return materials;
}

function sampleLimbSectionColor(imageData: ImageData | null, upperMap: Pos, lowerMap: Pos) {
    if (!imageData) return 0x000000;

    let nearestColor = 0x000000;
    let nearestDistance = Number.POSITIVE_INFINITY;

    const sampleFrontFace = (map: Pos, isUpper: boolean) => {
        const front = map.front;
        if (!front) return;

        const [u, v, rawWidth, rawHeight] = front;
        const width = Math.floor(rawWidth);
        const height = Math.floor(rawHeight);
        const centerX = (width - 1) / 2;

        for (let localY = 0; localY < height; localY++) {
            const distanceFromSection = isUpper ? height - 1 - localY : localY;
            for (let localX = 0; localX < width; localX++) {
                const x = Math.floor(u) + localX;
                const y = Math.floor(v) + localY;
                if (x < 0 || x >= imageData.width || y < 0 || y >= imageData.height) continue;

                const index = (y * imageData.width + x) * 4;
                if (imageData.data[index + 3] === 0) continue;

                // Prefer a block touching the section, then the one closest to
                // the horizontal center. Upper wins an otherwise exact tie.
                const distance = distanceFromSection * (width + 1) + Math.abs(localX - centerX);
                if (distance < nearestDistance) {
                    nearestDistance = distance;
                    nearestColor = (imageData.data[index] << 16)
                        + (imageData.data[index + 1] << 8)
                        + imageData.data[index + 2];
                }
            }
        }
    };

    sampleFrontFace(upperMap, true);
    sampleFrontFace(lowerMap, false);
    return nearestColor;
}

// Generate 3D voxel group based on pixel data (for performance, we do not generate meshes in bulk in JSX, but reuse native logic to generate Groups)
function createVoxelGroup(imageData: ImageData | null, cfg: [Pos, number, [number, number, number]], showEdges = false, isCute = false, litMaterials = false, batch = false, taperBody = false) {
    const Material = litMaterials ? THREE.MeshLambertMaterial : THREE.MeshBasicMaterial;
    const group = new THREE.Group();
    const [uvMap, extra_voxel, size] = cfg;
    const targetHeight = isCute && (size[1] === 12 || size[1] === 6)
        ? (size[1] === 12 ? 8 : 4)
        : size[1];

    const actualSize: [number, number, number] = [size[0], targetHeight, size[2]];
    const scale_x = (actualSize[0] + extra_voxel) / actualSize[0];
    const scale_y = (actualSize[1] + extra_voxel) / actualSize[1];
    const scale_z = (actualSize[2] + extra_voxel) / actualSize[2];

    const voxel = uvTo3d(imageData, uvMap, targetHeight);

    // 将不同面的体素像素按 3D 坐标聚合
    const grid: Record<string, VoxelCell> = {};
    Object.entries(voxel).forEach(([key, pixels]) => {
        const face = key as FaceName;
        for (const i of pixels) {
            const key = `${i.x}_${i.y}_${i.z}`;
            if (!grid[key]) {
                grid[key] = { x: i.x, y: i.y, z: i.z };
            }
            grid[key][face] = i.color;
            grid[key][`${face}_u`] = i.u;
            grid[key][`${face}_v`] = i.v;
        }
    });

    const cells = Object.values(grid);
    if (batch && cells.length > 0) {
        const geometry = createVoxelGeometry(cells, [scale_x, scale_y, scale_z],
            taperBody ? { height: CUTE_BODY_HEIGHT, amount: CUTE_BODY_TAPER } : undefined);
        const mesh = new THREE.Mesh(geometry, new Material({ vertexColors: true }));
        mesh.castShadow = litMaterials;
        mesh.receiveShadow = litMaterials;
        mesh.userData.batchedVoxels = true;
        group.add(mesh);
    }

    // Editing retains per-cell raycast metadata for exact pixel picking.
    if (!batch) cells.forEach((cell) => {
        const { x, y, z, left, right, top, bottom, front, back } = cell;

        // 找出一个该体素上存在的颜色作为缺损面的保底颜色
        const anyColor = left ?? right ?? top ?? bottom ?? front ?? back;

        // Three.js BoxGeometry 材质顺序:
        // 0: +x (对应 left), 1: -x (对应 right)
        // 2: +y (对应 top), 3: -y (对应 bottom)
        // 4: +z (对应 front), 5: -z (对应 back)
        const materials = ([
            'left', 'right', 'top', 'bottom', 'front', 'back'
        ] as const).map(faceName => {
            const color = cell[faceName];
            return new Material({
                color: color !== undefined ? color : anyColor,
                transparent: true,
            });
        });

        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(scale_x, scale_y, scale_z),
            materials
        );
        mesh.position.set((x - 0.5) * scale_x, (y - 0.5) * scale_y, (z - 0.5) * scale_z);
        mesh.castShadow = litMaterials;
        mesh.receiveShadow = litMaterials;
        mesh.userData = { cell }; // 保存单元格数据供射线检测读取
        group.add(mesh);
    });

    if (showEdges) {
        const edgesMap: { [key: string]: { p1: number[], p2: number[], faces: { normal: number[] }[] } } = {};
        const getEdgeKey = (p1: number[], p2: number[]) => {
            const arr = [p1, p2].sort((a, b) => {
                if (a[0] !== b[0]) return a[0] - b[0];
                if (a[1] !== b[1]) return a[1] - b[1];
                return a[2] - b[2];
            });
            return `${arr[0][0].toFixed(4)}_${arr[0][1].toFixed(4)}_${arr[0][2].toFixed(4)}|${arr[1][0].toFixed(4)}_${arr[1][1].toFixed(4)}_${arr[1][2].toFixed(4)}`;
        };

        const addEdge = (p1: number[], p2: number[], normal: number[]) => {
            const key = getEdgeKey(p1, p2);
            if (!edgesMap[key]) {
                edgesMap[key] = { p1, p2, faces: [] };
            }
            edgesMap[key].faces.push({ normal });
        };

        Object.values(grid).forEach((cell) => {
            const { x, y, z } = cell;
            const px = (x - 0.5) * scale_x;
            const py = (y - 0.5) * scale_y;
            const pz = (z - 0.5) * scale_z;
            const hx = scale_x / 2;
            const hy = scale_y / 2;
            const hz = scale_z / 2;

            const V = [
                [px - hx, py - hy, pz - hz], // 0
                [px + hx, py - hy, pz - hz], // 1
                [px + hx, py + hy, pz - hz], // 2
                [px - hx, py + hy, pz - hz], // 3
                [px - hx, py - hy, pz + hz], // 4
                [px + hx, py - hy, pz + hz], // 5
                [px + hx, py + hy, pz + hz], // 6
                [px - hx, py + hy, pz + hz]  // 7
            ];

            const faceConfigs = [
                { name: 'left', offset: [1, 0, 0], normal: [1, 0, 0], v: [1, 2, 6, 5] },
                { name: 'right', offset: [-1, 0, 0], normal: [-1, 0, 0], v: [0, 3, 7, 4] },
                { name: 'top', offset: [0, 1, 0], normal: [0, 1, 0], v: [3, 2, 6, 7] },
                { name: 'bottom', offset: [0, -1, 0], normal: [0, -1, 0], v: [0, 1, 5, 4] },
                { name: 'front', offset: [0, 0, 1], normal: [0, 0, 1], v: [4, 5, 6, 7] },
                { name: 'back', offset: [0, 0, -1], normal: [0, 0, -1], v: [0, 1, 2, 3] }
            ];

            faceConfigs.forEach(fc => {
                const adjKey = `${x + fc.offset[0]}_${y + fc.offset[1]}_${z + fc.offset[2]}`;
                if (!grid[adjKey]) {
                    const idx = fc.v;
                    addEdge(V[idx[0]], V[idx[1]], fc.normal);
                    addEdge(V[idx[1]], V[idx[2]], fc.normal);
                    addEdge(V[idx[2]], V[idx[3]], fc.normal);
                    addEdge(V[idx[3]], V[idx[0]], fc.normal);
                }
            });
        });

        const lineVertices: number[] = [];
        Object.values(edgesMap).forEach(e => {
            if (e.faces.length === 1) {
                lineVertices.push(...e.p1, ...e.p2);
            } else if (e.faces.length >= 2) {
                const n1 = e.faces[0].normal;
                const n2 = e.faces[1].normal;
                const dot = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2];
                if (Math.abs(dot) < 0.01) {
                    lineVertices.push(...e.p1, ...e.p2);
                }
            }
        });

        if (lineVertices.length > 0) {
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(lineVertices, 3));
            const mat = new THREE.LineBasicMaterial({ color: 0xffffff });
            const line = new THREE.LineSegments(geo, mat);
            group.add(line);
        }
    }

    return group;
}


// --- React 组件核心逻辑 ---

export type VisibleParts = {
    head?: boolean;
    body?: boolean;
    leftArm?: boolean;
    rightArm?: boolean;
    leftLeg?: boolean;
    rightLeg?: boolean;
};

type SkinTextureSource = {
    width?: number;
    height?: number;
    pixels?: ImageData;
    getContext?: HTMLCanvasElement['getContext'];
};

type PickHit = {
    x: number;
    y: number;
    isOverlay: boolean;
};

type RayHitLike = {
    object?: THREE.Object3D;
    face?: THREE.Face | null;
    faceIndex?: number | null;
    uv?: THREE.Vector2;
};

const SKIN_ALPHA_TEST_CUTOFF = 128;

function readSourceRgbaData(texture: THREE.Texture): { data: Uint8ClampedArray; width: number; height: number } | null {
    const img = texture.image as SkinTextureSource | undefined;
    if (!img) return null;
    if (typeof img.getContext === 'function') {
        const width = img.width || 64;
        const height = img.height || 64;
        if (width <= 0 || height <= 0) return null;
        const ctx = img.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        const imageData = ctx.getImageData(0, 0, width, height);
        return { data: imageData.data, width: imageData.width || width, height: imageData.height || height };
    }
    if (img.pixels?.data) {
        return {
            data: img.pixels.data,
            width: img.pixels.width || img.width || 64,
            height: img.pixels.height || img.height || 64,
        };
    }
    return null;
}

function isObjectVisibleInTree(object: THREE.Object3D | null | undefined, stopAt: THREE.Object3D | null): boolean {
    let current: THREE.Object3D | null | undefined = object;
    while (current) {
        if (current.visible === false) return false;
        if (current === stopAt) break;
        current = current.parent;
    }
    return true;
}

export function MinecraftCharacter({ textureUrl, texture, mode = 'voxel', action = 'idle', fbxUrl, visibleParts = {}, showOverlay = true, updateTrigger = 0, showEdges = false, litMaterials = false, unifiedArms = false, onPaint, onHover, onHoverEnd, onPick, onPickHover }: { textureUrl?: string, texture?: THREE.Texture, mode?: 'voxel' | 'plane' | 'cute', action?: 'idle' | 'walk' | 'walking' | 'dance', fbxUrl?: string, visibleParts?: VisibleParts, showOverlay?: boolean, updateTrigger?: number, showEdges?: boolean, litMaterials?: boolean, unifiedArms?: boolean, onPaint?: (x: number, y: number) => void, onHover?: (x: number, y: number) => void, onHoverEnd?: () => void, onPick?: (x: number, y: number, isOverlay: boolean) => void, onPickHover?: (x: number, y: number, isOverlay: boolean) => void }) {
    if (texture) {
        return <MinecraftCharacterInner texture={texture} mode={mode} action={action} fbxUrl={fbxUrl} visibleParts={visibleParts} showOverlay={showOverlay} updateTrigger={updateTrigger} showEdges={showEdges} litMaterials={litMaterials} unifiedArms={unifiedArms} onPaint={onPaint} onHover={onHover} onHoverEnd={onHoverEnd} onPick={onPick} onPickHover={onPickHover} />
    }
    if (!textureUrl) return null
    return <MinecraftCharacterWithUrl textureUrl={textureUrl} mode={mode} action={action} fbxUrl={fbxUrl} visibleParts={visibleParts} showOverlay={showOverlay} showEdges={showEdges} litMaterials={litMaterials} unifiedArms={unifiedArms} onPaint={onPaint} onHover={onHover} onHoverEnd={onHoverEnd} onPick={onPick} onPickHover={onPickHover} />
}

function MinecraftCharacterWithUrl({ textureUrl, mode, action, fbxUrl, visibleParts, showOverlay = true, showEdges = false, litMaterials = false, unifiedArms = false, onPaint, onHover, onHoverEnd, onPick, onPickHover }: { textureUrl: string, mode: 'voxel' | 'plane' | 'cute', action: 'idle' | 'walk' | 'walking' | 'dance', fbxUrl?: string, visibleParts: VisibleParts, showOverlay?: boolean, showEdges?: boolean, litMaterials?: boolean, unifiedArms?: boolean, onPaint?: (x: number, y: number) => void, onHover?: (x: number, y: number) => void, onHoverEnd?: () => void, onPick?: (x: number, y: number, isOverlay: boolean) => void, onPickHover?: (x: number, y: number, isOverlay: boolean) => void }) {
    const loadedTexture = useTexture(textureUrl);
    return <MinecraftCharacterInner texture={loadedTexture} mode={mode} action={action} fbxUrl={fbxUrl} visibleParts={visibleParts} showOverlay={showOverlay} showEdges={showEdges} litMaterials={litMaterials} unifiedArms={unifiedArms} onPaint={onPaint} onHover={onHover} onHoverEnd={onHoverEnd} onPick={onPick} onPickHover={onPickHover} />
}

export function MinecraftCharacterInner({ texture, mode = 'voxel', action = 'idle', fbxUrl, visibleParts = {}, showOverlay = true, updateTrigger = 0, showEdges = false, litMaterials = false, unifiedArms = false, onPaint, onHover, onHoverEnd, onPick, onPickHover }: { texture: THREE.Texture, mode?: 'voxel' | 'plane' | 'cute', action?: 'idle' | 'walk' | 'walking' | 'dance', fbxUrl?: string, visibleParts?: VisibleParts, showOverlay?: boolean, updateTrigger?: number, showEdges?: boolean, litMaterials?: boolean, unifiedArms?: boolean, onPaint?: (x: number, y: number) => void, onHover?: (x: number, y: number) => void, onHoverEnd?: () => void, onPick?: (x: number, y: number, isOverlay: boolean) => void, onPickHover?: (x: number, y: number, isOverlay: boolean) => void }) {
    const isCute = mode === 'cute';
    const useUnifiedArms = unifiedArms && mode === 'plane' && action !== 'dance';
    const armSegmentHeight = useUnifiedArms ? 12 : isCute ? 4 : 6;

    // Refs
    const characterRef = useRef<THREE.Group>(null);
    const partsRefs = useRef<Record<string, THREE.Object3D | null>>({});
    const setPartRef = (name: string) => (ref: THREE.Group | null) => {
        partsRefs.current[name] = ref;
    };

    const isMouseDownOnMesh = useRef(false);
    const pickRaycasterRef = useRef<THREE.Raycaster | null>(null);
    const interactive = Boolean(onPaint || onHover || onPick || onPickHover);

    useEffect(() => {
        const handleMouseUp = () => { isMouseDownOnMesh.current = false; };
        window.addEventListener('mouseup', handleMouseUp);
        return () => window.removeEventListener('mouseup', handleMouseUp);
    }, []);

    const resolvePixelCoordsForHit = (part: CharacterPart, hit: RayHitLike, isOverlay = false): [number, number] | null => {
        const actualIsOverlay = showOverlay ? isOverlay : false;

        if (hit.object?.userData?.cell && actualIsOverlay) {
            const cell = hit.object.userData.cell;
            const faceIndex = (hit.face && typeof hit.face.materialIndex === 'number')
                ? hit.face.materialIndex
                : (hit.face ? Math.floor((hit.faceIndex ?? 0) / 2) : 0);
            const faces = ['left', 'right', 'top', 'bottom', 'front', 'back'] as const;
            const faceName = faces[faceIndex];
            const u_px = cell[`${faceName}_u`];
            const v_px = cell[`${faceName}_v`];
            if (u_px !== undefined && v_px !== undefined) return [u_px, v_px];
        }

        const faceIndex = (hit.face && typeof hit.face.materialIndex === 'number')
            ? hit.face.materialIndex
            : (hit.face ? Math.floor((hit.faceIndex ?? 0) / 2) : 0);
        const faces = ['left', 'right', 'top', 'bottom', 'front', 'back'] as const;
        const faceName = faces[faceIndex] as FaceName;
        const uvConfig = charData.uvMaps[part];
        if (!uvConfig) return null;
        let uvMap = uvConfig[faceName];
        if (!uvMap) return null;

        if (actualIsOverlay) {
            const mockUv: Pos = {};
            mockUv[faceName] = uvMap;
            if (part === 'head') uvMap = shiftpos(mockUv, 32, 0)[faceName];
            else if (part === 'body') uvMap = shiftpos(mockUv, 0, 16)[faceName];
            else if (part.includes('Arm')) uvMap = shiftpos(mockUv, part.includes('left') ? 16 : 0, part.includes('left') ? 0 : 16)[faceName];
            else if (part.includes('Leg')) uvMap = shiftpos(mockUv, part.includes('left') ? -16 : 0, part.includes('left') ? 0 : 16)[faceName];
        }

        if (!uvMap) return null;
        const [u, v, w, h, x_flip, y_flip] = uvMap;
        const uvCoords = hit.uv;
        if (!uvCoords) return null;
        // Mirror createFaceMaterials' eps inset and clamp to [0, w-1] / [0, h-1] so resolved
        // coordinates match the exact texel rendered by WebGL even on pixel boundaries.
        const eps = 0.01;
        let u_val = Math.min(1, Math.max(0, uvCoords.x));
        let v_val = Math.min(1, Math.max(0, uvCoords.y));
        if (x_flip) u_val = 1 - u_val;
        if (y_flip) v_val = 1 - v_val;
        const localX = Math.min(w - 1, Math.max(0, Math.floor(eps + u_val * (w - 2 * eps))));
        const localY = Math.min(h - 1, Math.max(0, Math.floor(eps + (1 - v_val) * (h - 2 * eps))));
        return [Math.floor(u) + localX, Math.floor(v) + localY];
    };

    /**
     * Walks every ray intersection front-to-back (including DoubleSide back faces via
     * raycaster.intersectObject) and returns the first visually opaque skin pixel
     * (alpha >= 128, matching WebGL alphaTest: 0.5). This avoids parallax offsets and
     * transparent overlay boxes hijacking clicks or penetrating to the wrong layer.
     */
    const resolveVisiblePickHit = (
        e: ThreeEvent<PointerEvent | MouseEvent>,
        fallbackPart: CharacterPart,
        fallbackIsOverlay: boolean,
    ): PickHit | null => {
        let hits: readonly RayHitLike[];
        if (e.ray && characterRef.current) {
            if (!pickRaycasterRef.current) pickRaycasterRef.current = new THREE.Raycaster();
            const raycaster = pickRaycasterRef.current;
            raycaster.ray.copy(e.ray);
            if (e.camera) raycaster.camera = e.camera;
            hits = raycaster.intersectObject(characterRef.current, true);
        } else if (Array.isArray(e.intersections) && e.intersections.length > 0) {
            hits = e.intersections;
        } else {
            hits = [e];
        }

        const source = readSourceRgbaData(texture);

        for (const hit of hits) {
            const meta = hit.object?.userData as { skinPart?: CharacterPart; isOverlay?: boolean; cell?: unknown } | undefined;
            let hitPart = meta?.skinPart;
            let hitIsOverlay = Boolean(meta?.isOverlay);

            if (!hitPart) {
                // Only fall back to the handler's own part when no real scene object is attached
                // (e.g. lightweight synthetic unit-test events).
                if (hit.object) continue;
                hitPart = fallbackPart;
                hitIsOverlay = fallbackIsOverlay;
            }

            const basePart = hitPart.replace('Low', '') as keyof VisibleParts;
            if (visibleParts[basePart] === false) continue;
            if (hitIsOverlay && !showOverlay) continue;
            if (hit.object && !isObjectVisibleInTree(hit.object, characterRef.current)) continue;

            // Skip hidden internal cap materials (e.g. knee/hip seams with visible: false).
            const mesh = hit.object as THREE.Mesh | undefined;
            const faceIdx = hit.face?.materialIndex;
            if (mesh && Array.isArray(mesh.material) && typeof faceIdx === 'number') {
                const faceMat = mesh.material[faceIdx];
                if (faceMat && faceMat.visible === false) continue;
            }

            const coords = resolvePixelCoordsForHit(hitPart, hit, hitIsOverlay);
            if (!coords) continue;
            const [px, py] = coords;
            if (px < 0 || py < 0 || px >= 64 || py >= 64) continue;

            if (source) {
                if (px >= source.width || py >= source.height) continue;
                const alpha = source.data[(py * source.width + px) * 4 + 3];
                if (alpha < SKIN_ALPHA_TEST_CUTOFF) continue;
            }

            return { x: px, y: py, isOverlay: hitIsOverlay };
        }

        return null;
    };

    const handle3DPickClick = (part: CharacterPart, e: ThreeEvent<MouseEvent>, isOverlay = false) => {
        if (!onPick) return;
        // Ignore orbit drags so the user can rotate the model freely while in picker mode.
        if (typeof e.delta === 'number' && e.delta > 5) return;
        e.stopPropagation();
        const picked = resolveVisiblePickHit(e, part, isOverlay);
        if (picked) onPick(picked.x, picked.y, picked.isOverlay);
    };

    const handle3DClick = (part: CharacterPart, e: ThreeEvent<PointerEvent>, isOverlay = false, isDown = false) => {
        // Live hover readout for color picker (uses full visible-pixel raycast across both layers)
        if (e.buttons === 0 && onPickHover) {
            e.stopPropagation();
            const picked = resolveVisiblePickHit(e, part, isOverlay);
            if (picked) onPickHover(picked.x, picked.y, picked.isOverlay);
            else onHoverEnd?.();
            return;
        }

        // Check if the part is visible before paint/pencil hover interaction
        const basePart = part.replace('Low', '') as keyof VisibleParts;
        if (visibleParts[basePart] === false) return;
        if (isOverlay && !showOverlay) return;
        if (!isOverlay && showOverlay) return;

        // Hover preview (no button pressed)
        if (e.buttons === 0 && onHover) {
            e.stopPropagation();
            const coords = resolvePixelCoordsForHit(part, e, isOverlay);
            if (coords) onHover(coords[0], coords[1]);
            return;
        }

        if (!onPaint) return;
        if (e.buttons !== 1) return; // Only mouse left click
        e.stopPropagation();

        if (isDown) {
            isMouseDownOnMesh.current = true;
        } else if (!isMouseDownOnMesh.current) {
            return;
        }

        const coords = resolvePixelCoordsForHit(part, e, isOverlay);
        if (coords) onPaint(coords[0], coords[1]);
    };

    const pointerHandlers = (part: CharacterPart, overlay = false) => ({
        userData: { skinPart: part, isOverlay: overlay },
        ...(interactive ? {
            onPointerDown: (event: ThreeEvent<PointerEvent>) => handle3DClick(part, event, overlay, true),
            onPointerMove: (event: ThreeEvent<PointerEvent>) => handle3DClick(part, event, overlay),
            ...(onPick ? { onClick: (event: ThreeEvent<MouseEvent>) => handle3DPickClick(part, event, overlay) } : {}),
        } : {}),
    });

    // 2. 纹理和身型处理 (Steve or Alex)
    const processedTexture = useMemo(() => {
        const copy = texture.clone();
        copy.magFilter = THREE.NearestFilter;
        copy.minFilter = THREE.NearestFilter;
        copy.colorSpace = THREE.SRGBColorSpace;
        copy.needsUpdate = true;
        return copy;
    }, [texture]);
    useEffect(() => () => processedTexture.dispose(), [processedTexture]);

    const isAlex = useMemo(() => {
        // The editor mutates the canvas pixels in place, so its revision is an input.
        void updateTrigger;
        return texture.image ? isSlim(texture.image as SkinImageSource) : true;
    }, [texture, updateTrigger]);

    const slimDanceArms = isAlex && action === 'dance';

    // 3. 构建角色的几何参数和材质 (拆分以优化性能)
    const armConfig = useMemo(() => {
        const armWidth = isAlex ? 3 : 4;
        // Slim dancing arms shrink across both axes of their cross-section.
        // Keep the standard skin UV depth at 4 so side textures stay intact.
        const armDepth = slimDanceArms ? 3 : 4;
        const armUVWidth = isAlex ? 3 : 4;
        const armPositionX = isAlex ? 5.5 : 6;
        return { armWidth, armDepth, armUVWidth, armPositionX };
    }, [isAlex, slimDanceArms]);

    const uvMaps = useMemo(() => {
        const { armUVWidth } = armConfig;

        const headpos: Pos = { right: [0, 8, 8, 8], left: [16, 8, 8, 8], top: [8, 0, 8, 8], bottom: [16, 0, 8, 8, 0, 1], front: [8, 8, 8, 8], back: [24, 8, 8, 8] };
        const bodypos: Pos = { right: [16, 20, 4, 12], left: [28, 20, 4, 12], top: [20, 16, 8, 4], bottom: [28, 16, 8, 4, 0, 1], front: [20, 20, 8, 12], back: [32, 20, 8, 12] };
        const rightArmUvMap: Pos = { right: [40, 20, 4, 6], front: [44, 20, armUVWidth, 6], left: [44 + armUVWidth, 20, 4, 6], top: [44, 16, armUVWidth, 4], back: [44 + 4 + armUVWidth, 20, armUVWidth, 6] };
        const rightArmLowUvMap: Pos = { right: [40, 26, 4, 6], front: [44, 26, armUVWidth, 6], left: [44 + armUVWidth, 26, 4, 6], bottom: [44 + armUVWidth, 16, armUVWidth, 4, 0, 1], back: [44 + 4 + armUVWidth, 26, armUVWidth, 6] };
        // The editor uses one continuous 12-pixel UV strip, including the hand cap.
        if (useUnifiedArms) {
            for (const face of ['right', 'front', 'left', 'back'] as const) {
                rightArmUvMap[face]![3] = 12;
            }
            rightArmUvMap.bottom = rightArmLowUvMap.bottom;
        }
        const leftArmUvMap = shiftpos(rightArmUvMap, -8, 32);
        const leftArmLowUvMap = shiftpos(rightArmLowUvMap, -8, 32);
        const rightLegUvMap: Pos = { right: [0, 20, 4, 6], left: [8, 20, 4, 6], top: [4, 16, 4, 4], front: [4, 20, 4, 6], back: [12, 20, 4, 6] };
        const rightLegLowUvMap: Pos = { right: [0, 26, 4, 6], left: [8, 26, 4, 6], bottom: [8, 16, 4, 4, 0, 1], front: [4, 26, 4, 6], back: [12, 26, 4, 6] };
        const leftLegUvMap = shiftpos(rightLegUvMap, 16, 32);
        const leftLegLowUvMap = shiftpos(rightLegLowUvMap, 16, 32);

        return {
            head: headpos, body: bodypos,
            rightArm: rightArmUvMap, rightArmLow: rightArmLowUvMap,
            leftArm: leftArmUvMap, leftArmLow: leftArmLowUvMap,
            rightLeg: rightLegUvMap, rightLegLow: rightLegLowUvMap,
            leftLeg: leftLegUvMap, leftLegLow: leftLegLowUvMap
        };
    }, [armConfig, useUnifiedArms]);

    const rawImageData = useMemo(() => {
        // Re-read pixels when the editor updates the existing canvas.
        void updateTrigger;
        const img = processedTexture.image as SkinImageSource & { complete?: boolean };
        if (!img || img.complete === false || img.width <= 0) return null;
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = img.width;
        tempCanvas.height = img.height;
        const ctx = tempCanvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0);
        ensureSkinVoxelModeConsistency(tempCanvas);
        return ctx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
    }, [processedTexture, updateTrigger]);

    const mats = useMemo(() => {
        const createMat = (map: Pos, missing?: Partial<Record<FaceName, number>>) => {
            if (isCute && rawImageData) {
                return createCuteFaceMaterials(rawImageData, processedTexture, 64, map, missing, litMaterials);
            }
            return createFaceMaterials(processedTexture, 64, map, missing, litMaterials);
        };
        const leftArmSection = sampleLimbSectionColor(rawImageData, uvMaps.leftArm, uvMaps.leftArmLow);
        const rightArmSection = sampleLimbSectionColor(rawImageData, uvMaps.rightArm, uvMaps.rightArmLow);
        const leftLegSection = sampleLimbSectionColor(rawImageData, uvMaps.leftLeg, uvMaps.leftLegLow);
        const rightLegSection = sampleLimbSectionColor(rawImageData, uvMaps.rightLeg, uvMaps.rightLegLow);

        return {
            head: createMat(uvMaps.head),
            body: createMat(uvMaps.body),
            leftArm: createMat(uvMaps.leftArm, { bottom: leftArmSection }),
            leftArmLow: createMat(uvMaps.leftArmLow, { top: leftArmSection }),
            rightArm: createMat(uvMaps.rightArm, { bottom: rightArmSection }),
            rightArmLow: createMat(uvMaps.rightArmLow, { top: rightArmSection }),
            leftLeg: createMat(uvMaps.leftLeg, { bottom: leftLegSection }),
            leftLegLow: createMat(uvMaps.leftLegLow, { top: leftLegSection }),
            rightLeg: createMat(uvMaps.rightLeg, { bottom: rightLegSection }),
            rightLegLow: createMat(uvMaps.rightLegLow, { top: rightLegSection }),
            // Overlay mats
            headOverlay: createMat(shiftpos(uvMaps.head, 32, 0)),
            bodyOverlay: createMat(shiftpos(uvMaps.body, 0, 16)),
            leftArmOverlay: createMat(shiftpos(uvMaps.leftArm, 16, 0)),
            leftArmLowOverlay: createMat(shiftpos(uvMaps.leftArmLow, 16, 0)),
            rightArmOverlay: createMat(shiftpos(uvMaps.rightArm, 0, 16)),
            rightArmLowOverlay: createMat(shiftpos(uvMaps.rightArmLow, 0, 16)),
            leftLegOverlay: createMat(shiftpos(uvMaps.leftLeg, -16, 0)),
            leftLegLowOverlay: createMat(shiftpos(uvMaps.leftLegLow, -16, 0)),
            rightLegOverlay: createMat(shiftpos(uvMaps.rightLeg, 0, 16)),
            rightLegLowOverlay: createMat(shiftpos(uvMaps.rightLegLow, 0, 16))
        };
    }, [processedTexture, rawImageData, uvMaps, isCute, litMaterials]);

    const voxels = useMemo(() => {
        // Plane mode does not render voxel groups. Creating hundreds of meshes and
        // materials here made opening and disposing MCModal unnecessarily expensive.
        if (mode !== 'voxel' && mode !== 'cute') return null;

        const { armWidth, armDepth } = armConfig;
        const bodyVoxelGroup = createVoxelGroup(rawImageData, [shiftpos(uvMaps.body, 0, 16), 0.5, [CUTE_BODY_WIDTH, isCute ? CUTE_BODY_HEIGHT : 12, 4]], showEdges, isCute, litMaterials, !interactive, isCute);
        if (isCute && bodyVoxelGroup) {
            bodyVoxelGroup.children.forEach((child) => {
                if (child instanceof THREE.Mesh && !child.userData.batchedVoxels) {
                    const t = Math.max(0, Math.min(1, (child.position.y + CUTE_BODY_HEIGHT / 2) / CUTE_BODY_HEIGHT));
                    const scale = 1.0 - CUTE_BODY_TAPER * t;
                    child.position.x *= scale;
                    child.scale.x *= scale;
                } else if (child instanceof THREE.LineSegments && child.geometry?.attributes?.position) {
                    const pos = child.geometry.attributes.position;
                    for (let i = 0; i < pos.count; i++) {
                        const vy = pos.getY(i);
                        const t = Math.max(0, Math.min(1, (vy + CUTE_BODY_HEIGHT / 2) / CUTE_BODY_HEIGHT));
                        const scale = 1.0 - CUTE_BODY_TAPER * t;
                        pos.setX(i, pos.getX(i) * scale);
                    }
                    pos.needsUpdate = true;
                }
            });
        }

        const limbH = isCute ? 4 : 6;
        const createArmVoxels = (uvMap: Pos) => {
            const group = createVoxelGroup(rawImageData, [uvMap, 0.5, [armWidth, limbH, 4]], showEdges, isCute, litMaterials, !interactive);
            // Compress the complete UV depth, including overlay and edge lines,
            // to the rendered depth without discarding any skin pixels.
            group.scale.z = (armDepth + 0.5) / 4.5;
            return group;
        };
        return {
            head: createVoxelGroup(rawImageData, [shiftpos(uvMaps.head, 32, 0), 1, [8, 8, 8]], showEdges, isCute, litMaterials, !interactive),
            body: bodyVoxelGroup,
            leftArm: createArmVoxels(shiftpos(uvMaps.leftArm, 16, 0)),
            leftArmLow: createArmVoxels(shiftpos(uvMaps.leftArmLow, 16, 0)),
            rightArm: createArmVoxels(shiftpos(uvMaps.rightArm, 0, 16)),
            rightArmLow: createArmVoxels(shiftpos(uvMaps.rightArmLow, 0, 16)),
            leftLeg: createVoxelGroup(rawImageData, [shiftpos(uvMaps.leftLeg, -16, 0), 0.5, [4, limbH, 4]], showEdges, isCute, litMaterials, !interactive),
            leftLegLow: createVoxelGroup(rawImageData, [shiftpos(uvMaps.leftLegLow, -16, 0), 0.5, [4, limbH, 4]], showEdges, isCute, litMaterials, !interactive),
            rightLeg: createVoxelGroup(rawImageData, [shiftpos(uvMaps.rightLeg, 0, 16), 0.5, [4, limbH, 4]], showEdges, isCute, litMaterials, !interactive),
            rightLegLow: createVoxelGroup(rawImageData, [shiftpos(uvMaps.rightLegLow, 0, 16), 0.5, [4, limbH, 4]], showEdges, isCute, litMaterials, !interactive)
        };
    }, [mode, rawImageData, armConfig, uvMaps, showEdges, isCute, litMaterials, interactive]);

    const bodyGeometry = useMemo(() => {
        const h = isCute ? CUTE_BODY_HEIGHT : 12;
        const geo = isCute
            ? new THREE.BoxGeometry(CUTE_BODY_WIDTH, h, 4, 8, h, 4)
            : new THREE.BoxGeometry(8, h, 4);
        if (isCute) {
            const pos = geo.attributes.position;
            for (let i = 0; i < pos.count; i++) {
                const y = pos.getY(i);
                const t = Math.max(0, Math.min(1, (y + h / 2) / h));
                const scale = 1.0 - CUTE_BODY_TAPER * t;
                pos.setX(i, pos.getX(i) * scale);
            }
            pos.needsUpdate = true;
            geo.computeVertexNormals();
        }
        return geo;
    }, [isCute]);

    const bodyOverlayGeometry = useMemo(() => {
        const h = isCute ? CUTE_BODY_HEIGHT + 0.5 : 12.5;
        const geo = isCute
            ? new THREE.BoxGeometry(CUTE_BODY_WIDTH + 0.5, h, 4.5, 8, CUTE_BODY_HEIGHT, 4)
            : new THREE.BoxGeometry(8.5, h, 4.5);
        if (isCute) {
            const pos = geo.attributes.position;
            for (let i = 0; i < pos.count; i++) {
                const y = pos.getY(i);
                const t = Math.max(0, Math.min(1, (y + h / 2) / h));
                const scale = 1.0 - CUTE_BODY_TAPER * t;
                pos.setX(i, pos.getX(i) * scale);
            }
            pos.needsUpdate = true;
            geo.computeVertexNormals();
        }
        return geo;
    }, [isCute]);

    const coreEdgeGeometries = useMemo(() => {
        const createEdges = (w: number, h: number, d: number) => {
            const box = new THREE.BoxGeometry(w, h, d);
            const edges = new THREE.EdgesGeometry(box);
            box.dispose();
            return edges;
        };
        const createBodyEdges = () => {
            const h = isCute ? CUTE_BODY_HEIGHT : 12;
            const box = new THREE.BoxGeometry(CUTE_BODY_WIDTH, h, 4);
            if (isCute) {
                const pos = box.attributes.position;
                for (let i = 0; i < pos.count; i++) {
                    const y = pos.getY(i);
                    const t = Math.max(0, Math.min(1, (y + h / 2) / h));
                    const scale = 1.0 - CUTE_BODY_TAPER * t;
                    pos.setX(i, pos.getX(i) * scale);
                }
                pos.needsUpdate = true;
            }
            const edges = new THREE.EdgesGeometry(box);
            box.dispose();
            return edges;
        };
        const aw = armConfig.armWidth;
        const ad = armConfig.armDepth;
        const limbH = isCute ? 4 : 6;
        return {
            head: createEdges(8, 8, 8),
            body: createBodyEdges(),
            arm: createEdges(aw, armSegmentHeight, ad),
            armLow: createEdges(aw + 0.002, limbH, ad + 0.002),
            leg: createEdges(4, limbH, 4),
            legLow: createEdges(4.002, limbH, 4.002),
            rightLegLow: createEdges(4.003, limbH, 4.003)
        };
    }, [armConfig.armWidth, armConfig.armDepth, isCute, armSegmentHeight]);

    useEffect(() => () => bodyGeometry.dispose(), [bodyGeometry]);
    useEffect(() => () => bodyOverlayGeometry.dispose(), [bodyOverlayGeometry]);
    useEffect(() => {
        return () => {
            if (coreEdgeGeometries) {
                Object.values(coreEdgeGeometries).forEach(g => g.dispose());
            }
        };
    }, [coreEdgeGeometries]);

    const charData = {
        armWidth: armConfig.armWidth,
        armDepth: armConfig.armDepth,
        armPositionX: armConfig.armPositionX,
        uvMaps,
        mats,
        voxels
    };

    // 4. 清理资源，防止内存泄漏和 WebGL Context Lost
    useEffect(() => {
        return () => {
            if (mats) {
                Object.values(mats).forEach((matList) => {
                    matList.forEach((m: THREE.Material & { map?: THREE.Texture | null }) => {
                        if (m.map) m.map.dispose();
                        m.dispose();
                    });
                });
            }
        };
    }, [mats]);

    useEffect(() => {
        return () => {
            if (voxels) {
                Object.values(voxels).forEach((group: THREE.Group) => {
                    group.traverse((obj) => {
                        if (obj instanceof THREE.Mesh) {
                            obj.geometry.dispose();
                            if (Array.isArray(obj.material)) {
                                obj.material.forEach((m: THREE.Material & { map?: THREE.Texture | null }) => {
                                    if (m.map) m.map.dispose();
                                    m.dispose();
                                });
                            } else {
                                if (obj.material.map) obj.material.map.dispose();
                                obj.material.dispose();
                            }
                        } else if (obj instanceof THREE.LineSegments) {
                            obj.geometry.dispose();
                            const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
                            materials.forEach(material => material.dispose());
                        }
                    });
                });
            }
        };
    }, [voxels]);

    // 5. 监听 updateTrigger 更新材质纹理 (用于 Plane 模式流畅更新)
    useEffect(() => {
        if (!mats) return;

        Object.values(mats).forEach((matList) => {
            matList.forEach((m: THREE.Material & { map?: THREE.Texture | null }) => {
                if (m.map) {
                    m.map.needsUpdate = true;
                }
            });
        });
    }, [updateTrigger, mats]);

    const cuteConfig = useMemo(() => {
        if (!isCute) {
            return {
                bodyPosY: 10,
                bodyScale: [1, 1, 1] as [number, number, number],
                headPosY: 6,
                headScale: [1, 1, 1] as [number, number, number],
                armScale: [1, 1, 1] as [number, number, number],
                legScale: [1, 1, 1] as [number, number, number],
                shoulderPosY: 6 - STANDARD_SHOULDER_PIVOT_OFFSET,
                shoulderPivotOffset: STANDARD_SHOULDER_PIVOT_OFFSET,
                shoulderPosX: armConfig.armPositionX,
                hipPosY: -6,
                hipPosX: 2,
            };
        }
        const cuteLimbScale = CUTE_LIMB_SCALE;
        const shoulderHalfWidth = CUTE_BODY_WIDTH * (1 - CUTE_BODY_TAPER) * cuteLimbScale / 2;
        const armHalfWidth = armConfig.armWidth * cuteLimbScale / 2;
        return {
            bodyPosY: 8.5,
            bodyScale: [cuteLimbScale, cuteLimbScale, 1] as [number, number, number],
            headPosY: 3.4,
            headScale: [1, 1, 1] as [number, number, number],
            // Uniform joint scaling keeps the slim forearm square as the elbow rotates.
            armScale: [cuteLimbScale, cuteLimbScale, slimDanceArms ? cuteLimbScale : 1] as [number, number, number],
            legScale: [cuteLimbScale, cuteLimbScale, 1] as [number, number, number],
            shoulderPosY: CUTE_BODY_HEIGHT * cuteLimbScale / 2,
            shoulderPivotOffset: 0,
            // Account for the rotated arm's width so its inner side follows the torso.
            shoulderPosX: shoulderHalfWidth + armHalfWidth / Math.cos(CUTE_ARM_TILT),
            hipPosY: -3.4,
            hipPosX: 1.7,
        };
    }, [isCute, armConfig.armPositionX, armConfig.armWidth, slimDanceArms]);

    useFrame(({ clock }) => {
        const t = clock.getElapsedTime() * 10;
        const refs = partsRefs.current;
        const setRot = (name: string, x: number, y: number, z: number = 0, order: THREE.EulerOrder = 'XYZ') => {
            if (refs[name]) {
                refs[name].rotation.set(x, y, z, order);
            }
        };

        if (action === 'idle') {
            if (isCute) {
                const breath = Math.sin(t * 0.25) * 0.1;
                const headTilt = isAlex ? Math.sin(t * 0.15) * 0.025 : 0;
                setRot('left_arm', 0, 0, CUTE_ARM_TILT);
                setRot('right_arm', 0, 0, -CUTE_ARM_TILT);
                setRot('left_low_arm', 0, 0, 0);
                setRot('right_low_arm', 0, 0, 0);
                setRot('left_leg', 0, isAlex ? 0.04 : 0, 0);
                setRot('right_leg', 0, isAlex ? -0.04 : 0, 0);
                setRot('left_low_leg', 0, 0, 0);
                setRot('right_low_leg', 0, 0, 0);
                setRot('head', 0, 0, headTilt);
                setRot('body', 0, 0, 0);
                if (refs['body']) {
                    refs['body'].position.set(0, cuteConfig.bodyPosY + breath, 0);
                }
            } else {
                setRot('left_arm', 0, 0, 0);
                setRot('right_arm', 0, 0, 0);
                setRot('left_low_arm', 0, 0, 0);
                setRot('right_low_arm', 0, 0, 0);
                setRot('left_leg', 0, 0, 0);
                setRot('right_leg', 0, 0, 0);
                setRot('left_low_leg', 0, 0, 0);
                setRot('right_low_leg', 0, 0, 0);
                setRot('head', 0, 0, 0);
                setRot('body', 0, 0, 0);
                if (refs['body']) {
                    refs['body'].position.set(0, cuteConfig.bodyPosY, 0);
                }
            }
            if (characterRef.current) {
                characterRef.current.position.set(0, 0, 0);
                characterRef.current.rotation.set(0, 0, 0);
            }
        } else if (action === 'walk' || action === 'walking') {
            if (isCute) {
                const swing = Math.sin(t * 0.5) * 0.5;
                const roll = Math.sin(t * 0.5) * (isAlex ? 0.06 : 0.03);
                const bob = Math.abs(Math.sin(t * 0.5)) * 0.2;
                // Swing around the tilted arm's local X axis to preserve its front-view slope.
                setRot('left_arm', -swing, 0, CUTE_ARM_TILT, 'ZYX');
                setRot('right_arm', swing, 0, -CUTE_ARM_TILT, 'ZYX');
                setRot('left_low_arm', 0, 0, 0);
                setRot('right_low_arm', 0, 0, 0);
                setRot('left_leg', swing, isAlex ? 0.04 : 0, 0);
                setRot('right_leg', -swing, isAlex ? -0.04 : 0, 0);
                setRot('left_low_leg', 0, 0, 0);
                setRot('right_low_leg', 0, 0, 0);
                setRot('head', 0, 0, -roll * 0.5);
                setRot('body', 0, 0, roll);
                if (refs['body']) {
                    refs['body'].position.set(0, cuteConfig.bodyPosY + bob, 0);
                }
            } else {
                const pose = computeStandardWalkPose(t * 0.5, isAlex, cuteConfig.bodyPosY);
                setRot('left_arm', ...pose.leftArmRot);
                setRot('right_arm', ...pose.rightArmRot);
                setRot('left_low_arm', 0, 0, 0);
                setRot('right_low_arm', 0, 0, 0);
                setRot('left_leg', ...pose.leftLegRot);
                setRot('right_leg', ...pose.rightLegRot);
                setRot('left_low_leg', 0, 0, 0);
                setRot('right_low_leg', 0, 0, 0);
                setRot('head', ...pose.headRot);
                setRot('body', ...pose.bodyRot);
                if (refs['body']) {
                    refs['body'].position.set(0, pose.bodyPosY, 0);
                }
            }
            if (characterRef.current) {
                characterRef.current.position.y = 0;
                characterRef.current.rotation.x = 0;
            }
        } else if (action === 'dance') {
            // FBX animation driven by DanceController
        }
    });

    return (
        <group ref={characterRef} onPointerLeave={onHoverEnd}>
            <Suspense fallback={null}>
                <DanceController action={action} partsRefs={partsRefs} fbxUrl={fbxUrl} />
            </Suspense>
            {/* Body */}
            <group ref={setPartRef('body')} position={[0, cuteConfig.bodyPosY, 0]}>
                <group visible={visibleParts.body !== false} scale={cuteConfig.bodyScale}>
                    <mesh castShadow={litMaterials} receiveShadow={litMaterials} geometry={bodyGeometry} material={charData.mats.body} {...pointerHandlers('body', false)}>
                        {showEdges && (
                            <lineSegments geometry={coreEdgeGeometries.body}>
                                <lineBasicMaterial color="white" polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
                            </lineSegments>
                        )}
                    </mesh>
                    {mode === 'voxel' || mode === 'cute' ? (
                        <primitive object={charData.voxels!.body} visible={showOverlay} {...pointerHandlers('body', true)} />
                    ) : (
                        <mesh castShadow={litMaterials} receiveShadow={litMaterials} geometry={bodyOverlayGeometry} material={charData.mats.bodyOverlay} visible={showOverlay} {...pointerHandlers('body', true)} />
                    )}
                </group>

                {/* Head */}
                <group ref={setPartRef('head')} position={[0, cuteConfig.headPosY, 0]} scale={cuteConfig.headScale} visible={visibleParts.head !== false}>
                    <group position={[0, 4, 0]}>
                        <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.head} {...pointerHandlers('head', false)}>
                            <boxGeometry args={[8, 8, 8]} />
                            {showEdges && (
                                <lineSegments geometry={coreEdgeGeometries.head}>
                                    <lineBasicMaterial color="white" polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
                                </lineSegments>
                            )}
                        </mesh>
                        {mode === 'voxel' || mode === 'cute' ? (
                            <primitive object={charData.voxels!.head} visible={showOverlay} {...pointerHandlers('head', true)} />
                        ) : (
                            <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.headOverlay} visible={showOverlay} {...pointerHandlers('head', true)}>
                                <boxGeometry args={[9, 9, 9]} />
                            </mesh>
                        )}
                    </group>
                </group>

                {/* Left Arm & Left Lower Arm */}
                <group ref={setPartRef('left_arm')} position={[cuteConfig.shoulderPosX, cuteConfig.shoulderPosY, 0]} scale={cuteConfig.armScale} visible={visibleParts.leftArm !== false}>
                    <group position={[0, cuteConfig.shoulderPivotOffset - armSegmentHeight / 2, 0]}>
                        <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.leftArm} {...pointerHandlers('leftArm', false)}>
                            <boxGeometry args={[charData.armWidth, armSegmentHeight, charData.armDepth]} />
                            {showEdges && (
                                <lineSegments geometry={coreEdgeGeometries.arm}>
                                    <lineBasicMaterial color="white" polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
                                </lineSegments>
                            )}
                        </mesh>
                        {mode === 'voxel' || mode === 'cute' ? (
                            <primitive object={charData.voxels!.leftArm} visible={showOverlay} {...pointerHandlers('leftArm', true)} />
                        ) : (
                            <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.leftArmOverlay} visible={showOverlay} {...pointerHandlers('leftArm', true)}><boxGeometry args={[charData.armWidth + 0.5, armSegmentHeight + 0.5, charData.armDepth + 0.5]} /></mesh>
                        )}
                    </group>
                    {!useUnifiedArms && (
                        <group ref={setPartRef('left_low_arm')} position={[0, isCute ? -4 : cuteConfig.shoulderPivotOffset - 6, 0]}>
                            <group position={[0, isCute ? -1.95 : -2.95, 0]}>
                                <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.leftArmLow} {...pointerHandlers('leftArmLow', false)}>
                                    <boxGeometry args={[charData.armWidth + 0.002, isCute ? 4 : 6, charData.armDepth + 0.002]} />
                                    {showEdges && (
                                        <lineSegments geometry={coreEdgeGeometries.armLow}>
                                            <lineBasicMaterial color="white" polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
                                        </lineSegments>
                                    )}
                                </mesh>
                                {mode === 'voxel' || mode === 'cute' ? (
                                    <primitive object={charData.voxels!.leftArmLow} visible={showOverlay} {...pointerHandlers('leftArmLow', true)} />
                                ) : (
                                    <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.leftArmLowOverlay} visible={showOverlay} {...pointerHandlers('leftArmLow', true)}><boxGeometry args={[charData.armWidth + 0.502, (isCute ? 4 : 6) + 0.502, charData.armDepth + 0.502]} /></mesh>
                                )}
                            </group>
                        </group>
                    )}
                </group>

                {/* Right Arm & Right Lower Arm */}
                <group ref={setPartRef('right_arm')} position={[-cuteConfig.shoulderPosX, cuteConfig.shoulderPosY, 0]} scale={cuteConfig.armScale} visible={visibleParts.rightArm !== false}>
                    <group position={[0, cuteConfig.shoulderPivotOffset - armSegmentHeight / 2, 0]}>
                        <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.rightArm} {...pointerHandlers('rightArm', false)}>
                            <boxGeometry args={[charData.armWidth, armSegmentHeight, charData.armDepth]} />
                            {showEdges && (
                                <lineSegments geometry={coreEdgeGeometries.arm}>
                                    <lineBasicMaterial color="white" polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
                                </lineSegments>
                            )}
                        </mesh>
                        {mode === 'voxel' || mode === 'cute' ? (
                            <primitive object={charData.voxels!.rightArm} visible={showOverlay} {...pointerHandlers('rightArm', true)} />
                        ) : (
                            <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.rightArmOverlay} visible={showOverlay} {...pointerHandlers('rightArm', true)}><boxGeometry args={[charData.armWidth + 0.5, armSegmentHeight + 0.5, charData.armDepth + 0.5]} /></mesh>
                        )}
                    </group>
                    {!useUnifiedArms && (
                        <group ref={setPartRef('right_low_arm')} position={[0, isCute ? -4 : cuteConfig.shoulderPivotOffset - 6, 0]}>
                            <group position={[0, isCute ? -1.95 : -2.95, 0]}>
                                <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.rightArmLow} {...pointerHandlers('rightArmLow', false)}>
                                    <boxGeometry args={[charData.armWidth + 0.002, isCute ? 4 : 6, charData.armDepth + 0.002]} />
                                    {showEdges && (
                                        <lineSegments geometry={coreEdgeGeometries.armLow}>
                                            <lineBasicMaterial color="white" polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
                                        </lineSegments>
                                    )}
                                </mesh>
                                {mode === 'voxel' || mode === 'cute' ? (
                                    <primitive object={charData.voxels!.rightArmLow} visible={showOverlay} {...pointerHandlers('rightArmLow', true)} />
                                ) : (
                                    <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.rightArmLowOverlay} visible={showOverlay} {...pointerHandlers('rightArmLow', true)}><boxGeometry args={[charData.armWidth + 0.502, (isCute ? 4 : 6) + 0.502, charData.armDepth + 0.502]} /></mesh>
                                )}
                            </group>
                        </group>
                    )}
                </group>

                {/* Left Leg & Left Lower Leg */}
                <group ref={setPartRef('left_leg')} position={[cuteConfig.hipPosX, cuteConfig.hipPosY, 0]} scale={cuteConfig.legScale} visible={visibleParts.leftLeg !== false}>
                    <group position={[0, isCute ? -2 : -3, 0]}>
                        <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.leftLeg} {...pointerHandlers('leftLeg', false)}>
                            <boxGeometry args={[4, isCute ? 4 : 6, 4]} />
                            {showEdges && (
                                <lineSegments geometry={coreEdgeGeometries.leg}>
                                    <lineBasicMaterial color="white" polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
                                </lineSegments>
                            )}
                        </mesh>
                        {mode === 'voxel' || mode === 'cute' ? (
                            <primitive object={charData.voxels!.leftLeg} visible={showOverlay} {...pointerHandlers('leftLeg', true)} />
                        ) : (
                            <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.leftLegOverlay} visible={showOverlay} {...pointerHandlers('leftLeg', true)}><boxGeometry args={[4.5, (isCute ? 4 : 6) + 0.5, 4.5]} /></mesh>
                        )}
                    </group>
                    <group ref={setPartRef('left_low_leg')} position={[0, isCute ? -4 : -6, 0]}>
                        <group position={[0, isCute ? -1.95 : -2.95, 0]}>
                            <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.leftLegLow} {...pointerHandlers('leftLegLow', false)}>
                                <boxGeometry args={[4.002, isCute ? 4 : 6, 4.002]} />
                                {showEdges && (
                                    <lineSegments geometry={coreEdgeGeometries.legLow}>
                                        <lineBasicMaterial color="white" polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
                                    </lineSegments>
                                )}
                            </mesh>
                            {mode === 'voxel' || mode === 'cute' ? (
                                <primitive object={charData.voxels!.leftLegLow} visible={showOverlay} {...pointerHandlers('leftLegLow', true)} />
                            ) : (
                                <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.leftLegLowOverlay} visible={showOverlay} {...pointerHandlers('leftLegLow', true)}><boxGeometry args={[4.502, (isCute ? 4 : 6) + 0.502, 4.502]} /></mesh>
                            )}
                        </group>
                    </group>
                </group>

                {/* Right Leg & Right Lower Leg */}
                <group ref={setPartRef('right_leg')} position={[-cuteConfig.hipPosX, cuteConfig.hipPosY, 0]} scale={cuteConfig.legScale} visible={visibleParts.rightLeg !== false}>
                    <group position={[0, isCute ? -2 : -3, 0]}>
                        <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.rightLeg} {...pointerHandlers('rightLeg', false)}>
                            <boxGeometry args={[4, isCute ? 4 : 6, 4]} />
                            {showEdges && (
                                <lineSegments geometry={coreEdgeGeometries.leg}>
                                    <lineBasicMaterial color="white" polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
                                </lineSegments>
                            )}
                        </mesh>
                        {mode === 'voxel' || mode === 'cute' ? (
                            <primitive object={charData.voxels!.rightLeg} visible={showOverlay} {...pointerHandlers('rightLeg', true)} />
                        ) : (
                            <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.rightLegOverlay} visible={showOverlay} {...pointerHandlers('rightLeg', true)}><boxGeometry args={[4.5, (isCute ? 4 : 6) + 0.5, 4.5]} /></mesh>
                        )}
                    </group>
                    <group ref={setPartRef('right_low_leg')} position={[0, isCute ? -4 : -6, 0]}>
                        <group position={[0, isCute ? -1.95 : -2.95, 0]}>
                            <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.rightLegLow} {...pointerHandlers('rightLegLow', false)}>
                                <boxGeometry args={[4.003, isCute ? 4 : 6, 4.003]} />
                                {showEdges && (
                                    <lineSegments geometry={coreEdgeGeometries.rightLegLow}>
                                        <lineBasicMaterial color="white" polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
                                    </lineSegments>
                                )}
                            </mesh>
                            {mode === 'voxel' || mode === 'cute' ? (
                                <primitive object={charData.voxels!.rightLegLow} visible={showOverlay} {...pointerHandlers('rightLegLow', true)} />
                            ) : (
                                <mesh castShadow={litMaterials} receiveShadow={litMaterials} material={charData.mats.rightLegLowOverlay} visible={showOverlay} {...pointerHandlers('rightLegLow', true)}><boxGeometry args={[4.502, (isCute ? 4 : 6) + 0.502, 4.502]} /></mesh>
                            )}
                        </group>
                    </group>
                </group>
            </group>
        </group>
    );
}

export function MC({ textureUrl, texture, mode = 'voxel', action = 'idle', visibleParts = {}, showOverlay = true, updateTrigger = 0, showEdges = false, litMaterials = false, unifiedArms = false, onPaint, onPaintEnd, onHover, onHoverEnd, onPick, onPickHover, flatLighting = false }: { textureUrl?: string, texture?: THREE.Texture, mode?: 'voxel' | 'plane' | 'cute', action?: 'idle' | 'walk' | 'walking' | 'dance', visibleParts?: VisibleParts, showOverlay?: boolean, updateTrigger?: number, showEdges?: boolean, litMaterials?: boolean, unifiedArms?: boolean, onPaint?: (x: number, y: number) => void, onPaintEnd?: () => void, onHover?: (x: number, y: number) => void, onHoverEnd?: () => void, onPick?: (x: number, y: number, isOverlay: boolean) => void, onPickHover?: (x: number, y: number, isOverlay: boolean) => void, flatLighting?: boolean }) {
    const isPaintingRef = useRef(false);
    const controlsRef = useRef<OrbitControlsInstance>(null);
    const handleCanvasCreated = useCanvasContextHandlers();

    useEffect(() => {
        const handleMouseUp = () => {
            if (isPaintingRef.current) {
                if (controlsRef.current) controlsRef.current.enabled = true;
                isPaintingRef.current = false;
                onPaintEnd?.();
            }
        };
        window.addEventListener('mouseup', handleMouseUp);
        return () => window.removeEventListener('mouseup', handleMouseUp);
    }, [onPaintEnd]);

    return (
        <Canvas
            camera={{ position: [25, 25, 25], fov: 50 }}
            shadows={flatLighting ? false : 'percentage'}
            flat={flatLighting}
            dpr={[1, 1.5]}
            onCreated={handleCanvasCreated}
        >
            {!flatLighting && (litMaterials ? <EditorLighting /> : (
                <>
                    <ambientLight intensity={0.5} />
                    <pointLight position={[10, 10, 10]} />
                </>
            ))}
            <Suspense fallback={null}>
                <Stage
                    key={`${mode}`}
                    environment={null}
                    intensity={flatLighting || litMaterials ? 0 : 0.6}
                    shadows={flatLighting ? false : { type: 'contact', opacity: 0.6, blur: 1.5, resolution: 256, smooth: false, frames: Infinity }}
                    adjustCamera={false}
                >
                    <MinecraftCharacter
                        textureUrl={textureUrl}
                        texture={texture}
                        mode={mode}
                        action={action}
                        visibleParts={visibleParts}
                        showOverlay={showOverlay}
                        updateTrigger={updateTrigger}
                        showEdges={showEdges}
                        litMaterials={litMaterials}
                        unifiedArms={unifiedArms}
                        onPaint={onPaint ? (x, y) => {
                            if (!isPaintingRef.current) {
                                isPaintingRef.current = true;
                                if (controlsRef.current) controlsRef.current.enabled = false;
                            }
                            onPaint?.(x, y);
                        } : undefined}
                        onHover={onHover}
                        onHoverEnd={onHoverEnd}
                        onPick={onPick}
                        onPickHover={onPickHover}
                    />
                </Stage>
            </Suspense>
            <mesh onPointerMove={() => onHoverEnd?.()}>
                <sphereGeometry args={[200, 32, 32]} />
                <meshBasicMaterial side={THREE.BackSide} transparent opacity={0} depthWrite={false} />
            </mesh>
            <OrbitControls ref={controlsRef} makeDefault target={[0, 0, 0]} />
        </Canvas>
    );
}
