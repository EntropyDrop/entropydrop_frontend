// The custom product file download terms (including 3D printing) are Section 18 of the Terms of Service.
export const FIGURE_PRINT_TERMS = {
    path: '/skin/tos#custom-product-files',
    anchor: 'custom-product-files',
    // Re-display a dismissed download notice only if the download terms change.
    noticeVersion: '2026-12-18',
    // Old standalone page; it now redirects to `path`.
    legacyPath: '/figure/3dprint/terms',
} as const

export const TERMS_OF_SERVICE_VERSION = '2026-12-29'
export const PRIVACY_POLICY_VERSION = '2027-01-01'
export const REFUND_POLICY_VERSION = '2026-12-29'
export const FIGURE_DOWNLOAD_NOTICE_DISMISSED_KEY = 'figure_download_non_commercial_notice_dismissed'
