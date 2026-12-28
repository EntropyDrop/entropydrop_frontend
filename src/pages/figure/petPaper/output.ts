import { downloadUrl } from '../print/download'
import { renderSheet, type PaperSheet, type SheetLabels } from './nets'

export type Page = { sheet: PaperSheet; labels: SheetLabels }
const printResolution = 300 / 25.4

export async function downloadPage(page: Page, index: number) {
    const canvas = renderSheet(page.sheet, page.labels, printResolution)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    canvas.width = 0
    if (!blob) throw new Error('PNG encoding failed')
    const url = URL.createObjectURL(blob)
    try { downloadUrl(url, 'EntropyDrop-Pet-A4-' + (index + 1) + '.png') }
    finally { window.setTimeout(() => URL.revokeObjectURL(url), 30000) }
}

// Isolate the A4 pages from the site shell and its viewport/scroll rules.
// Use a live (offscreen) document: display:none frames may print blank pages.
export function printPages(pages: Page[]) {
    const frame = document.createElement('iframe')
    frame.title = pages[0].labels.title
    frame.tabIndex = -1
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText = 'position:fixed;left:-220mm;top:0;width:210mm;height:297mm;border:0;pointer-events:none'
    document.body.appendChild(frame)
    try {
        const doc = frame.contentDocument!
        const target = frame.contentWindow!
        const style = doc.createElement('style')
        style.textContent = `
            @page { size: A4; margin: 0; }
            html, body { margin: 0; padding: 0; }
            canvas { display: block; width: 210mm; height: 297mm; break-inside: avoid; }
            canvas + canvas { break-before: page; }
        `
        doc.head.appendChild(style)
        doc.title = frame.title
        for (const { sheet, labels } of pages) doc.body.appendChild(renderSheet(sheet, labels, printResolution))
        target.addEventListener('afterprint', () => window.setTimeout(() => frame.remove(), 0), { once: true })
        target.print()
        return frame
    } catch (error) {
        frame.remove()
        throw error
    }
}
