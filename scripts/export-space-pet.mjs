// Refresh the standalone Space checkout's fallback from the same module the
// joint development server and production builds load directly.
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSpacePet } from './space-pet.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const out = resolve(root, process.argv[2] || '../entropydrop_space/client/vendor')
const { code } = await buildSpacePet()
await mkdir(out, { recursive: true })
await writeFile(resolve(out, 'voxel-pet.js'), code)
