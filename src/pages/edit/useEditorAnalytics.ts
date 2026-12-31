import { useEffect, useState } from 'react'
import { canMeasure, finishEditorSession, track } from '../../utils/analytics'

function bucket(count: number) {
    return count < 2 ? String(count) : count <= 5 ? '2to5' : count <= 20 ? '6to20' : count <= 50 ? '21to50' : 'gte51'
}

// One session covers a foreground editing period on one skin. Never retain the
// skin, an identifier, a timestamp, or the individual steps in an undo chain.
export function editorSession() {
    let changes = 0
    let undos = 0
    function finish() {
        if (!changes && !undos) return
        const summary = { changes: bucket(changes), undos: bucket(undos) }
        changes = undos = 0
        if (canMeasure()) finishEditorSession(summary)
    }
    function record(action: 'change' | 'undo') {
        if (!canMeasure()) {
            changes = undos = 0
            return
        }
        if (action === 'change') {
            if (++changes === 1) track('skin_editor_change')
        } else if (++undos === 1) track('skin_editor_undo')
    }
    return { record, finish }
}

export function useEditorAnalytics(textureUrl?: string) {
    const [session] = useState(editorSession)
    useEffect(() => {
        const hide = () => { if (document.hidden) session.finish() }
        window.addEventListener('pagehide', session.finish)
        document.addEventListener('visibilitychange', hide)
        return () => {
            window.removeEventListener('pagehide', session.finish)
            document.removeEventListener('visibilitychange', hide)
            session.finish()
        }
    }, [session, textureUrl])
    return session
}
