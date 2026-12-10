import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(scriptDir, '..')
const source = path.resolve(rootDir, '../entropydrop_space/dist/offline')
const destination = path.join(rootDir, 'dist', 'space', 'offline')

if (!fs.existsSync(source)) {
  throw new Error(`Offline Space build output is missing: ${source}`)
}

const sourceIndex = path.join(source, 'index.html')
if (!fs.existsSync(sourceIndex)) {
  throw new Error(`Offline Space index.html is missing: ${sourceIndex}`)
}

const indexHtml = fs.readFileSync(sourceIndex, 'utf8')
if (!indexHtml.includes("connect-src 'self' blob:") || indexHtml.includes('Verifying EntropyDrop account')) {
  throw new Error('Offline Space bundle failed self-contained CSP/entry verification.')
}

fs.rmSync(destination, { recursive: true, force: true })
fs.mkdirSync(path.dirname(destination), { recursive: true })
fs.cpSync(source, destination, { recursive: true })

console.log(`Merged Offline Space into frontend artifact: ${destination}`)
