import { useSearchParams } from 'react-router-dom'
import type { LangData } from '../../constants/lang'
import { DetailsGhost, PreviewGhost } from '../../components/DetailSkeleton'
import { Dialog } from './Dialog'
import './library.css'

// Deep links can precede both the library chunk and the signed-in viewer.
export default function PendingDetail({ current }: { current: LangData }) {
    const [params, setParams] = useSearchParams()
    const close = () => {
        const next = new URLSearchParams(params)
        next.delete('view')
        setParams(next, { replace: true })
    }
    return <Dialog current={current} title={current.mcmodal.loading} close={close} preview={<PreviewGhost pet />}>
        <div className="vp-detail-info overflow-hidden"><DetailsGhost label={current.mcmodal.loading} /></div>
    </Dialog>
}
