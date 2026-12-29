import { jsPDF } from 'jspdf'
import { getPdfLang, type LangData } from '../constants/lang'

export interface OrderReceipt {
    orderId: string
    paidAt?: string | null
    status: string
    showOriginalAmount: boolean
    checkedAt?: string
    refunded?: number
    pending?: number
    isPhysical?: boolean
    stripeSessionId?: string | null
    stripePaymentIntentId?: string | null
    stripeInvoiceId?: string | null
    tax?: number
    taxIncluded?: boolean
    items: { name: string; quantity: number; unitPrice: number; subtotal: number }[]
    itemsSubtotal?: number
    shipping?: number
    discount?: number
    total: number
}

const margin = 18
const numberFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const money = (amount: number) => `${numberFormat.format(amount)} USD`
const fontFile = 'fusion-pixel-12px-proportional-zh_hans.ttf'
const MERCHANT_NAME = 'EntropyDrop LLC'
const MERCHANT_ADDRESS = '30 N Gould St Ste N, Sheridan, WY 82801, USA'

function paymentTime(value: string) {
    const date = new Date(/(?:Z|[+-]\d\d:\d\d)$/i.test(value) ? value : `${value}Z`)
    return Number.isNaN(date.getTime()) ? null : `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

export async function createOrderReceipt(receipt: OrderReceipt, current: LangData, signal?: AbortSignal) {
    const labels = current.orders.receipt
    const pdf = new jsPDF({ format: 'a4', unit: 'mm', compress: true, putOnlyUsedFonts: true })
    pdf.setProperties({ title: labels.title, author: MERCHANT_NAME })
    pdf.setLanguage(getPdfLang(current.lang))
    let font = 'helvetica'
    const needsUnicodeFont = current.lang !== 'en'
        || /[^\u0020-\u007e]/.test(receipt.status)
        || receipt.items.some(item => /[^\u0020-\u007e]/.test(item.name))
    if (needsUnicodeFont) {
        const response = await fetch(`/fonts/${fontFile}`, { signal })
        if (!response.ok) throw new Error('Receipt font unavailable')
        const bytes = new Uint8Array(await response.arrayBuffer())
        const chunks: string[] = []
        for (let offset = 0; offset < bytes.length; offset += 8192) {
            chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)))
        }
        pdf.addFileToVFS(fontFile, chunks.join(''))
        font = 'FusionPixel'
        pdf.addFont(fontFile, font, 'normal')
    }

    const right = pdf.internal.pageSize.getWidth() - margin
    const bottom = pdf.internal.pageSize.getHeight() - 26
    const quantityX = 122
    const unitX = 157
    let y = 0

    function pageHeader() {
        pdf.setFillColor('#285335').rect(margin, margin, 14, 1.5, 'F')
        pdf.setFont(font, 'normal').setFontSize(11).setTextColor('#285335')
        pdf.text(MERCHANT_NAME, margin, 26)
        pdf.setFontSize(8.5).setTextColor('#4b5a50')
        pdf.text(MERCHANT_ADDRESS, margin, 31)
        pdf.setFontSize(24).setTextColor('#18241b').text(labels.title, margin, 42)
        pdf.setFontSize(10).setTextColor('#4b5a50').text(`${current.orders.orderId}  ${receipt.orderId}`, right, 26, { align: 'right' })
        y = 54
    }

    function detailsRow(label: string, value: string) {
        const valueX = margin + 53
        pdf.setFontSize(10).setTextColor('#4b5a50').text(label, margin, y)
        const lines = pdf.splitTextToSize(value, right - valueX) as string[]
        pdf.setTextColor('#18241b').text(lines, valueX, y)
        y += 6 * lines.length
    }

    function itemsHeader() {
        pdf.setFillColor('#edf4ef').rect(margin, y, right - margin, 10, 'F')
        pdf.setFontSize(10).setTextColor('#285335')
        pdf.text(labels.description, margin + 3, y + 6.5)
        pdf.text(current.orders.quantity, quantityX, y + 6.5, { align: 'right' })
        pdf.text(labels.unitPrice, unitX, y + 6.5, { align: 'right' })
        pdf.text(labels.amount, right - 3, y + 6.5, { align: 'right' })
        y += 17
    }

    pageHeader()
    detailsRow(labels.paymentStatus, receipt.status)
    const checked = receipt.checkedAt && paymentTime(receipt.checkedAt)
    if (checked) detailsRow(current.checkout.verifiedAt, checked)
    if (receipt.refunded) detailsRow(current.checkout.refundedAmount, money(receipt.refunded))
    if (receipt.pending) detailsRow(current.checkout.pendingAmount, money(receipt.pending))
    const paidAt = receipt.paidAt && paymentTime(receipt.paidAt)
    if (paidAt) detailsRow(current.orders.payTime, paidAt)
    detailsRow(labels.paymentMethod, 'Stripe')
    if (receipt.stripeSessionId) detailsRow(labels.stripeSession, receipt.stripeSessionId)
    if (receipt.stripePaymentIntentId) detailsRow(labels.stripePaymentIntent, receipt.stripePaymentIntentId)
    if (receipt.stripeInvoiceId) detailsRow(current.checkout.paidInvoice, receipt.stripeInvoiceId)
    if (receipt.isPhysical && labels.ddpNote) detailsRow(labels.fulfillment, labels.ddpNote)
    y += 6

    if (receipt.items.length) itemsHeader()
    for (const item of receipt.items) {
        const lines = pdf.splitTextToSize(item.name, quantityX - margin - 23) as string[]
        const height = 6 + lines.length * 5
        if (y + height > bottom) {
            pdf.addPage()
            pageHeader()
            itemsHeader()
        }
        pdf.setTextColor('#18241b').text(lines, margin + 3, y)
        pdf.text(String(item.quantity), quantityX, y, { align: 'right' })
        pdf.text(money(item.unitPrice), unitX, y, { align: 'right' })
        pdf.text(money(item.subtotal), right - 3, y, { align: 'right' })
        y += height
    }

    if (y + 38 > bottom) {
        pdf.addPage()
        pageHeader()
    }
    const totalRow = (label: string, value: string) => {
        pdf.text(label, margin + 89, y)
        pdf.text(value, right - 3, y, { align: 'right' })
        y += 6
    }
    pdf.setDrawColor('#d3ded5').line(margin, y - 4, right, y - 4)
    pdf.setFontSize(10).setTextColor('#4b5a50')
    y += 3
    if (receipt.itemsSubtotal != null) totalRow(labels.itemsSubtotal, money(receipt.itemsSubtotal))
    if (receipt.shipping != null) totalRow(current.orders.shippingFee, money(receipt.shipping))
    if (receipt.tax) totalRow(receipt.taxIncluded ? current.checkout.includedTax : current.checkout.taxAmount, money(receipt.tax))
    if (receipt.discount) totalRow(labels.discount, `-${money(receipt.discount)}`)
    y += 4
    pdf.setFontSize(13).setTextColor('#18241b')
    totalRow(receipt.showOriginalAmount ? labels.originalPayment : labels.totalPaid, money(receipt.total))

    const pages = pdf.getNumberOfPages()
    for (let page = 1; page <= pages; page++) {
        pdf.setPage(page).setFontSize(8.5).setTextColor('#4b5a50')
        pdf.text(`${MERCHANT_NAME} · ${MERCHANT_ADDRESS} · support@entropydrop.com`, margin, bottom + 9)
        pdf.text(`${page} / ${pages}`, right, bottom + 9, { align: 'right' })
    }
    return pdf
}
