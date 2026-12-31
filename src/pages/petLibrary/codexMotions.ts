import type { LangData } from '../../constants/lang'

type Pet = LangData['pet']
type DogMotion = Exclude<keyof Pet['dog']['animations'], 'grab'>
type CatMotion = keyof Pet['cat']['animations']
export type Motion = DogMotion | CatMotion
export type CodexState = keyof LangData['petApps']['codexStates']
export type MotionChoices = Partial<Record<CodexState, Motion>>

// First choice is the default. Keep all directions on one gait and reserve
// the two gaze rows and neutral cell for the pointer, even with a custom idle.
export const codexMotions = {
    dog: {
        idle: ['idle', 'sit', 'pant', 'sleep', 'belly'],
        waving: ['shake', 'bow', 'bark', 'roll'],
        jumping: ['happy', 'hug'],
        failed: ['guilty', 'sneeze', 'shakeoff', 'playdead'],
        waiting: ['beg', 'sit', 'howl', 'scratch'],
        running: ['dig', 'sniff', 'spin', 'eat'],
        review: ['tilt', 'sniff', 'sit'],
        travel: ['run', 'walk'],
    },
    cat: {
        idle: ['idle', 'sit', 'loaf', 'sleep', 'stretch'],
        waving: ['bat', 'shake', 'stretch'],
        jumping: ['happy', 'stalk'],
        failed: ['loaf', 'roll', 'yawn'],
        waiting: ['listen', 'yawn', 'sit', 'shake'],
        running: ['knead', 'groom', 'bat'],
        review: ['sit', 'listen', 'groom'],
        travel: ['run', 'walk'],
    },
} as const satisfies { dog: Record<CodexState, DogMotion[]>, cat: Record<CodexState, CatMotion[]> }

// V3 plays four frames per action. Durations are in milliseconds.
const timings = {
    idle: [2010, 990, 1260, 2340],
    waving: [140, 140, 140, 280],
    jumping: [175, 175, 175, 315],
    failed: [280, 280, 280, 380],
    waiting: [225, 225, 225, 335],
    running: [180, 180, 180, 280],
    review: [225, 225, 225, 355],
    travel: [120, 120, 120, 120],
}

// Travel is listed clockwise for the preview, starting on the right.
export const codexRows: Record<CodexState, number[]> = {
    idle: [0], waving: [3], jumping: [4], failed: [5], waiting: [6], running: [7], review: [8],
    travel: [1, 15, 12, 16, 2, 14, 11, 13],
}
export const codexStates = Object.keys(codexRows) as CodexState[]

export function motionFrames(state: CodexState) {
    return codexRows[state].flatMap(row =>
        timings[state].map((duration, col) => ({ row, col, duration })))
}
