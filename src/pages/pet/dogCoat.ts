import {
    gridSize, normalizeDog, protectedCell,
    type DogConfig, type DogMarkingGridKey,
} from '@entropydrop/voxel-pet/dog'
import { faceFrame, fitDog, keepDetails, type LandmarkPoint, type PhotoImageData } from '@entropydrop/voxel-pet/photo'

// This workshop uses the offline, three-point path. Never send a photo to the
// standalone lab or infer a different breed from an incomplete face.
export function sampleDogCoat(photo: PhotoImageData, pins: readonly LandmarkPoint[], dog: DogConfig) {
    if (pins.length !== 3) return null
    const [eyeR, eyeL, nose] = pins
    const points = { eyeR, eyeL, nose }
    if (!faceFrame(photo, points)) return null
    try {
        const fit = fitDog(photo, { subject: 'dog', points }, dog)
        if (!fit.hasFace || !fit.sampledCoat) return null
        const next = keepDetails(fit.dog, dog, ['eyes', 'painted'])
        next.nose = dog.nose
        next.accessoryColor = dog.accessoryColor
        if (dog.marks?.tag) (next.marks ??= {}).tag = dog.marks.tag
        else if (next.marks) delete next.marks.tag
        return normalizeDog(next)
    } catch {
        return null
    }
}

export const PAINT_CODES = ['1', '2', '3', '4'] as const
export type PaintCode = typeof PAINT_CODES[number]
export type Brush = PaintCode | 'C' | 'A' | 'T' | '.'

function customCode(value: string): value is PaintCode {
    return PAINT_CODES.some(code => code === value)
}

export function hasCoatPixel(dog: DogConfig, code: Brush) {
    return Object.values(dog.markingMap ?? {}).some(grid => grid.some(row => row.includes(code)))
}

function blank(dog: DogConfig, area: DogMarkingGridKey): string[] {
    const [width, height] = gridSize(dog, area)
    return Array(height).fill('.'.repeat(width))
}

// Copy only the touched grid. Both saved snapshots and GLB export use the
// same native grid coordinates as the standalone workshop.
export function paintDogCell(
    dog: DogConfig, area: DogMarkingGridKey, x: number, y: number, code: Brush, color: DogConfig['coat'],
): DogConfig {
    const [w, h] = gridSize(dog, area)
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= w || y < 0 || y >= h ||
        protectedCell(dog, area, x, y)) return dog
    const rows = dog.markingMap?.[area] ?? blank(dog, area)
    const previous = rows[y][x]
    if (previous === code && (!customCode(code) || dog.marks?.[`paint${code}`] === color)) return dog
    const grid = [...rows]
    grid[y] = rows[y].slice(0, x) + code + rows[y].slice(x + 1)
    // Even a standalone paw edit needs a face grid for the portable file format.
    const markingMap = { face: dog.markingMap?.face ?? blank(dog, 'face'), ...dog.markingMap, [area]: grid }
    const next: DogConfig = { ...dog, markingMap }
    if (customCode(code)) {
        next.marks = { ...dog.marks, [`paint${code}`]: color }
    }
    if (customCode(previous) && !hasCoatPixel(next, previous)) {
        next.marks = { ...next.marks }
        delete next.marks[`paint${previous}`]
        if (!Object.keys(next.marks).length) delete next.marks
    }
    if (code === '.' && Object.values(markingMap).every(lines => lines.every(row => /^\.+$/.test(row)))) {
        delete next.markingMap
    }
    return next
}

export function clearDogCoatDetails(dog: DogConfig): DogConfig {
    const next = { ...dog }
    delete next.markingMap
    if (dog.marks?.tag) next.marks = { tag: dog.marks.tag }
    else delete next.marks
    return next
}
