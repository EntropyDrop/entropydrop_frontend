import { presetDog, readDogJSON } from '@entropydrop/voxel-pet/dog'
import { presetCat, readCatJSON } from '@entropydrop/voxel-pet/cat'
import { PET_BRAND } from '../../src/constants/petBrand'
import type { PetHost } from '../../src/pages/pet/petHost'

type Request = Record<string, string | number>
export type Snapshot = { version: 1, epoch: number, species: 'dog' | 'cat', dog: string, cat: string }
type Rpc = (message: Request) => Promise<unknown>
declare global {
    interface Window {
        webkit?: { messageHandlers?: { voxelPet?: { postMessage: Rpc } } }
        voxelPetNative?: { invoke: Rpc, receive: (handle: (s: Snapshot) => void) => void }
        VoxelPetAndroid?: { postMessage(text: string): void }
        voxelPetReply?: (id: number, reply: unknown, error?: string) => void
        voxelPetEditor?: { receive: (s: Snapshot) => void, finish: () => void }
    }
}

function transport(): Rpc | undefined {
    const apple = window.webkit?.messageHandlers?.voxelPet
    if (apple) return message => apple.postMessage(message)
    if (window.voxelPetNative) return window.voxelPetNative.invoke
    const android = window.VoxelPetAndroid
    if (!android) return
    let seq = 0
    const pending = new Map<number, (reply: unknown, error?: string) => void>()
    window.voxelPetReply = (id, reply, error) => {
        pending.get(id)?.(reply, error)
        pending.delete(id)
    }
    return message => new Promise((resolve, reject) => {
        const id = ++seq
        pending.set(id, (reply, error) => error ? reject(new Error(error)) : resolve(reply))
        try { android.postMessage(JSON.stringify({ id, ...message })) }
        catch (error) { pending.delete(id); reject(error) }
    })
}

export async function connect(render: (host: PetHost | undefined, epoch: number) => void,
                              receipts: readonly [string, string]) {
    const rpc = transport()
    if (!rpc) return render(undefined, 0) // browser preview
    let latest = -1
    let finish: (() => void) | undefined
    const call = (msg: Request) => rpc({ version: 1, ...msg })
    function receive(snapshot: Snapshot) {
        const { epoch, species } = snapshot
        if (snapshot.version !== 1 || !Number.isSafeInteger(epoch) || !['dog', 'cat'].includes(species)) {
            throw new Error(`Incompatible ${PET_BRAND} host`)
        }
        if (epoch <= latest) return
        const dog = snapshot.dog ? readDogJSON(snapshot.dog) : presetDog('corgi')
        const cat = snapshot.cat ? readCatJSON(snapshot.cat) : presetCat('orange-tabby')
        if (!dog || !cat) throw new Error('Invalid pet save')
        latest = epoch
        render({
            initial: { species, dog, cat },
            onFinish(fn) {
                finish = fn
                return () => { if (finish === fn) finish = undefined }
            },
            async save(kind, pet) {
                if (epoch !== latest) return
                const result = await call({ type: 'save', epoch, species: kind, json: JSON.stringify(pet) })
                if (result !== 'saved' && epoch === latest) throw new Error('Save failed')
            },
            async exportFile(filename, data) {
                const bytes = new Uint8Array(data)
                let binary = ''
                for (let i = 0; i < bytes.length; i += 32768) {
                    binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
                }
                const result = await call({ type: 'exportFile', epoch, filename, base64: btoa(binary) })
                if (result === 'cancelled') return receipts[1]
                if (result !== 'saved') throw new Error('Export failed')
                return receipts[0]
            },
        }, epoch)
    }
    window.voxelPetEditor = { receive, finish: () => finish?.() }
    window.voxelPetNative?.receive(receive)
    receive(await call({ type: 'ready' }) as Snapshot)
}
