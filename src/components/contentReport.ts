export const REPORT_EMAIL = 'support@entropydrop.com'

export interface ContentReportTarget {
    kind: 'skin' | 'pet'
    id: string
    name?: string
    url: string
    species?: 'dog' | 'cat'
    hasPublicReferenceImage?: boolean
}

export interface ContentReportReporter {
    id?: string | number | null
    username?: string | null
}

export interface ContentReportPayload {
    subject: string
    body: string
    copyText: string
    mailtoHref: string
}

export function buildContentReportPayload({
    target,
    reason,
    details = '',
    reporter,
    emailSubjectPrefix = 'Content Report',
}: {
    target: ContentReportTarget
    reason: string
    details?: string
    reporter?: ContentReportReporter | null
    emailSubjectPrefix?: string
}): ContentReportPayload {
    const trimmedName = target.name?.trim()
    const trimmedDetails = details.trim()
    const kindCode = target.kind === 'pet' ? 'Pet' : 'Skin'
    const typeValue = target.kind === 'pet' && target.species
        ? `Pet (${target.species})`
        : kindCode
    const reporterValue = reporter?.username
        ? `${reporter.username}${reporter.id != null && String(reporter.id).trim() !== '' ? ` (${reporter.id})` : ''}`
        : reporter?.id != null && String(reporter.id).trim() !== ''
            ? `User (${reporter.id})`
            : 'Guest'

    const subject = `${emailSubjectPrefix} - ${reason} (${kindCode} #${target.id})`

    const bodyLines = [
        `Type: ${typeValue}`,
        `ID: ${target.id}`,
        ...(trimmedName ? [`Name: ${trimmedName}`] : []),
        `URL: ${target.url}`,
        ...(target.kind === 'pet'
            ? [`Scope: ${target.hasPublicReferenceImage ? 'Pet appearance or public reference image' : 'Pet appearance / design'}`]
            : []),
        `Reason: ${reason}`,
        `Reporter: ${reporterValue}`,
        ...(trimmedDetails ? ['', `Details:\n${trimmedDetails}`] : []),
    ]

    const body = bodyLines.join('\n')
    const copyText = [`To: ${REPORT_EMAIL}`, `Subject: ${subject}`, '', body].join('\n')
    const mailtoHref = `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`

    return { subject, body, copyText, mailtoHref }
}
