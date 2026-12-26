/**
 * Canonical Minecraft legacy 64x32 (and HD 2:1 multiples such as 128x64) -> 64x64
 * per-face limb mirror converter.
 *
 * Minecraft's modern 64x64 layout mirrors each individual face of the right leg (0,16)
 * and right arm (40,16) horizontally into the left leg (16,48) and left arm (32,48)
 * slots, swapping inner/outer side faces:
 *   - Top    (src+4, srcY,   4x4)  -> (dst+4,  dstY)
 *   - Bottom (src+8, srcY,   4x4)  -> (dst+8,  dstY)
 *   - Front  (src+4, srcY+4, 4x12) -> (dst+4,  dstY+4)
 *   - Back   (src+12,srcY+4, 4x12) -> (dst+12, dstY+4)
 *   - Right  (src+0, srcY+4, 4x12) -> Left  (dst+8, dstY+4)
 *   - Left   (src+8, srcY+4, 4x12) -> Right (dst+0, dstY+4)
 */

export type SkinDrawableSource = CanvasImageSource & {
    width: number;
    height: number;
};

export function isLegacySkinDimensions(width: number, height: number): boolean {
    return (
        Number.isInteger(width)
        && Number.isInteger(height)
        && width >= 64
        && height >= 32
        && width === height * 2
        && Number.isInteger(width / 64)
    );
}

export function copyMirroredFacePixels(
    data: Uint8ClampedArray,
    strideWidth: number,
    srcX: number,
    srcY: number,
    w: number,
    h: number,
    dstX: number,
    dstY: number,
): void {
    for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
            const srcIdx = ((srcY + dy) * strideWidth + (srcX + (w - 1 - dx))) * 4;
            const dstIdx = ((dstY + dy) * strideWidth + (dstX + dx)) * 4;
            data[dstIdx] = data[srcIdx];
            data[dstIdx + 1] = data[srcIdx + 1];
            data[dstIdx + 2] = data[srcIdx + 2];
            data[dstIdx + 3] = data[srcIdx + 3];
        }
    }
}

export function mirrorLegacyLimbPixels(
    data: Uint8ClampedArray,
    strideWidth: number,
    srcX: number,
    srcY: number,
    dstX: number,
    dstY: number,
    scale = 1,
): void {
    // Top face
    copyMirroredFacePixels(data, strideWidth, (srcX + 4) * scale, srcY * scale, 4 * scale, 4 * scale, (dstX + 4) * scale, dstY * scale);
    // Bottom face
    copyMirroredFacePixels(data, strideWidth, (srcX + 8) * scale, srcY * scale, 4 * scale, 4 * scale, (dstX + 8) * scale, dstY * scale);
    // Front face
    copyMirroredFacePixels(data, strideWidth, (srcX + 4) * scale, (srcY + 4) * scale, 4 * scale, 12 * scale, (dstX + 4) * scale, (dstY + 4) * scale);
    // Back face
    copyMirroredFacePixels(data, strideWidth, (srcX + 12) * scale, (srcY + 4) * scale, 4 * scale, 12 * scale, (dstX + 12) * scale, (dstY + 4) * scale);
    // Right (outer) face -> Left (outer) face
    copyMirroredFacePixels(data, strideWidth, srcX * scale, (srcY + 4) * scale, 4 * scale, 12 * scale, (dstX + 8) * scale, (dstY + 4) * scale);
    // Left (inner) face -> Right (inner) face
    copyMirroredFacePixels(data, strideWidth, (srcX + 8) * scale, (srcY + 4) * scale, 4 * scale, 12 * scale, dstX * scale, (dstY + 4) * scale);
}

/**
 * Mirrors legacy right-limb pixels into modern left-limb regions in place on a
 * square (width x width) RGBA buffer whose width is an integer multiple of 64.
 */
export function upgradeLegacySkinPixelsInPlace(data: Uint8ClampedArray, width: number): void {
    const scale = width / 64;
    if (!Number.isInteger(scale) || scale < 1) return;
    if (data.length < width * width * 4) return;
    // Right Leg (0, 16) -> Left Leg (16, 48)
    mirrorLegacyLimbPixels(data, width, 0, 16, 16, 48, scale);
    // Right Arm (40, 16) -> Left Arm (32, 48)
    mirrorLegacyLimbPixels(data, width, 40, 16, 32, 48, scale);
}

/**
 * Normalizes a 64x64 or legacy 64x32 RGBA pixel buffer into a fresh 64x64 RGBA buffer,
 * per-face mirroring right limbs into left limbs when height === 32.
 */
export function upgradeSkinPixelsTo64(
    pixels: Uint8ClampedArray,
    width = 64,
    height = 64,
): Uint8ClampedArray {
    if (width !== 64 || (height !== 64 && height !== 32)) {
        throw new Error(`Unsupported skin dimensions: ${width}x${height}`);
    }
    const out = new Uint8ClampedArray(64 * 64 * 4);
    out.set(pixels.subarray(0, 64 * height * 4));
    if (height === 32) {
        upgradeLegacySkinPixelsInPlace(out, 64);
    }
    return out;
}

/**
 * Applies legacy per-face limb mirroring directly onto a square (size x size) 2D canvas context
 * whose top half already contains the legacy 2:1 skin pixels.
 */
export function mirrorLegacyLimbsOnCanvas(ctx: CanvasRenderingContext2D, size = 64): void {
    if (typeof ctx.getImageData !== 'function' || typeof ctx.putImageData !== 'function') return;
    const imageData = ctx.getImageData(0, 0, size, size);
    if (!imageData?.data || imageData.data.length < size * size * 4) return;
    upgradeLegacySkinPixelsInPlace(imageData.data, size);
    ctx.putImageData(imageData, 0, 0);
}

/**
 * Draws any supported skin source (64x32, 64x64, 128x64, 128x128, etc.) onto a square
 * targetSize x targetSize canvas without smoothing, upgrading 2:1 legacy skins via
 * per-face limb mirroring.
 */
export function drawNormalizedSkinToCanvas(
    ctx: CanvasRenderingContext2D,
    source: SkinDrawableSource,
    targetSize = 64,
): void {
    ctx.imageSmoothingEnabled = false;
    if (typeof ctx.clearRect === 'function') {
        ctx.clearRect(0, 0, targetSize, targetSize);
    }
    const width = Number(source.width);
    const height = Number(source.height);
    if (isLegacySkinDimensions(width, height)) {
        ctx.drawImage(source, 0, 0, width, height, 0, 0, targetSize, targetSize / 2);
        mirrorLegacyLimbsOnCanvas(ctx, targetSize);
    } else {
        ctx.drawImage(source, 0, 0, width, height, 0, 0, targetSize, targetSize);
    }
}

/** Use the editor's exact arm resampling for both model switches and comparisons. */
export function convertSkinLayoutPixels(pixels: Uint8ClampedArray, target: 'steve' | 'alex'): Uint8ClampedArray {
    const result = new Uint8ClampedArray(pixels);
    const arms = [
        { loc: [40, 16], overlay: [0, 16] }, // Right Arm
        { loc: [32, 48], overlay: [16, 0] }  // Left Arm
    ];

    const A2S_Top = [-1, -1, -1, -1, 4, 5, 5, 6, 7, 8, 8, 9, -1, -1, -1, -1];
    const A2S_Side = [0, 1, 2, 3, 4, 5, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13];
    const S2A_Top = [-1, -1, -1, -1, 4, 5, 7, 8, 9, 11, -2, -2, -2, -2, -2, -2];
    const S2A_Side = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 15, -2, -2];

    const mapTop = target === 'steve' ? A2S_Top : S2A_Top;
    const mapSide = target === 'steve' ? A2S_Side : S2A_Side;

    for (const arm of arms) {
        for (const off of [[0, 0], arm.overlay]) {
            const ox = arm.loc[0] + off[0];
            const oy = arm.loc[1] + off[1];
            for (let dy = 0; dy < 16; dy++) {
                const columns = dy < 4 ? mapTop : mapSide;
                const row = ((oy + dy) * 64 + ox) * 4;
                for (const [dx, src] of columns.entries()) {
                    const dest = row + dx * 4;
                    if (src === -2) result.fill(0, dest, dest + 4);
                    else if (src >= 0) result.set(pixels.subarray(row + src * 4, row + src * 4 + 4), dest);
                }
            }
        }
    }

    // The editor and isSlim() use (55, 20) to distinguish the two layouts.
    const idx = (20 * 64 + 55) * 4;
    if (target === 'steve' && !result[idx + 3]) {
        result.copyWithin(idx, idx - 4, idx);
        result[idx + 3] ||= 255;
    }
    return result;
}
