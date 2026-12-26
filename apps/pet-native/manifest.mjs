import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import * as dog from '@entropydrop/voxel-pet/dog'
import * as cat from '@entropydrop/voxel-pet/cat'

const species = {}
for (const [kind, engine] of Object.entries({ dog, cat })) {
    species[kind] = {
        presets: Object.entries(engine.PRESETS).map(([id, { name }]) => ({ id, name })),
        motions: engine.ANIMATION_OPTIONS.map(([id]) => id).filter(id => id !== 'none'),
    }
}
const files = {}
for (const item of readdirSync('dist', { recursive: true, withFileTypes: true })) {
    if (!item.isFile()) continue
    const path = item.parentPath + '/' + item.name
    const name = path.slice('dist/'.length).replaceAll('\\', '/')
    files[name] = createHash('sha256').update(readFileSync(path)).digest('hex')
}
writeFileSync('dist/manifest.json', JSON.stringify({ version: 1, species, files }, null, 2) + '\n')
