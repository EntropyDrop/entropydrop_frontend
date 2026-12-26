import { useLocation } from 'react-router-dom'
import { Footer } from '../components/Footer'
import { SEO } from '../components/SEO'
import type { LangData } from '../constants/lang'
import { resolveSpeciesFromLocation } from '../utils/petRoute'
import { PetWorkshop } from './PetWorkshop'

export function PetPage({ current }: { current: LangData }) {
    const location = useLocation()
    const cat = resolveSpeciesFromLocation(location.pathname, location.search) === 'cat'
    const copy = current.pet.seo
    return <PetWorkshop
        current={current}
        seo={<SEO title={cat ? copy.catTitle : copy.dogTitle} description={cat ? copy.catDescription : copy.dogDescription} />}
        footer={<Footer current={current} />}
    />
}
