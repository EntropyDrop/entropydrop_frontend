// Shared by the Photo to Pet comparison and homepage artwork. Always pass
// the full presets so the renders match newly created workshop pets.
import { presetCat } from '@entropydrop/voxel-pet/cat'
import { presetDog, type DogConfig } from '@entropydrop/voxel-pet/dog'

export const designs = {
    ragdoll: presetCat('ragdoll'),
    shiba: {
        ...presetDog('shiba'), fur: 'plush', body: 'balanced', muzzle: 'regular',
        coat: '#242421', accent: '#ddcbb8', pattern: 'points', eyes: '#18181e',
        marks: { brows: '#ddcbb8', cheeks: '#eee6dd', muzzleFur: '#f1f2f4', chest: '#d6d2cb',
            ankles: '#d4aa86', paws: '#efeae0', innerEar: '#857a6c', bridge: '#6b615c' },
        markingMap: { face: ['CCCCCC','CBCCBC','..CC..','QB..BQ','QQ..QQ'], snout: ['CGC','MGM','M.M'],
            bib: ['CHHHHC','CCCCCC','HHCCHH','HHHHHH'], shoeR: ['CC','KK','PP'], shoeL: ['CC','KK','PP'] },
    } satisfies DogConfig,
} as const
