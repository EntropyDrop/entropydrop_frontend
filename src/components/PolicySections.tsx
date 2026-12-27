import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

interface PolicySection {
    anchor?: string
    title: string
    content: string
}

export function PolicySections({ sections }: { sections: readonly PolicySection[] }) {
    const { hash } = useLocation()

    // The policy scrolls inside a fixed panel. Reposition when the preferred locale loads.
    useEffect(() => {
        if (!hash) return
        let id = hash.slice(1)
        try { id = decodeURIComponent(id) } catch { /* use the raw fragment */ }
        document.getElementById(id)?.scrollIntoView()
    }, [hash, sections])

    return sections.map(section => (
        <section key={section.title} id={section.anchor} className="scroll-mt-20">
            <h2 className="text-xl font-bold mb-4">{section.title}</h2>
            <p className="text-gray-800 whitespace-pre-wrap text-base">{section.content}</p>
        </section>
    ))
}
