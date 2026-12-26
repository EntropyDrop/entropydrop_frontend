import type { DogConfig } from '@entropydrop/voxel-pet/dog'
import type { CatConfig } from '@entropydrop/voxel-pet/cat'
import type { PetSpecies } from '../../utils/petRoute'

// The site uses browser storage and downloads. Embedded clients own both.
export interface PetHost {
    initial: { species: PetSpecies, dog: DogConfig, cat: CatConfig }
    save(species: PetSpecies, pet: DogConfig | CatConfig): Promise<void>
    exportFile(filename: string, data: ArrayBuffer): Promise<string>
    onFinish(flush: () => void): () => void
}
