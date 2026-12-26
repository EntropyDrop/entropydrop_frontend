import type { PetHost } from './petHost'
import { useEffect, useRef, type ChangeEvent } from 'react'
import { Icon } from '@iconify/react'
import type { PetLocale } from './petLocaleHelpers'
import type { PetSpecies } from '../../utils/petRoute'
import type { PetConfigUnion } from './PetViewportStage'
import { downloadPetProject, MAX_PROJECT_BYTES, parsePetProject, type PetProject } from './petProject'

interface PetFilesProps {
    fixedSpecies?: PetSpecies
    host?: PetHost
    species: PetSpecies
    pet: PetConfigUnion
    labels: PetLocale['files']
    onOpen: (project: PetProject) => void
    announce: (message: string) => void
}

export function PetFiles({ host, species, pet, labels, onOpen, announce, fixedSpecies }: PetFilesProps) {
    const fileInput = useRef<HTMLInputElement>(null)
    const revision = useRef(0)
    // Ignore late reads after another file, an edit, a route change or unmount.
    useEffect(() => () => { revision.current++ }, [pet, species])

    async function openFile(event: ChangeEvent<HTMLInputElement>) {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (!file) return
        const request = ++revision.current
        try {
            const project = file.size <= MAX_PROJECT_BYTES ? parsePetProject(await file.text()) : null
            if (request !== revision.current) return
            if (!project || (fixedSpecies && project.species !== fixedSpecies)) return announce(labels.invalid)
            onOpen(project)
            announce(labels.opened)
        } catch {
            if (request === revision.current) announce(labels.invalid)
        }
    }

    async function saveFile() {
        try {
            if (host) {
                const name = `${species === 'cat' ? 'voxelcat' : 'voxelpup'}-${pet.preset}.json`
                const data = new TextEncoder().encode(JSON.stringify(pet, null, 2))
                return announce(await host.exportFile(name, data.buffer))
            }
            downloadPetProject(species, pet)
            announce(labels.saved)
        } catch {
            announce(labels.saveFailed)
        }
    }

    return (
        <div className="pet-files" role="group" aria-label={labels.title}>
            <input ref={fileInput} type="file" accept=".json,application/json" onChange={openFile} hidden />
            <button type="button" className="pet-tool-btn" title={labels.open} onClick={() => fileInput.current?.click()}>
                <Icon icon="pixelarticons:folder" aria-hidden="true" className="text-base" />
                <span>{labels.open}</span>
            </button>
            <button type="button" className="pet-tool-btn" title={labels.save} onClick={saveFile}>
                <Icon icon="pixelarticons:save" aria-hidden="true" className="text-base" />
                <span>{labels.save}</span>
            </button>
        </div>
    )
}
