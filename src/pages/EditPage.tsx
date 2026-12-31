import { SkinLicenseNotice } from '../components/SkinLicenseNotice'
import { ConfirmModal } from '../components/ConfirmModal'
import { useEditorPalette } from './edit/useEditorPalette'
import { useSaveLicensePreview } from './edit/useSaveLicensePreview'
import { PageContainer } from '../components/PageContainer';
import { Icon } from '@iconify/react'
import { useState, useEffect, useRef, useMemo, useCallback, type ChangeEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { type LangData } from '../constants/lang'
import { MC } from '../components/MC'
import { SkinPreviewStars } from '../components/SkinPreviewStars'
import { Skin2D, isSlim, convertSkinLayout } from '../components/utils'
import * as THREE from 'three'
import { showError } from '../utils/alert'
import { apiFetch, apiResponseJson } from '../utils/api'
import { track } from '../utils/analytics'
import { useEditorAnalytics } from './edit/useEditorAnalytics'
import { extractApiErrorMessage } from '../utils/apiError'
import { drawNormalizedSkinToCanvas } from '../utils/skin64'
import { useAuthSession } from '../hooks/useAuthSession'
import { analyzeBodyOuterSymmetry, type SymmetryScope } from '../utils/skinSymmetry'
import { SymmetryFixModal } from './edit/SymmetryFixModal'
import { SaveSuccessModal } from './edit/SaveSuccessModal'
import { SkinDiffDialog } from '../components/SkinDiffDialog'
import { compareSkins, type SkinSnapshot } from '../utils/skinDiff'

function isOverlayPixel(x: number, y: number): boolean {
    return (
        (x >= 32 && x < 64 && y >= 0 && y < 16) || // Head overlay
        ((y >= 32 && y < 48) && (
            (x >= 0 && x < 16) ||    // Right leg overlay
            (x >= 16 && x < 40) ||   // Torso overlay
            (x >= 40 && x < 56)      // Right arm overlay
        )) ||
        ((y >= 48 && y < 64) && (
            (x >= 0 && x < 16) ||    // Left leg overlay
            (x >= 48 && x < 64)      // Left arm overlay
        ))
    );
}

interface KMeansResult {
    imageData: ImageData;
    palette: string[];
}

function runKMeansQuantization(imageData: ImageData, k: number): KMeansResult {
    const data = imageData.data;
    const width = imageData.width;
    const height = imageData.height;

    const colorMap = new Map<string, number[]>();

    for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];

        if (a > 0) {
            const key = `${r},${g},${b}`;
            if (!colorMap.has(key)) {
                colorMap.set(key, []);
            }
            colorMap.get(key)!.push(i);
        }
    }

    const uniqueColors: { r: number; g: number; b: number; weight: number; indices: number[] }[] = [];
    colorMap.forEach((indices, key) => {
        const [r, g, b] = key.split(',').map(Number);
        uniqueColors.push({ r, g, b, weight: indices.length, indices });
    });

    if (uniqueColors.length <= k) {
        const palette = uniqueColors.map(c => {
            const hexR = c.r.toString(16).padStart(2, '0');
            const hexG = c.g.toString(16).padStart(2, '0');
            const hexB = c.b.toString(16).padStart(2, '0');
            return `#${hexR}${hexG}${hexB}`;
        });
        return { imageData, palette };
    }

    const centroids: { r: number; g: number; b: number }[] = [];
    const step = uniqueColors.length / k;
    for (let i = 0; i < k; i++) {
        const index = Math.min(Math.floor(i * step), uniqueColors.length - 1);
        centroids.push({ r: uniqueColors[index].r, g: uniqueColors[index].g, b: uniqueColors[index].b });
    }

    const maxIterations = 15;
    const assignments = new Array(uniqueColors.length).fill(-1);

    for (let iter = 0; iter < maxIterations; iter++) {
        let changed = false;

        for (let i = 0; i < uniqueColors.length; i++) {
            const color = uniqueColors[i];
            let minDist = Infinity;
            let bestIndex = 0;

            for (let j = 0; j < centroids.length; j++) {
                const c = centroids[j];
                const dist = (color.r - c.r) ** 2 + (color.g - c.g) ** 2 + (color.b - c.b) ** 2;
                if (dist < minDist) {
                    minDist = dist;
                    bestIndex = j;
                }
            }

            if (assignments[i] !== bestIndex) {
                assignments[i] = bestIndex;
                changed = true;
            }
        }

        if (!changed) break;

        const sumR = new Array(centroids.length).fill(0);
        const sumG = new Array(centroids.length).fill(0);
        const sumB = new Array(centroids.length).fill(0);
        const counts = new Array(centroids.length).fill(0);

        for (let i = 0; i < uniqueColors.length; i++) {
            const color = uniqueColors[i];
            const clusterIndex = assignments[i];
            sumR[clusterIndex] += color.r * color.weight;
            sumG[clusterIndex] += color.g * color.weight;
            sumB[clusterIndex] += color.b * color.weight;
            counts[clusterIndex] += color.weight;
        }

        for (let j = 0; j < centroids.length; j++) {
            if (counts[j] > 0) {
                centroids[j] = {
                    r: Math.round(sumR[j] / counts[j]),
                    g: Math.round(sumG[j] / counts[j]),
                    b: Math.round(sumB[j] / counts[j])
                };
            }
        }
    }

    const outputImageData = new ImageData(new Uint8ClampedArray(data), width, height);
    const activeCentroids = new Set<number>();

    for (let i = 0; i < uniqueColors.length; i++) {
        const color = uniqueColors[i];
        const clusterIndex = assignments[i];
        const centroid = centroids[clusterIndex];
        activeCentroids.add(clusterIndex);
        for (const idx of color.indices) {
            outputImageData.data[idx] = centroid.r;
            outputImageData.data[idx + 1] = centroid.g;
            outputImageData.data[idx + 2] = centroid.b;
        }
    }

    const palette: string[] = [];
    activeCentroids.forEach(idx => {
        const c = centroids[idx];
        const hexR = c.r.toString(16).padStart(2, '0');
        const hexG = c.g.toString(16).padStart(2, '0');
        const hexB = c.b.toString(16).padStart(2, '0');
        palette.push(`#${hexR}${hexG}${hexB}`);
    });

    return { imageData: outputImageData, palette };
}

function getUniqueColors(imageData: ImageData): string[] {
    const data = imageData.data;
    const colors = new Set<string>();
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 0) {
            const r = data[i].toString(16).padStart(2, '0');
            const g = data[i + 1].toString(16).padStart(2, '0');
            const b = data[i + 2].toString(16).padStart(2, '0');
            colors.add(`#${r}${g}${b}`);
        }
    }
    return Array.from(colors);
}


interface EditPageProps {
    current: LangData
}

const emptyActionClass = 'flex items-center justify-center gap-2 px-6 py-3 text-white font-pixel-hans text-xs no-underline cursor-pointer transition-colors shadow-lg border border-black active:translate-y-px'

export function EditPage({ current }: EditPageProps) {
    const location = useLocation();
    const navigate = useNavigate();
    const passedTextureUrl = location.state?.textureUrl;
    const editorStats = useEditorAnalytics(passedTextureUrl);
    const openSymmetryFixOnLoad = location.state?.openSymmetryFix === true;
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [ctx, setCtx] = useState<CanvasRenderingContext2D | null>(null);
    const [texture, setTexture] = useState<THREE.CanvasTexture | null>(null);
    const [updateTrigger, setUpdateTrigger] = useState(0);
    const [basedOnSkinRenderUrl, setBasedOnSkinRenderUrl] = useState<string | null>(null);
    const [parentSkinId, setParentSkinId] = useState<string | null>(location.state?.passedLogId || null);
    const [isParentPrivate, setIsParentPrivate] = useState(location.state?.isPublic === false);
    const [skinName, setSkinName] = useState(() => typeof location.state?.name === 'string' ? location.state.name.slice(0, 100) : '');


    // Undo/Redo state
    const [history, setHistory] = useState<{ list: { data: ImageData, modelType: 'steve' | 'alex', hsb: { h: number, s: number, b: number, c: number }, kmeansK: number }[], index: number }>({ list: [], index: -1 });
    // The oldest undo entry is evicted after 50 steps. Keep the comparison baseline independent.
    const [diffBase, setDiffBase] = useState<(SkinSnapshot & { saved: boolean }) | null>(null);
    const [diffPreview, setDiffPreview] = useState<SkinSnapshot | null>(null);
    const hasChangedRef = useRef(false);
    const hoverRef = useRef<{ x: number, y: number, savedData: ImageData } | null>(null);

    const [modelType, setModelType] = useState<'steve' | 'alex'>('steve');
    const { currentColor, setCurrentColor, recentColors, rememberPaintColor } = useEditorPalette();
    const [isEmptyModel, setIsEmptyModel] = useState(!passedTextureUrl);
    const [tool, setTool] = useState<'pencil' | 'eraser' | 'picker'>('pencil');
    const [pickerPreview, setPickerPreview] = useState<{ x: number; y: number; hex: string; isOverlay: boolean } | null>(null);
    const previewMode = 'plane';
    const [previewAction] = useState<'idle' | 'walk' | 'dance'>('idle');

    const [visibleParts, setVisibleParts] = useState({
        head: true,
        body: true,
        leftArm: true,
        rightArm: true,
        leftLeg: true,
        rightLeg: true
    });
    const [showOverlay, setShowOverlay] = useState(true);
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const authSession = useAuthSession();
    const [savingTarget, setSavingTarget] = useState<'public' | 'private' | null>(null);
    const [savedSuccessMode, setSavedSuccessMode] = useState<'public' | 'private' | null>(null);
    const isSavingToCreation = savingTarget !== null;
    const savingCreationRef = useRef(false);
    const textureLoadVersionRef = useRef(0);
    const loadErrorMessageRef = useRef(current.common.requestFailed);
    useEffect(() => {
        loadErrorMessageRef.current = current.common.requestFailed;
    }, [current.common.requestFailed]);
    const importRequestRef = useRef(0);
    const [pendingImport, setPendingImport] = useState<{ image: HTMLImageElement; requestId: number; name: string } | null>(null);
    const { saveLicensePreview, isProUser, parentIsPrivate, reload: reloadSaveLicense } = useSaveLicensePreview(parentSkinId);
    const sourceIsPrivate = parentIsPrivate ?? isParentPrivate;
    const [isLocalImport, setIsLocalImport] = useState(false);
    const [isAdjustPanelOpen, setIsAdjustPanelOpen] = useState(false);
    const [lightingEnabled, setLightingEnabled] = useState(true);
    const [symmetryModalState, setSymmetryModalState] = useState<{ pixels: Uint8ClampedArray; initialScope: SymmetryScope } | null>(null);
    const autoOpenedSymmetryRef = useRef<string | null>(null);
    const [hsb, setHsb] = useState({ h: 0, s: 0, b: 0, c: 0 });
    const hsbRef = useRef({ h: 0, s: 0, b: 0, c: 0 });
    const hsbDirtyRef = useRef(false);
    const originalImageDataRef = useRef<ImageData | null>(null);
    const startHsbRef = useRef({ h: 0, s: 0, b: 0, c: 0 });

    const ensureHSBSnapshot = () => {
        if (!ctx || originalImageDataRef.current) return;
        if (hoverRef.current) {
            ctx.putImageData(hoverRef.current.savedData, hoverRef.current.x, hoverRef.current.y);
            hoverRef.current = null;
        }
        originalImageDataRef.current = ctx.getImageData(0, 0, 64, 64);
        startHsbRef.current = { ...hsbRef.current };
    };

    const handleHSBStart = () => {
        ensureHSBSnapshot();
    };

    const applyHSB = (h: number, s: number, b: number, c: number) => {
        if (!ctx || !originalImageDataRef.current) return;
        const base = originalImageDataRef.current;
        const imgData = new ImageData(new Uint8ClampedArray(base.data), 64, 64);

        // Relative offset from drag start
        const dh = h - startHsbRef.current.h;
        const ds = s - startHsbRef.current.s;
        const db = b - startHsbRef.current.b;
        const dc = c - startHsbRef.current.c;

        // Compute contrast factor from relative offset dc
        // dc is in range [-100, 100], representing the change in contrast during this drag.
        const factor = (259 * (dc + 255)) / (255 * (259 - dc));

        for (let i = 0; i < imgData.data.length; i += 4) {
            const a = imgData.data[i + 3];
            if (a === 0) continue;

            const r = imgData.data[i] / 255;
            const g = imgData.data[i + 1] / 255;
            const bv = imgData.data[i + 2] / 255;

            // RGB to HSL
            const max = Math.max(r, g, bv), min = Math.min(r, g, bv);
            let hVal = 0, sVal = 0;
            const lVal = (max + min) / 2;

            if (max !== min) {
                const d = max - min;
                sVal = lVal > 0.5 ? d / (2 - max - min) : d / (max + min);
                switch (max) {
                    case r: hVal = (g - bv) / d + (g < bv ? 6 : 0); break;
                    case g: hVal = (bv - r) / d + 2; break;
                    case bv: hVal = (r - g) / d + 4; break;
                }
                hVal /= 6;
            }

            // Apply relative offsets
            let adjustedH = (hVal + (dh / 360)) % 1;
            if (adjustedH < 0) adjustedH += 1;

            const adjustedS = Math.max(0, Math.min(1, sVal + (ds / 100)));
            const adjustedL = Math.max(0, Math.min(1, lVal + (db / 100)));

            // HSL to RGB
            let nr, ng, nb;
            if (adjustedS === 0) {
                nr = ng = nb = adjustedL; // achromatic
            } else {
                const hue2rgb = (p: number, q: number, t: number) => {
                    if (t < 0) t += 1;
                    if (t > 1) t -= 1;
                    if (t < 1 / 6) return p + (q - p) * 6 * t;
                    if (t < 1 / 2) return q;
                    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
                    return p;
                };

                const q = adjustedL < 0.5 ? adjustedL * (1 + adjustedS) : adjustedL + adjustedS - adjustedL * adjustedS;
                const p = 2 * adjustedL - q;
                nr = hue2rgb(p, q, adjustedH + 1 / 3);
                ng = hue2rgb(p, q, adjustedH);
                nb = hue2rgb(p, q, adjustedH - 1 / 3);
            }

            // Apply contrast factor
            let cr = (nr - 0.5) * factor + 0.5;
            let cg = (ng - 0.5) * factor + 0.5;
            let cb = (nb - 0.5) * factor + 0.5;

            // Clamp values
            cr = Math.max(0, Math.min(1, cr));
            cg = Math.max(0, Math.min(1, cg));
            cb = Math.max(0, Math.min(1, cb));

            imgData.data[i] = Math.round(cr * 255);
            imgData.data[i + 1] = Math.round(cg * 255);
            imgData.data[i + 2] = Math.round(cb * 255);
        }

        ctx.putImageData(imgData, 0, 0);
        if (texture) {
            texture.needsUpdate = true;
            setUpdateTrigger(prev => prev + 1);
        }
    };

    const handleHSBChange = (type: 'h' | 's' | 'b' | 'c', val: number) => {
        ensureHSBSnapshot();
        const newHsb = { ...hsbRef.current, [type]: val };
        hsbRef.current = newHsb;
        setHsb(newHsb);
        hsbDirtyRef.current = true;
        applyHSB(newHsb.h, newHsb.s, newHsb.b, newHsb.c);
    };

    const handleHSBEnd = () => {
        if (!originalImageDataRef.current) return;
        if (hsbDirtyRef.current) {
            saveState(hsbRef.current);
            hsbDirtyRef.current = false;
        }
        originalImageDataRef.current = null;
    };

    const [kmeansK, setKmeansK] = useState(16);
    const kmeansKRef = useRef(16);
    const kmeansDirtyRef = useRef(false);
    const [kmeansPalette, setKmeansPalette] = useState<string[]>([]);
    const originalKMeansImageDataRef = useRef<ImageData | null>(null);

    const ensureKMeansSnapshot = () => {
        if (!ctx || originalKMeansImageDataRef.current) return;
        if (hoverRef.current) {
            ctx.putImageData(hoverRef.current.savedData, hoverRef.current.x, hoverRef.current.y);
            hoverRef.current = null;
        }
        originalKMeansImageDataRef.current = ctx.getImageData(0, 0, 64, 64);
    };

    const handleKMeansStart = () => {
        ensureKMeansSnapshot();
    };

    const applyKMeans = (k: number) => {
        if (!ctx || !originalKMeansImageDataRef.current) return;
        const res = runKMeansQuantization(originalKMeansImageDataRef.current, k);
        ctx.putImageData(res.imageData, 0, 0);
        setKmeansPalette(res.palette);
        if (texture) {
            texture.needsUpdate = true;
            setUpdateTrigger(prev => prev + 1);
        }
    };

    const handleKMeansChange = (k: number) => {
        ensureKMeansSnapshot();
        kmeansKRef.current = k;
        setKmeansK(k);
        kmeansDirtyRef.current = true;
        applyKMeans(k);
    };

    const handleKMeansEnd = () => {
        if (!originalKMeansImageDataRef.current) return;
        if (kmeansDirtyRef.current) {
            saveState(hsbRef.current, kmeansKRef.current);
            kmeansDirtyRef.current = false;
        }
        originalKMeansImageDataRef.current = null;
    };

    const commitPendingAdjustmentsRef = useRef<() => void>(() => {});
    useEffect(() => {
        commitPendingAdjustmentsRef.current = () => {
            handleHSBEnd();
            handleKMeansEnd();
        };
    });

    useEffect(() => {
        const handleGlobalPointerEnd = () => {
            commitPendingAdjustmentsRef.current();
        };
        window.addEventListener('pointerup', handleGlobalPointerEnd);
        window.addEventListener('pointercancel', handleGlobalPointerEnd);
        return () => {
            window.removeEventListener('pointerup', handleGlobalPointerEnd);
            window.removeEventListener('pointercancel', handleGlobalPointerEnd);
        };
    }, []);

    // Initialize K and palette when panel opens
    useEffect(() => {
        if (isAdjustPanelOpen && ctx) {
            const imgData = ctx.getImageData(0, 0, 64, 64);
            const initialPalette = getUniqueColors(imgData);
            setKmeansPalette(initialPalette);

            const defaultK = Math.min(48, Math.max(2, initialPalette.length));
            kmeansKRef.current = defaultK;
            setKmeansK(defaultK);
        }
    }, [isAdjustPanelOpen, ctx]);

    // Keep palette preview in sync when painting or undoing/redoing
    useEffect(() => {
        if (isAdjustPanelOpen && ctx) {
            const imgData = ctx.getImageData(0, 0, 64, 64);
            const currentPalette = getUniqueColors(imgData);
            setKmeansPalette(currentPalette);
        }
    }, [updateTrigger, ctx, isAdjustPanelOpen]);

    const handleSaveToCreation = async (isPublic: boolean) => {
        const canvas = canvasRef.current;
        if (savingCreationRef.current || !authSession || !canvas || !ctx || !isSaveLicenseReady || (isPublic ? sourceIsPrivate : !isProUser)) return;

        handleHoverEnd();
        // Match the exact frame sent to toBlob, even if the user keeps editing during upload.
        const submitted = { pixels: ctx.getImageData(0, 0, 64, 64).data, slim: modelType === 'alex', saved: true };
        const loadVersion = textureLoadVersionRef.current;
        savingCreationRef.current = true;
        setSavingTarget(isPublic ? 'public' : 'private');
        canvas.toBlob(async (blob) => {
            if (!blob) {
                savingCreationRef.current = false;
                setSavingTarget(null);
                return;
            }
            const formData = new FormData();
            formData.append('file', blob, 'skin.png');
            if (skinName.trim()) formData.append('name', skinName.trim());
            formData.append('mode', isLocalImport ? 'human_upload' : 'human_edit');
            if (parentSkinId) {
                formData.append('parent', parentSkinId);
            } else {
                formData.append('license_consent', 'true');
            }
            formData.append('public_license_consent', String(isPublic));

            const targetCol = isPublic ? 'creations_public' : 'creations_private';
            try {
                const res = await apiFetch(`/api/collections/${targetCol}/upload`, {
                    method: 'POST',
                    skipGlobalError: true,
                    body: formData
                });
                if (res.ok) {
                    if (loadVersion !== textureLoadVersionRef.current) return;
                    track('skin_editor_save', { visibility: isPublic ? 'public' : 'private' })
                    setDiffPreview(null);
                    setDiffBase(submitted);
                    setSavedSuccessMode(isPublic ? 'public' : 'private');
                    setIsDropdownOpen(false);
                } else {
                    const errData = await apiResponseJson(res).catch(() => null);
                    showError(extractApiErrorMessage(errData?.detail, isPublic ? current.edit.publishFailed : current.edit.saveFailed));
                }
            } catch (e) {
                console.error(e);
                showError(isPublic ? current.edit.publishFailed : current.edit.saveFailed);
            } finally {
                savingCreationRef.current = false;
                setSavingTarget(null);
            }
        }, 'image/png');
    };

    const togglePart = (part: keyof typeof visibleParts) => {
        setVisibleParts(prev => ({ ...prev, [part]: !prev[part] }));
    };

    // Dispose CanvasTexture whenever it is replaced or when EditPage unmounts
    useEffect(() => {
        return () => {
            texture?.dispose();
        };
    }, [texture]);

    // Initial setup
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        let cancelled = false;
        const loadVersion = ++textureLoadVersionRef.current;
        setDiffBase(null);
        setDiffPreview(null);
        hoverRef.current = null;

        canvas.width = 64;
        canvas.height = 64;
        const c = canvas.getContext('2d', { willReadFrequently: true });
        if (!c) return;

        if (!passedTextureUrl) {
            c.clearRect(0, 0, 64, 64);
            setCtx(c);
            setIsEmptyModel(true);
            setModelType('steve');
            const resetHsb = { h: 0, s: 0, b: 0, c: 0 };
            hsbRef.current = resetHsb;
            setHsb(resetHsb);
            hsbDirtyRef.current = false;
            originalImageDataRef.current = null;
            kmeansDirtyRef.current = false;
            originalKMeansImageDataRef.current = null;
            const initialData = c.getImageData(0, 0, 64, 64);
            const initialK = Math.min(48, Math.max(2, getUniqueColors(initialData).length));
            kmeansKRef.current = initialK;
            setHistory({ list: [{ data: initialData, modelType: 'steve', hsb: resetHsb, kmeansK: initialK }], index: 0 });
            const tex = new THREE.CanvasTexture(canvas);
            tex.magFilter = THREE.NearestFilter;
            tex.minFilter = THREE.NearestFilter;
            tex.colorSpace = THREE.SRGBColorSpace;
            setTexture(tex);
            return;
        }

        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
            if (cancelled || loadVersion !== textureLoadVersionRef.current) return;
            setIsEmptyModel(false);
            drawNormalizedSkinToCanvas(c, img, 64);
            setCtx(c);
            const importedType = isSlim(canvas) ? 'alex' : 'steve';
            setModelType(importedType);

            const resetHsb = { h: 0, s: 0, b: 0, c: 0 };
            hsbRef.current = resetHsb;
            setHsb(resetHsb);
            hsbDirtyRef.current = false;
            originalImageDataRef.current = null;
            kmeansDirtyRef.current = false;
            originalKMeansImageDataRef.current = null;

            // Save initial state for undo
            const initialData = c.getImageData(0, 0, 64, 64);
            setDiffBase({ pixels: initialData.data, slim: importedType === 'alex', saved: false });
            const initialK = Math.min(48, Math.max(2, getUniqueColors(initialData).length));
            kmeansKRef.current = initialK;
            setHistory({ list: [{ data: initialData, modelType: importedType, hsb: resetHsb, kmeansK: initialK }], index: 0 });

            // Create CanvasTexture
            const tex = new THREE.CanvasTexture(canvas);
            tex.magFilter = THREE.NearestFilter;
            tex.minFilter = THREE.NearestFilter;
            tex.colorSpace = THREE.SRGBColorSpace;
            setTexture(tex);
        };
        img.onerror = () => {
            if (cancelled || loadVersion !== textureLoadVersionRef.current) return;
            c.clearRect(0, 0, 64, 64);
            setCtx(c);
            setIsEmptyModel(true);
            setTexture(null);
            showError(loadErrorMessageRef.current);
        };
        img.src = passedTextureUrl;

        return () => {
            cancelled = true;
            img.onload = null;
            img.onerror = null;
        };
    }, [passedTextureUrl]);

    useEffect(() => {
        let active = true;
        setBasedOnSkinRenderUrl(null);
        if (parentSkinId && passedTextureUrl) {
            Skin2D(passedTextureUrl)
                .then(canvas => { if (active) setBasedOnSkinRenderUrl(canvas.toDataURL('image/png')); })
                .catch(e => console.error('Failed to render based on skin', e));
        }
        return () => { active = false; };
    }, [parentSkinId, passedTextureUrl]);

    const readOriginalPixelHex = (x: number, y: number): string | null => {
        if (!ctx || x < 0 || x >= 64 || y < 0 || y >= 64) return null;
        const pixel = (hoverRef.current && hoverRef.current.x === x && hoverRef.current.y === y)
            ? hoverRef.current.savedData.data
            : ctx.getImageData(x, y, 1, 1).data;
        if (pixel[3] < 128) return null;
        const r = pixel[0].toString(16).padStart(2, '0');
        const g = pixel[1].toString(16).padStart(2, '0');
        const b = pixel[2].toString(16).padStart(2, '0');
        return `#${r}${g}${b}`;
    };

    const pickPixel = (x: number, y: number) => {
        if (!ctx) return;
        if (hoverRef.current) {
            ctx.putImageData(hoverRef.current.savedData, hoverRef.current.x, hoverRef.current.y);
            hoverRef.current = null;
            if (texture) {
                texture.needsUpdate = true;
                setUpdateTrigger(prev => prev + 1);
            }
        }
        const hex = readOriginalPixelHex(x, y);
        if (!hex) return;
        setCurrentColor(hex);
        setPickerPreview(null);
        setTool('pencil');
    };

    const handlePickHover = (x: number, y: number, isOverlay: boolean) => {
        const hex = readOriginalPixelHex(x, y);
        if (!hex) {
            setPickerPreview(prev => (prev ? null : prev));
            return;
        }
        setPickerPreview(prev => (
            prev && prev.x === x && prev.y === y && prev.hex === hex && prev.isOverlay === isOverlay
                ? prev
                : { x, y, hex, isOverlay }
        ));
    };

    const paintPixel = (x: number, y: number) => {
        if (!ctx) return;
        if (x >= 0 && x < 64 && y >= 0 && y < 64) {
            ctx.imageSmoothingEnabled = false;

            // Restore hover preview pixel before actual painting
            if (hoverRef.current) {
                ctx.putImageData(hoverRef.current.savedData, hoverRef.current.x, hoverRef.current.y);
                hoverRef.current = null;
            }

            if (tool === 'picker') {
                pickPixel(x, y);
                return;
            }

            const isOverlay = isOverlayPixel(x, y);

            // When overlay is checked, pencil and eraser can ONLY act on outer layer skin (overlay)
            if (showOverlay && !isOverlay) {
                return;
            }
            // When overlay is unchecked, pencil can only act on inner layer
            if (!showOverlay && isOverlay) {
                return;
            }

            let changed = false;
            if (tool === 'pencil') {
                ctx.fillStyle = currentColor;
                ctx.fillRect(x, y, 1, 1);
                changed = true;

                rememberPaintColor();
            } else if (tool === 'eraser') {
                if (isOverlay) {
                    ctx.clearRect(x, y, 1, 1);
                    changed = true;
                } else {
                    return; // Clearing inner layer pixels is forbidden
                }
            }

            if (changed) {
                hasChangedRef.current = true;
                setIsEmptyModel(false);
                if (texture) {
                    texture.needsUpdate = true;
                    setUpdateTrigger(prev => prev + 1);
                }
            }
        }
    };

    const saveState = (currentHsb = hsbRef.current, currentK = kmeansKRef.current, layout = modelType) => {
        if (!ctx) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const imageData = ctx.getImageData(0, 0, 64, 64);
        editorStats.record('change')
        setHistory(prev => {
            const newList = prev.list.slice(0, prev.index + 1);
            newList.push({ data: imageData, modelType: layout, hsb: { ...currentHsb }, kmeansK: currentK });
            const maxHistory = 50;
            if (newList.length > maxHistory) {
                newList.shift();
            }
            return {
                list: newList,
                index: newList.length - 1
            };
        });
    };

    const undo = () => {
        if (history.index <= 0 || !ctx) return;
        restoreState(history.index - 1);
        editorStats.record('undo')
    };

    const redo = () => {
        if (history.index >= history.list.length - 1) return;
        restoreState(history.index + 1);
    };

    const restoreState = (index: number) => {
        if (!ctx || index < 0 || index >= history.list.length) return;
        const item = history.list[index];
        hoverRef.current = null;
        ctx.putImageData(item.data, 0, 0);
        setModelType(item.modelType);
        setHistory(prev => ({ ...prev, index }));

        // Restore HSB sliders from history
        const restoredHsb = { ...item.hsb };
        hsbRef.current = restoredHsb;
        setHsb(restoredHsb);
        hsbDirtyRef.current = false;
        originalImageDataRef.current = null;

        // Restore KMeans K value from history
        if (item.kmeansK !== undefined) {
            kmeansKRef.current = item.kmeansK;
            setKmeansK(item.kmeansK);
        }
        kmeansDirtyRef.current = false;
        originalKMeansImageDataRef.current = null;

        if (texture) {
            texture.needsUpdate = true;
            setUpdateTrigger(prev => prev + 1);
        }
    };


    const handlePaintEnd = () => {
        if (hasChangedRef.current) {
            saveState();
            hasChangedRef.current = false;
        }
    }

    const handleHover = (x: number, y: number) => {
        if (!ctx || tool === 'picker') return;
        if (x < 0 || x >= 64 || y < 0 || y >= 64) return;

        // Skip if same pixel
        if (hoverRef.current && hoverRef.current.x === x && hoverRef.current.y === y) return;

        // Restore previous hover pixel
        if (hoverRef.current) {
            ctx.putImageData(hoverRef.current.savedData, hoverRef.current.x, hoverRef.current.y);
            hoverRef.current = null;
        }

        const isOverlay = isOverlayPixel(x, y);

        // When overlay is checked, pencil and eraser can ONLY act on outer layer skin (overlay)
        if (showOverlay && !isOverlay) {
            if (texture) {
                texture.needsUpdate = true;
                setUpdateTrigger(prev => prev + 1);
            }
            return;
        }
        if (!showOverlay && isOverlay) {
            if (texture) {
                texture.needsUpdate = true;
                setUpdateTrigger(prev => prev + 1);
            }
            return;
        }

        if (tool === 'eraser' && !isOverlay) {
            if (texture) {
                texture.needsUpdate = true;
                setUpdateTrigger(prev => prev + 1);
            }
            return;
        }

        // Save current pixel
        const savedData = ctx.getImageData(x, y, 1, 1);
        hoverRef.current = { x, y, savedData };

        // Draw preview
        if (tool === 'pencil') {
            ctx.fillStyle = currentColor;
            ctx.fillRect(x, y, 1, 1);
        } else if (tool === 'eraser') {
            ctx.clearRect(x, y, 1, 1);
        }

        // Update texture for 3D preview
        if (texture) {
            texture.needsUpdate = true;
            setUpdateTrigger(prev => prev + 1);
        }
    };

    const handleHoverEnd = () => {
        setPickerPreview(prev => (prev ? null : prev));
        if (!ctx || !hoverRef.current) return;
        ctx.putImageData(hoverRef.current.savedData, hoverRef.current.x, hoverRef.current.y);
        hoverRef.current = null;
        if (texture) {
            texture.needsUpdate = true;
            setUpdateTrigger(prev => prev + 1);
        }
    };

    const selectTool = (nextTool: 'pencil' | 'eraser' | 'picker') => {
        handleHoverEnd();
        setTool(nextTool);
    };


    const confirmImport = () => {
        if (!pendingImport || pendingImport.requestId !== importRequestRef.current || !ctx) return;
        // Invalidate any in-flight passedTextureUrl image load so it cannot clobber the local import.
        textureLoadVersionRef.current += 1;
        hoverRef.current = null;
        const img = pendingImport.image;
        drawNormalizedSkinToCanvas(ctx, img, 64);
        editorStats.finish()

        const canvas = canvasRef.current;
        if (canvas) {
            const tex = new THREE.CanvasTexture(canvas);
            tex.magFilter = THREE.NearestFilter;
            tex.minFilter = THREE.NearestFilter;
            tex.colorSpace = THREE.SRGBColorSpace;
            setTexture(tex);
        }
        setUpdateTrigger(prev => prev + 1);
        setIsEmptyModel(false);
        setParentSkinId(null);
        setIsParentPrivate(false);
        setIsLocalImport(true);
        setSkinName(pendingImport.name);
        setBasedOnSkinRenderUrl(null);
        const importedType = isSlim(canvas ?? img) ? 'alex' : 'steve';
        setModelType(importedType);
        const resetHsb = { h: 0, s: 0, b: 0, c: 0 };
        hsbRef.current = resetHsb;
        setHsb(resetHsb);
        hsbDirtyRef.current = false;
        originalImageDataRef.current = null;
        kmeansDirtyRef.current = false;
        originalKMeansImageDataRef.current = null;
        const imageData = ctx.getImageData(0, 0, 64, 64);
        setDiffBase({ pixels: imageData.data, slim: importedType === 'alex', saved: false });
        setDiffPreview(null);
        const initialK = Math.min(48, Math.max(2, getUniqueColors(imageData).length));
        kmeansKRef.current = initialK;
        setHistory({ list: [{ data: imageData, modelType: importedType, hsb: resetHsb, kmeansK: initialK }], index: 0 });
        setPendingImport(null);
    };

    const handleImport = (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        // A canceled confirmation must still allow selecting the same file again.
        e.target.value = '';
        if (!file) return;
        const requestId = ++importRequestRef.current;
        setPendingImport(null);
        setIsDropdownOpen(false);
        const reader = new FileReader();
        reader.onload = (event) => {
            if (requestId !== importRequestRef.current) return;
            const img = new Image();
            img.onload = () => {
                if (requestId !== importRequestRef.current) return;
                if (img.width !== 64 || (img.height !== 64 && img.height !== 32)) {
                    showError(current.edit.invalidDimensions);
                    return;
                }
                setPendingImport({ image: img, requestId, name: file.name.replace(/\.png$/i, '').slice(0, 100) });
            };
            img.onerror = () => {
                if (requestId === importRequestRef.current) showError(current.edit.invalidDimensions);
            };
            img.src = event.target?.result as string;
        };
        reader.readAsDataURL(file);
    };

    const convertModel = (target: 'steve' | 'alex') => {
        if (!ctx || modelType === target) return;
        const canvas = canvasRef.current;
        if (!canvas) return;

        handleHoverEnd();
        convertSkinLayout(canvas, target);

        setModelType(target);
        if (texture) {
            texture.needsUpdate = true;
            setUpdateTrigger(prev => prev + 1);
        }
        saveState(undefined, kmeansK, target);
    };

    const currentCommittedImageData = history.index >= 0 ? history.list[history.index]?.data : undefined;
    const changedPixels = useMemo(() => {
        if (!diffBase || !currentCommittedImageData) return 0;
        return compareSkins(diffBase, { pixels: currentCommittedImageData.data, slim: modelType === 'alex' }).changes.length;
    }, [diffBase, currentCommittedImageData, modelType]);

    const openDiff = () => {
        if (!ctx || !diffBase) return;
        handleHoverEnd();
        setIsDropdownOpen(false);
        setDiffPreview({ pixels: ctx.getImageData(0, 0, 64, 64).data, slim: modelType === 'alex' });
    };

    const symmetryReport = useMemo(() => {
        if (isEmptyModel || !currentCommittedImageData) return null;
        try {
            return analyzeBodyOuterSymmetry(currentCommittedImageData.data, {
                width: currentCommittedImageData.width,
                height: currentCommittedImageData.height,
                isSlim: modelType === 'alex',
            });
        } catch {
            return null;
        }
    }, [currentCommittedImageData, isEmptyModel, modelType]);

    const openSymmetryFixModal = useCallback((preferredScope?: SymmetryScope) => {
        if (!ctx || isEmptyModel) return;
        if (hoverRef.current) {
            ctx.putImageData(hoverRef.current.savedData, hoverRef.current.x, hoverRef.current.y);
            hoverRef.current = null;
            if (texture) {
                texture.needsUpdate = true;
                setUpdateTrigger(prev => prev + 1);
            }
        }
        const snapshot = new Uint8ClampedArray(ctx.getImageData(0, 0, 64, 64).data);
        const defaultScope: SymmetryScope = preferredScope
            ?? (!symmetryReport || symmetryReport.headMissingCount > 0 || symmetryReport.totalMissingCount === 0
                ? 'head'
                : 'full');
        setSymmetryModalState({ pixels: snapshot, initialScope: defaultScope });
    }, [ctx, isEmptyModel, symmetryReport, texture]);

    const closeSymmetryFixModal = useCallback(() => {
        setSymmetryModalState(null);
    }, []);

    useEffect(() => {
        if (!openSymmetryFixOnLoad || isEmptyModel || !ctx || !texture) return;
        if (autoOpenedSymmetryRef.current === location.key) return;
        autoOpenedSymmetryRef.current = location.key;
        openSymmetryFixModal('head');
    }, [openSymmetryFixOnLoad, isEmptyModel, ctx, texture, location.key, openSymmetryFixModal]);

    const handleApplySymmetryFix = (repairedPixels: Uint8ClampedArray) => {
        if (!ctx) return;
        if (hoverRef.current) {
            ctx.putImageData(hoverRef.current.savedData, hoverRef.current.x, hoverRef.current.y);
            hoverRef.current = null;
        }
        let nextImageData: ImageData;
        if (typeof ctx.createImageData === 'function') {
            nextImageData = ctx.createImageData(64, 64);
            nextImageData.data.set(repairedPixels);
        } else if (typeof ImageData !== 'undefined') {
            nextImageData = new ImageData(new Uint8ClampedArray(repairedPixels), 64, 64);
        } else {
            nextImageData = { data: new Uint8ClampedArray(repairedPixels), width: 64, height: 64 } as ImageData;
        }
        ctx.putImageData(nextImageData, 0, 0);
        setShowOverlay(true);
        setIsEmptyModel(false);
        if (texture) {
            texture.needsUpdate = true;
            setUpdateTrigger(prev => prev + 1);
        }
        saveState();
    };

    const handleSave = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        handleHoverEnd();
        const link = document.createElement('a');
        link.download = 'skin_edited.png';
        link.href = canvas.toDataURL();
        link.click();
        track('skin_editor_export')
    };

    const colors = [
        // Row 1: Rainbow Brights
        '#FF595E', '#FF9F1C', '#FFCA3A', '#8AC926', '#1982C4', '#6A4C93',
        // Row 2: Earth & Skin Tones (Crucial for MC skins)
        '#F3D5C0', '#DDBEA9', '#CB997E', '#A5A58D', '#6B705C', '#34251F',
        // Row 3: Grayscale
        '#FFFFFF', '#D1D5DB', '#6B7280', '#4B5563', '#1F2937',
    ];

    const isSaveLicenseReady = Boolean(authSession) && saveLicensePreview !== 'loading' && saveLicensePreview !== 'unavailable';
    const isPublicSaveDisabled = !authSession || isSavingToCreation || sourceIsPrivate || !isSaveLicenseReady;
    const isPrivateSaveDisabled = !authSession || isSavingToCreation || !isProUser || !isSaveLicenseReady;
    const primaryActionLabel = sourceIsPrivate ? current.edit.collect : current.edit.publish;

    return (
        <PageContainer
            innerPadding="p-0"
            gap="gap-4"
            outerSpacing={current.subtitle ? 'p-1 sm:p-2 lg:p-3 pt-16 sm:pt-28 lg:pt-32' : 'p-1 sm:p-2 lg:p-3 pt-16 sm:pt-24 lg:pt-32'}
            outerClassName="max-h-dvh"
            overflow="overflow-visible lg:overflow-hidden"
            animate="animate-in fade-in zoom-in duration-300"
        >

            {/* Top Section: Previews */}
            <div className="flex-1 flex min-h-0">
                {/* 3D Preview */}
                <div className="w-full flex-1 bg-black/30 border border-white/5 flex flex-col items-center justify-center relative overflow-hidden min-w-0">


                    <div
                        className={`w-full h-full overflow-hidden flex items-center justify-center shadow-inner relative ${isEmptyModel ? 'bg-[#1a1a1a]' : 'skin-preview-background'} ${tool === 'picker' ? 'cursor-crosshair' : ''}`}
                        onPointerLeave={handleHoverEnd}
                    >
                        <input
                            id="import-input"
                            type="file"
                            accept="image/*"
                            style={{ display: 'none' }}
                            onChange={handleImport}
                        />

                        {isEmptyModel ? (
                            <div className="flex flex-col items-center gap-4 px-3 z-20">
                                <div className="flex flex-col sm:flex-row sm:flex-wrap justify-center gap-3">
                                    <Link
                                        to="/skin/"
                                        className={`${emptyActionClass} bg-[#3c8527] hover:bg-[#4ea632]`}
                                    >
                                        <Icon icon="pixelarticons:search" aria-hidden="true" className="text-base" />
                                        {current.edit.discoverSkins}
                                    </Link>
                                    <Link
                                        to="/skin/collection"
                                        className={`${emptyActionClass} bg-zinc-800 hover:bg-zinc-700`}
                                    >
                                        <Icon icon="pixelarticons:folder" aria-hidden="true" className="text-base" />
                                        {current.figurePrint.chooseCollection}
                                    </Link>
                                    <button
                                        type="button"
                                        onClick={() => document.getElementById('import-input')?.click()}
                                        className={`${emptyActionClass} bg-zinc-800 hover:bg-zinc-700`}
                                    >
                                        <Icon icon="pixelarticons:upload" aria-hidden="true" className="text-base" />
                                        {current.edit.importTitle}
                                    </button>
                                </div>
                                <div className="text-white/40 font-pixel-hans text-[11px] text-center max-w-xs mt-2 leading-relaxed">
                                    {current.edit.importDesc}
                                </div>
                            </div>
                        ) : null}

                        {!isEmptyModel && texture && (
                            <>
                                <SkinPreviewStars />
                                <MC
                                    texture={texture}
                                    updateTrigger={updateTrigger}
                                    mode={previewMode}
                                    action={previewAction}
                                    visibleParts={visibleParts}
                                    showOverlay={showOverlay}
                                    onPaint={tool === 'picker' ? undefined : paintPixel}
                                    onPaintEnd={handlePaintEnd}
                                    onHover={tool === 'picker' ? undefined : handleHover}
                                    onHoverEnd={handleHoverEnd}
                                    onPick={tool === 'picker' ? pickPixel : undefined}
                                    onPickHover={tool === 'picker' ? handlePickHover : undefined}
                                    flatLighting={!lightingEnabled}
                                    litMaterials={lightingEnabled}
                                    unifiedArms
                                    modelType={modelType}
                                />
                                {/* Floating Tools on Left-Center (Desktop) or Bottom-Left Above Palette (Mobile) */}
                                <div className="absolute z-20 flex flex-col items-start gap-1.5 pointer-events-auto lg:left-4 lg:top-1/2 lg:-translate-y-1/2 max-lg:bottom-20 max-lg:left-4">
                                    <button
                                        onClick={() => {
                                            setPickerPreview(null);
                                            setShowOverlay(!showOverlay);
                                        }}
                                        className={`p-1.5 px-2 bg-black/60 backdrop-blur-md border text-white cursor-pointer hover:bg-black/80 flex items-center gap-1.5 transition-all outline-none ${current.fontClass} ${showOverlay ? 'border-[#4ea632]/80 bg-[#4ea632]/10' : 'border-white/10'}`}
                                    >
                                        <div className={`w-4 h-4 border flex items-center justify-center transition-all duration-200 ${showOverlay ? 'border-white bg-[#4ea632]' : 'border-white/20 bg-transparent'}`}>
                                            <Icon icon="pixelarticons:check" className={`text-xs text-white animate-in zoom-in duration-100 ${showOverlay ? 'block' : 'hidden'}`} />
                                        </div>
                                        <span className={`text-xs ${showOverlay ? 'text-white' : 'text-white/60'}`}>
                                            {current.edit.overlay}
                                        </span>
                                    </button>

                                    <div className="flex flex-col gap-2 bg-black/60 backdrop-blur-md p-2 border border-white/10">
                                        <button
                                            onClick={() => selectTool('pencil')}
                                            className={`p-2 border cursor-pointer ${tool === 'pencil' ? 'bg-[#3c8527] border-black text-white' : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'}`}
                                            title={current.edit.pencil}
                                        >
                                            <Icon icon="pixelarticons:edit" className="text-base" />
                                        </button>
                                        <button
                                            onClick={() => selectTool('eraser')}
                                            className={`p-2 border cursor-pointer ${tool === 'eraser' ? 'bg-[#3c8527] border-black text-white' : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'}`}
                                            title={current.edit.eraser}
                                        >
                                            <Icon icon="pixelarticons:eraser" className="text-base" />
                                        </button>
                                        <button
                                            onClick={() => selectTool('picker')}
                                            className={`p-2 border cursor-pointer ${tool === 'picker' ? 'bg-[#3c8527] border-black text-white' : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'}`}
                                            title={current.edit.colorPicker}
                                        >
                                            <Icon icon="pixelarticons:pipette" className="text-base" />
                                        </button>
                                        <div className="w-full h-px bg-white/5 my-1" />
                                        <button
                                            onClick={() => setIsAdjustPanelOpen(!isAdjustPanelOpen)}
                                            className={`p-2 border cursor-pointer ${isAdjustPanelOpen ? 'bg-[#3c8527] border-black text-white' : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'}`}
                                            title={current.edit.adjust}
                                        >
                                            <Icon icon="pixelarticons:sliders" className="text-base" />
                                        </button>
                                    </div>

                                    {isAdjustPanelOpen && (
                                        <div className="absolute left-16 lg:top-1/2 lg:-translate-y-1/2 max-lg:bottom-0 z-30 bg-black/90 backdrop-blur-lg p-4 border border-white/10 flex flex-col gap-4 w-[240px] max-h-[calc(100dvh-18rem)] overflow-y-auto custom-scrollbar shadow-2xl animate-in slide-in-from-left-4 fade-in duration-300 pointer-events-auto">
                                            <div className="flex justify-between items-center mb-1">
                                                <span className={`text-[10px] text-white/40 uppercase tracking-widest ${current.fontClass}`}>{current.edit.adjust}</span>
                                                <button onClick={() => setIsAdjustPanelOpen(false)} className="text-white/30 hover:text-white transition-colors cursor-pointer">
                                                    <Icon icon="pixelarticons:close" className="text-sm" />
                                                </button>
                                            </div>

                                            <button
                                                type="button"
                                                role="switch"
                                                aria-checked={lightingEnabled}
                                                onClick={() => setLightingEnabled(enabled => !enabled)}
                                                className={`flex items-center justify-between gap-3 border-b border-white/10 pb-3 text-xs text-white cursor-pointer ${current.fontClass}`}
                                            >
                                                {current.edit.lighting}
                                                <span aria-hidden="true" className={`w-8 h-4 border p-0.5 transition-colors ${lightingEnabled ? 'bg-[#3c8527] border-[#4ea632]' : 'bg-white/5 border-white/30'}`}>
                                                    <span className={`block h-2 w-2 bg-white transition-transform ${lightingEnabled ? 'translate-x-4' : ''}`} />
                                                </span>
                                            </button>

                                            {/* HSB Color Adjust Section */}
                                            <div className="flex flex-col gap-3">
                                                <div className="text-[9px] text-white/40 uppercase tracking-widest font-pixel-hans pb-1 border-b border-white/5">
                                                    {current.edit.adjust} (HSB)
                                                </div>

                                                {/* Hue */}
                                                <div className="flex flex-col gap-1.5">
                                                    <div className="flex justify-between text-[11px] font-pixel-hans">
                                                        <span className="text-white/60">{current.edit.hue}</span>
                                                        <span className="text-[#4ea632]">{hsb.h}°</span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min="-180"
                                                        max="180"
                                                        value={hsb.h}
                                                        onPointerDown={handleHSBStart}
                                                        onChange={(e) => handleHSBChange('h', parseInt(e.target.value, 10))}
                                                        onPointerUp={handleHSBEnd}
                                                        onPointerCancel={handleHSBEnd}
                                                        onBlur={handleHSBEnd}
                                                        onKeyUp={handleHSBEnd}
                                                        className="w-full h-1.5 bg-white/10 rounded-none appearance-none cursor-pointer accent-[#4ea632]"
                                                    />
                                                </div>

                                                {/* Saturation */}
                                                <div className="flex flex-col gap-1.5">
                                                    <div className="flex justify-between text-[11px] font-pixel-hans">
                                                        <span className="text-white/60">{current.edit.saturation}</span>
                                                        <span className="text-[#4ea632]">{hsb.s > 0 ? '+' : ''}{hsb.s}%</span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min="-100"
                                                        max="100"
                                                        value={hsb.s}
                                                        onPointerDown={handleHSBStart}
                                                        onChange={(e) => handleHSBChange('s', parseInt(e.target.value, 10))}
                                                        onPointerUp={handleHSBEnd}
                                                        onPointerCancel={handleHSBEnd}
                                                        onBlur={handleHSBEnd}
                                                        onKeyUp={handleHSBEnd}
                                                        className="w-full h-1.5 bg-white/10 rounded-none appearance-none cursor-pointer accent-[#4ea632]"
                                                    />
                                                </div>

                                                {/* Brightness */}
                                                <div className="flex flex-col gap-1.5">
                                                    <div className="flex justify-between text-[11px] font-pixel-hans">
                                                        <span className="text-white/60">{current.edit.brightness}</span>
                                                        <span className="text-[#4ea632]">{hsb.b > 0 ? '+' : ''}{hsb.b}%</span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min="-100"
                                                        max="100"
                                                        value={hsb.b}
                                                        onPointerDown={handleHSBStart}
                                                        onChange={(e) => handleHSBChange('b', parseInt(e.target.value, 10))}
                                                        onPointerUp={handleHSBEnd}
                                                        onPointerCancel={handleHSBEnd}
                                                        onBlur={handleHSBEnd}
                                                        onKeyUp={handleHSBEnd}
                                                        className="w-full h-1.5 bg-white/10 rounded-none appearance-none cursor-pointer accent-[#4ea632]"
                                                    />
                                                </div>

                                                {/* Contrast */}
                                                <div className="flex flex-col gap-1.5">
                                                    <div className="flex justify-between text-[11px] font-pixel-hans">
                                                        <span className="text-white/60">{current.edit.contrast}</span>
                                                        <span className="text-[#4ea632]">{hsb.c > 0 ? '+' : ''}{hsb.c}%</span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min="-100"
                                                        max="100"
                                                        value={hsb.c}
                                                        onPointerDown={handleHSBStart}
                                                        onChange={(e) => handleHSBChange('c', parseInt(e.target.value, 10))}
                                                        onPointerUp={handleHSBEnd}
                                                        onPointerCancel={handleHSBEnd}
                                                        onBlur={handleHSBEnd}
                                                        onKeyUp={handleHSBEnd}
                                                        className="w-full h-1.5 bg-white/10 rounded-none appearance-none cursor-pointer accent-[#4ea632]"
                                                    />
                                                </div>
                                            </div>


                                            {/* KMeans Color Quantization Section */}
                                            <div className="flex flex-col gap-3">
                                                <div className="text-[9px] text-white/40 uppercase tracking-widest font-pixel-hans pb-1 border-b border-white/5">
                                                    {current.edit.kmeans}
                                                </div>

                                                <div className="text-[10px] text-white/50 leading-relaxed font-pixel-hans">
                                                    {current.edit.kmeansDescription}
                                                </div>

                                                <div className="flex flex-col gap-1.5">
                                                    <div className="flex justify-between text-[11px] font-pixel-hans">
                                                        <span className="text-white/60">{current.edit.kmeansClusters}</span>
                                                        <span className="text-[#4ea632] font-bold">{kmeansK}</span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min="2"
                                                        max="48"
                                                        value={kmeansK}
                                                        onPointerDown={handleKMeansStart}
                                                        onChange={(e) => handleKMeansChange(parseInt(e.target.value, 10))}
                                                        onPointerUp={handleKMeansEnd}
                                                        onPointerCancel={handleKMeansEnd}
                                                        onBlur={handleKMeansEnd}
                                                        onKeyUp={handleKMeansEnd}
                                                        className="w-full h-1.5 bg-white/10 rounded-none appearance-none cursor-pointer accent-[#4ea632]"
                                                    />
                                                </div>

                                                {kmeansPalette.length > 0 && (
                                                    <div className="flex flex-col gap-1.5 mt-1">
                                                        <div className="text-[9px] text-white/40 uppercase tracking-widest font-pixel-hans">
                                                            {current.edit.kmeansPalettePreview} ({kmeansPalette.length})
                                                        </div>
                                                        <div className="flex flex-wrap gap-1 p-1 bg-black/20 border border-white/5 max-h-[72px] overflow-y-auto custom-scrollbar">
                                                            {kmeansPalette.map((c, idx) => (
                                                                <div
                                                                    key={idx}
                                                                    style={{ backgroundColor: c }}
                                                                    className="w-4 h-4 border border-black/50 shrink-0 cursor-pointer transform hover:scale-110 transition-transform"
                                                                    onClick={() => setCurrentColor(c)}
                                                                    title={c}
                                                                />
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Floating Controls Top Right */}
                                <div className="absolute top-2.5 right-2.5 sm:top-4 sm:right-4 z-40 flex gap-1.5 bg-black/60 backdrop-blur-md p-1 border border-white/10 items-center">
                                    {!isEmptyModel && (
                                        <>
                                            <button
                                                onClick={undo}
                                                disabled={history.index <= 0}
                                                className={`p-1.5 border cursor-pointer ${history.index <= 0 ? 'opacity-30 cursor-not-allowed' : 'bg-white/10 border-white/20 text-white hover:bg-white/20'}`}
                                                title={current.edit.undo}
                                            >
                                                <Icon icon="pixelarticons:undo" className="text-sm text-white" />
                                            </button>
                                            <button
                                                onClick={redo}
                                                disabled={history.index >= history.list.length - 1}
                                                className={`p-1.5 border cursor-pointer ${history.index >= history.list.length - 1 ? 'opacity-30 cursor-not-allowed' : 'bg-white/10 border-white/20 text-white hover:bg-white/20'}`}
                                                title={current.edit.redo}
                                            >
                                                <Icon icon="pixelarticons:redo" className="text-sm text-white" />
                                            </button>

                                            <div className="w-px h-3 bg-white/10" />
                                        </>
                                    )}

                                    <button
                                        onClick={() => document.getElementById('import-input')?.click()}
                                        className={`p-1.5 px-2.5 bg-[#555] hover:bg-[#666] text-white border border-black cursor-pointer flex items-center gap-1.5 transition-colors active:translate-y-px ${current.fontClass}`}
                                        title={current.edit.import}
                                    >
                                        <Icon icon="pixelarticons:upload" className="text-sm" />
                                        <span className="text-[11px] font-bold">{current.edit.import}</span>
                                    </button>

                                    {!isEmptyModel && (
                                        <>
                                            <button
                                                onClick={handleSave}
                                                className={`p-1.5 px-2.5 bg-[#555] hover:bg-[#666] text-white border border-black cursor-pointer flex items-center gap-1.5 transition-colors active:translate-y-px ${current.fontClass}`}
                                                title={current.edit.export}
                                            >
                                                <Icon icon="pixelarticons:download" className="text-sm" />
                                                <span className="text-[11px] font-bold">{current.edit.export}</span>
                                            </button>

                                            <div className="relative">
                                                <button
                                                    onClick={() => setIsDropdownOpen(prev => !prev)}
                                                    className={`p-1.5 px-2.5 bg-[#e09f3e] hover:bg-[#9e2a2b] text-white border border-black cursor-pointer flex items-center gap-1.5 transition-colors active:translate-y-px ${current.fontClass}`}
                                                    title={primaryActionLabel}
                                                >
                                                    <Icon icon={sourceIsPrivate ? 'pixelarticons:lock' : 'pixelarticons:cloud-upload'} className="text-sm" />
                                                    <span className="text-[11px] font-bold">{primaryActionLabel}</span>
                                                </button>

                                                {isDropdownOpen && (
                                                    <div className="absolute top-full right-0 mt-1 z-30 bg-[#121212] border border-white/10 p-2 flex flex-col gap-1 w-64 max-h-[calc(100dvh-15rem)] overflow-y-auto shadow-lg">
                                                        {!authSession ? (
                                                            <div className={`flex flex-col gap-2 p-2 text-xs text-white/75 ${current.fontClass}`}>
                                                                <div className="flex items-center gap-1.5 text-white font-bold">
                                                                    <Icon icon="pixelarticons:lock" className="text-sm text-amber-300 shrink-0" />
                                                                    <span>{current.common.authRequired}</span>
                                                                </div>
                                                                <p className="m-0 text-[11px] leading-relaxed text-white/55">
                                                                    {current.collection.loginPrompt}
                                                                </p>
                                                            </div>
                                                        ) : (
                                                            <div className="flex flex-col gap-2 p-1">
                                                                <div className="text-[10px] text-white/60 pb-1 border-b border-white/5 mb-1 font-pixel-hans">
                                                                    {sourceIsPrivate ? current.edit.saveToPrivateCreations : current.edit.publishOrSave}
                                                                </div>
                                                                <label className={`flex flex-col gap-1.5 text-xs text-white/70 ${current.fontClass}`}>
                                                                    {current.edit.nameLabel}
                                                                    <input type="text" value={skinName} onChange={event => setSkinName(event.target.value)} disabled={isSavingToCreation} maxLength={100} placeholder={current.edit.namePlaceholder} className="w-full min-w-0 border border-white/20 bg-black/30 px-2 py-2 text-xs text-white outline-none focus:border-[#84c96b] disabled:opacity-50" />
                                                                </label>
                                                                {sourceIsPrivate ? <p className="text-xs text-white/60 m-0">
                                                                    {saveLicensePreview === 'unavailable' ? current.skinLicense.unavailableDescription : current.skinLicense.privateInherited}
                                                                </p> : saveLicensePreview === 'source-license' ? <div className={`border border-white/15 bg-white/[0.03] p-3 flex flex-col gap-2 text-xs leading-relaxed ${current.fontClass}`}>
                                                                    <p className="m-0 text-white/80">{current.edit.publicSaveLicenseNotice}</p>
                                                                    <p className="m-0 text-white/55">{current.edit.privateSaveLicenseNotice}</p>
                                                                </div> : <SkinLicenseNotice current={current} code={saveLicensePreview} />}
                                                                {saveLicensePreview === 'unavailable' && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={reloadSaveLicense}
                                                                        className={`self-start px-2.5 py-1 border border-orange-400/40 bg-orange-500/10 hover:bg-orange-500/20 text-orange-200 text-[10px] flex items-center gap-1 cursor-pointer transition-colors ${current.fontClass}`}
                                                                    >
                                                                        <Icon icon="pixelarticons:reload" className="text-xs" />
                                                                        <span>{current.collection.retry}</span>
                                                                    </button>
                                                                )}
                                                                <button
                                                                    onClick={() => !isPublicSaveDisabled && void handleSaveToCreation(true)}
                                                                    disabled={isPublicSaveDisabled}
                                                                    className={`text-left p-1.5 text-[10px] flex items-center gap-1 transition-colors ${isPublicSaveDisabled
                                                                        ? 'opacity-40 cursor-not-allowed bg-white/5 border border-white/5 text-white/30'
                                                                        : 'cursor-pointer bg-[#3c8527]/20 border border-[#3c8527]/40 hover:bg-[#3c8527]/40 text-white/80'
                                                                        }`}
                                                                >
                                                                    <Icon icon="pixelarticons:globe" className="text-[#4ea632]" />
                                                                    <span className={current.fontClass}>{current.edit.saveAsPublic}</span>
                                                                </button>
                                                                {sourceIsPrivate && (
                                                                    <div className="text-[9px] text-yellow-500/80 px-1.5 py-0.5 font-pixel-hans">
                                                                        {current.edit.privateModelWarning}
                                                                    </div>
                                                                )}
                                                                <button
                                                                    onClick={() => !isPrivateSaveDisabled && handleSaveToCreation(false)}
                                                                    disabled={isPrivateSaveDisabled}
                                                                    className={`text-left p-1.5 text-[10px] flex items-center gap-1 border transition-colors ${isPrivateSaveDisabled
                                                                        ? 'cursor-not-allowed bg-white/[0.03] border-white/5 text-white/30 opacity-60'
                                                                        : 'cursor-pointer bg-white/5 border-white/10 text-white/80 hover:bg-white/10'
                                                                        }`}
                                                                >
                                                                    <Icon icon="pixelarticons:lock" className="text-white/60" />
                                                                    <span className={current.fontClass}>{current.edit.saveAsPrivate}</span>
                                                                    <span className="ml-auto px-1 py-0.5 border border-amber-400/40 bg-amber-500/10 text-amber-300 text-[8px] font-pixel-hans">PRO</span>
                                                                </button>
                                                                {!isProUser && isSaveLicenseReady && (
                                                                    <div className="text-[9px] text-amber-400/80 px-1.5 font-pixel-hans">
                                                                        {current.edit.privateProRequired}
                                                                    </div>
                                                                )}
                                                                {isSavingToCreation && <div className="text-[9px] text-white/40 text-center animate-pulse">{savingTarget === 'public' ? current.edit.publishing : current.edit.saving}</div>}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </>
                                    )}
                                </div>

                                {tool === 'picker' && pickerPreview && (
                                    <div
                                        data-picker-preview="true"
                                        className={`pointer-events-none absolute bottom-20 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 border border-white/20 bg-black/80 px-2.5 py-1.5 text-[11px] text-white backdrop-blur-md shadow-xl ${current.fontClass}`}
                                    >
                                        <span
                                            className="inline-block w-4 h-4 border border-white/40 shrink-0"
                                            style={{ backgroundColor: pickerPreview.hex }}
                                            aria-hidden="true"
                                        />
                                        <span className="font-mono tracking-wider text-white/95">
                                            {pickerPreview.hex.toUpperCase()}
                                        </span>
                                        <span className="border border-white/15 bg-white/10 px-1.5 py-0.5 text-[10px] text-white/75">
                                            {pickerPreview.isOverlay ? current.edit.pickerOuterLayer : current.edit.pickerInnerLayer}
                                        </span>
                                    </div>
                                )}

                                {/* Floating Palette Bottom Center */}
                                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-row items-center gap-1.5 bg-black/60 backdrop-blur-md p-1.5 border border-white/10 pointer-events-auto w-[92%] max-w-[300px] sm:w-auto sm:max-w-xl shadow-2xl">
                                    {/* Large Color Picker Square */}
                                    <div className="relative w-12 h-12 border border-white/20 bg-transparent flex-shrink-0 shadow-lg">
                                        <input
                                            type="color"
                                            value={currentColor}
                                            onChange={(e) => setCurrentColor(e.target.value)}
                                            className="absolute inset-0 w-full h-full cursor-pointer opacity-0 z-10"
                                        />
                                        <div
                                            className="absolute inset-0 border border-black/50"
                                            style={{ backgroundColor: currentColor }}
                                        />
                                    </div>

                                    <div className="flex-1 flex flex-row items-center gap-1 p-1 bg-black/20 border border-white/5 overflow-x-auto custom-scrollbar min-w-0">
                                        {recentColors.map(c => (
                                            <button
                                                key={c}
                                                style={{ backgroundColor: c }}
                                                onClick={() => setCurrentColor(c)}
                                                className={`w-8 h-8 sm:w-6 sm:h-6 shrink-0 border border-black cursor-pointer transform hover:scale-110 transition-transform ${currentColor === c ? 'ring-2 ring-white/60' : ''}`}
                                            />
                                        ))}
                                        {recentColors.length > 0 && <div className="w-px h-4 bg-white/20 shrink-0 mx-1" />}
                                        {colors.map(c => (
                                            <button
                                                key={c}
                                                style={{ backgroundColor: c }}
                                                onClick={() => setCurrentColor(c)}
                                                className={`w-8 h-8 sm:w-6 sm:h-6 shrink-0 border border-black cursor-pointer transform hover:scale-110 transition-transform ${currentColor === c.toLowerCase() ? 'ring-2 ring-white/60' : ''}`}
                                            />
                                        ))}
                                    </div>
                                </div>

                                {/* Simplified Character Toggler & Symmetry Fix (Desktop Bottom-Right, Mobile Above Palette) */}
                                <div className="absolute z-20 flex flex-col items-end gap-2 pointer-events-auto lg:bottom-4 lg:right-4 max-lg:bottom-20 max-lg:right-4">
                                    <button
                                        type="button"
                                        data-symmetry-fix-button="true"
                                        onClick={() => openSymmetryFixModal()}
                                        title={current.edit.symmetryFix.buttonHint}
                                        className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] backdrop-blur-md border cursor-pointer transition-colors active:translate-y-px ${current.fontClass} ${
                                            symmetryReport && !symmetryReport.isSymmetric
                                                ? 'border-amber-400/60 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30'
                                                : 'border-white/15 bg-black/60 text-white/80 hover:bg-black/80 hover:text-white'
                                        }`}
                                    >
                                        <Icon
                                            icon="pixelarticons:sparkles"
                                            className={`text-sm shrink-0 ${symmetryReport && !symmetryReport.isSymmetric ? 'text-amber-300' : 'text-[#84c96b]'}`}
                                            aria-hidden="true"
                                        />
                                        <span>{current.edit.symmetryFix.button}</span>
                                        {symmetryReport && !symmetryReport.isSymmetric && (
                                            <span className="px-1 py-0.5 text-[9px] leading-none border border-amber-300/45 bg-amber-400/20 text-amber-200">
                                                {symmetryReport.totalMissingCount}
                                            </span>
                                        )}
                                    </button>

                                    <div className="flex bg-black/60 backdrop-blur-md border border-white/10 p-0.5">
                                        <button
                                            onClick={() => convertModel('steve')}
                                            className={`px-2 py-1 text-[9px] cursor-pointer transition-colors ${current.fontClass} ${modelType === 'steve' ? 'bg-[#3c8527] text-white' : 'text-white/40 hover:text-white/60'}`}
                                        >
                                            {current.edit.strongMode}
                                        </button>
                                        <button
                                            onClick={() => convertModel('alex')}
                                            className={`px-2 py-1 text-[9px] cursor-pointer transition-colors ${current.fontClass} ${modelType === 'alex' ? 'bg-[#3c8527] text-white' : 'text-white/40 hover:text-white/60'}`}
                                        >
                                            {current.edit.slimMode}
                                        </button>
                                    </div>

                                    <div className="bg-black/40 backdrop-blur-md p-4 border border-white/10 flex flex-col items-center gap-1.5 w-fit">
                                        <div
                                            onClick={() => togglePart('head')}
                                            className={`w-6 h-6 cursor-pointer border-2 transition-colors ${visibleParts.head ? 'bg-[#4ea632] border-[#4ea632]' : 'bg-transparent border-white/20'}`}
                                        />
                                        <div className="flex gap-1.5">
                                            <div onClick={() => togglePart('rightArm')} className={`w-3 h-9 cursor-pointer border-2 transition-colors ${visibleParts.rightArm ? 'bg-[#4ea632] border-[#4ea632]' : 'bg-transparent border-white/20'}`} />
                                            <div onClick={() => togglePart('body')} className={`w-6 h-9 cursor-pointer border-2 transition-colors ${visibleParts.body ? 'bg-[#4ea632] border-[#4ea632]' : 'bg-transparent border-white/20'}`} />
                                            <div onClick={() => togglePart('leftArm')} className={`w-3 h-9 cursor-pointer border-2 transition-colors ${visibleParts.leftArm ? 'bg-[#4ea632] border-[#4ea632]' : 'bg-transparent border-white/20'}`} />
                                        </div>
                                        <div className="flex gap-1.5">
                                            <div onClick={() => togglePart('rightLeg')} className={`w-3 h-9 cursor-pointer border-2 transition-colors ${visibleParts.rightLeg ? 'bg-[#4ea632] border-[#4ea632]' : 'bg-transparent border-white/20'}`} />
                                            <div onClick={() => togglePart('leftLeg')} className={`w-3 h-9 cursor-pointer border-2 transition-colors ${visibleParts.leftLeg ? 'bg-[#4ea632] border-[#4ea632]' : 'bg-transparent border-white/20'}`} />
                                        </div>
                                    </div>
                                </div>
                            </>
                        )}

                    </div>

                    <div className="absolute z-30 flex items-center gap-2 pointer-events-auto lg:top-4 lg:left-4 max-lg:top-14 max-lg:right-2.5 sm:max-lg:top-16 sm:max-lg:right-4">
                        {parentSkinId && (
                            <div className="bg-black/60 backdrop-blur-md p-1 sm:p-1.5 border border-white/10 flex items-center gap-1.5 sm:gap-2">
                                {basedOnSkinRenderUrl ? (
                                    <div key="based-on-image" className="size-7 sm:size-10 bg-black/40 border border-white/5 overflow-hidden flex items-center justify-center">
                                        <img
                                            src={basedOnSkinRenderUrl}
                                            className="w-full h-full object-contain"
                                            style={{ imageRendering: 'pixelated' }}
                                            alt=""
                                        />
                                    </div>
                                ) : (
                                    <div key="based-on-loading" className="size-7 sm:size-10 bg-black/40 border border-white/5 flex items-center justify-center">
                                        <Icon icon="pixelarticons:reload" className="text-white/20 animate-spin" />
                                    </div>
                                )}
                                <div className="flex flex-col">
                                    <span className="text-white/65 text-[9px] font-pixel-hans uppercase tracking-wide">{current.mcmodal.derivedFrom}</span>
                                    <span className="text-[#4ea632] font-pixel-hans text-[11px] font-bold" title={parentSkinId}>
                                        {parentSkinId.substring(0, 8).toUpperCase()}
                                    </span>
                                </div>
                            </div>
                        )}
                        {diffBase && !isEmptyModel && (
                            <button type="button" aria-haspopup="dialog" onClick={openDiff} title={current.skinDiff.unsaved}
                                className={`skin-diff-trigger flex items-center gap-1.5 px-2.5 min-h-9 text-xs border border-[#84c96b]/50 bg-black/65 hover:bg-[#21421a] text-[#b7f29d] backdrop-blur-md cursor-pointer ${current.fontClass}`}>
                                <Icon icon="pixelarticons:git-branch" aria-hidden="true" className="text-base" />
                                {current.skinDiff.button}
                                {changedPixels > 0 ? (
                                    <span className="bg-[#3c8527] text-white px-1.5 font-mono text-[11px]">{changedPixels}</span>
                                ) : diffBase.slim !== (modelType === 'alex') && (
                                    <span className="text-sky-200 text-[11px]">{modelType === 'alex' ? current.edit.slimMode : current.edit.strongMode}</span>
                                )}
                            </button>
                        )}
                    </div>
                </div>

                {diffBase && diffPreview && (
                    <SkinDiffDialog current={current} comparison={{ type: 'edit', saved: diffBase.saved, before: diffBase, after: diffPreview }}
                        onClose={() => setDiffPreview(null)} />
                )}
                <ConfirmModal isOpen={pendingImport !== null} current={current}
                    title={current.edit.importRightsTitle} message={current.edit.importRightsMessage}
                    confirmText={current.edit.confirmImport}
                    onClose={() => { importRequestRef.current += 1; setPendingImport(null); }}
                    onConfirm={confirmImport} />
                {savedSuccessMode && (
                    <SaveSuccessModal
                        current={current}
                        isPublic={savedSuccessMode === 'public'}
                        onContinue={() => setSavedSuccessMode(null)}
                        onGoToCollections={() => {
                            setSavedSuccessMode(null);
                            navigate('/skin/collection');
                        }}
                    />
                )}
                {symmetryModalState && (
                    <SymmetryFixModal
                        sourcePixels={symmetryModalState.pixels}
                        isSlim={modelType === 'alex'}
                        initialScope={symmetryModalState.initialScope}
                        lightingEnabled={lightingEnabled}
                        current={current}
                        onClose={closeSymmetryFixModal}
                        onApply={handleApplySymmetryFix}
                    />
                )}
                <canvas ref={canvasRef} style={{ display: 'none' }} />
            </div>
        </PageContainer>
    );
}
