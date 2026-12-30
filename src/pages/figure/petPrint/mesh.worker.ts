import { getManifold } from '../../../lib/minefigure/web_model/src/manifoldRuntime'
import { buildPetMesh, type PrintBlocks } from './mesh'

self.onmessage = ({ data }: MessageEvent<PrintBlocks>) => {
    getManifold().then(wasm => buildPetMesh(wasm, data)).then(
        mesh => self.postMessage(mesh, { transfer: [mesh.positions.buffer, mesh.triangles.buffer, mesh.colors.buffer] }),
        () => self.postMessage(null),
    )
}
