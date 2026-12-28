import { PET_PHOTO_ENABLED } from './petPhoto'
import { isPetNavCurrent, petNavTarget } from '../utils/petRoute'

export const PET_NAV_ITEMS = [
    { key: 'discover', icon: 'pixelarticons:image-new', path: '/pet/discover' },
    ...(PET_PHOTO_ENABLED ? [
        { key: 'generate', icon: 'pixelarticons:camera', path: '/pet/generate' },
        { key: 'edit', icon: 'pixelarticons:edit', path: '/pet/edit' },
    ] as const : [
        { key: 'petDog', icon: 'pixelarticons:pet-dog', path: '/pet/dog' },
        { key: 'petCat', icon: 'pixelarticons:pet-cat', path: '/pet/cat' },
    ] as const),
    { key: 'myPets', icon: 'pixelarticons:folder', path: '/pet/mine' },
    { key: 'petApps', icon: 'pixelarticons:device-laptop', path: '/pet/apps' },
] as const

export const SPACE_NAV_ITEMS = [
    { key: 'spaceIntro', icon: 'pixelarticons:book-open', path: '/space/intro' },
] as const

export const SKIN_NAV_ITEMS = [
    { key: 'discover', icon: 'pixelarticons:image-new', path: '/skin/' },
    { key: 'generate', icon: 'pixelarticons:robot', path: '/skin/generate' },
    { key: 'edit', icon: 'pixelarticons:edit', path: '/skin/edit' },
    { key: 'collection', icon: 'pixelarticons:folder', path: '/skin/collection' },
] as const

export const FIGURE_NAV_ITEMS = [
    { key: 'figurePrint', icon: 'pixelarticons:box', path: '/figure/3dprint' },
    { key: 'figureOrigami', icon: 'pixelarticons:scissors', path: '/figure/origami' },
    { key: 'showcase', icon: 'pixelarticons:image-new', path: '/figure/showcase' },
    { key: 'discussions', icon: 'pixelarticons:comment', path: '/figure/discussions' },
    { key: 'videos', icon: 'pixelarticons:device-laptop', path: '/figure/videos' },
] as const

export const PUBLIC_NAV_ITEMS = [
    { key: 'about', icon: 'pixelarticons:buildings', path: '/public/about' },
    { key: 'blog', icon: 'pixelarticons:notes', path: '/public/blog' },
] as const

export const TOP_NAV_ITEMS = [
    { key: 'home', icon: 'pixelarticons:home', path: '/' },
    { key: 'skin', icon: 'pixelarticons:avatar', path: '/skin/', children: SKIN_NAV_ITEMS },
    { key: 'pet', icon: 'pixelarticons:pet-cat', path: '/pet/discover', children: PET_NAV_ITEMS },
    { key: 'space', icon: 'pixelarticons:earth', path: '/space/intro', children: SPACE_NAV_ITEMS },
    { key: 'figure', icon: 'pixelarticons:box', path: '/figure/3dprint', children: FIGURE_NAV_ITEMS },
    { key: 'pro', icon: 'pixelarticons:crown', path: '/pro' },
    { key: 'public', icon: 'pixelarticons:binary', path: '/public', children: PUBLIC_NAV_ITEMS },
] as const

export function resolveSubNavLink(path: string, location: Pick<Location, 'pathname' | 'search' | 'hash'>, userId?: string) {
    if (path.startsWith('/pet/')) {
        const target = petNavTarget(path, location, userId)
        return { target, isActive: isPetNavCurrent(target, location.pathname) }
    }
    // Discovery is the skin index. Other links also cover their detail pages.
    const pathname = location.pathname.toLowerCase().replace(/\/+$/, '')
    const isActive = path === '/skin/' ? pathname === '/skin' : pathname === path || pathname.startsWith(path + '/')
    return { target: path, isActive }
}

export type TopNavKey = typeof TOP_NAV_ITEMS[number]['key']
export type PetNavKey = typeof PET_NAV_ITEMS[number]['key']
export type SpaceNavKey = typeof SPACE_NAV_ITEMS[number]['key']
export type SkinNavKey = typeof SKIN_NAV_ITEMS[number]['key']
export type FigureNavKey = typeof FIGURE_NAV_ITEMS[number]['key']
export type PublicNavKey = typeof PUBLIC_NAV_ITEMS[number]['key']

// Keep NAV_ITEMS for backward compatibility
export const NAV_ITEMS = SKIN_NAV_ITEMS
export type NavKey = SkinNavKey
