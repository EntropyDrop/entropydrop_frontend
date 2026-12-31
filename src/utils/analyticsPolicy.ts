import { petAnalyticsValues } from './petAnalyticsValues'

// Only stable public routes may become page titles, referrers or analytics URLs.
export const pages = new Set(('/ /skin /skin/generate /skin/edit /skin/collection /skin/orders /profile /credits /pro ' +
    '/public/about /public/blog /public/financials /public/fixed-assets /public/ledger ' +
    '/public/blog/architecture /public/blog/root-trust-governance /public/blog/skin-reconstruction /public/blog/skingen ' +
    '/skin/privacy /skin/tos /skin/refund-policy /pet/discover /pet/mine /pet/generate /pet/cat /pet/dog /pet/apps ' +
    '/figure/3dprint /figure/origami /figure/3dprint/pet /figure/origami/pet /figure/showcase /figure/videos /figure/discussions ' +
    '/space/intro /space/login /space/offline').split(' '))

export function analyticsPath(pathname: string) {
    const path = pathname.replace(/\/+$/, '') || '/'
    if (pages.has(path)) return path
    if (/^\/pet\/[^/]+$/.test(path)) return '/pet/:userId'
    if (/^\/skin\/collection\/[^/]+$/.test(path)) return '/skin/collection/:userId'
    if (/^\/skin\/collection\/[^/]+\/[^/]+$/.test(path)) return '/skin/collection/:userId/:collectionId'
    return ''
}

export const networks: Record<string, string[]> = {
    google: ['google.com','google.co.jp','google.co.uk','google.de','google.fr','google.es','google.com.hk','google.com.tw'],
    bing: ['bing.com'], youtube: ['youtube.com','youtu.be'], tiktok: ['tiktok.com'], reddit: ['reddit.com'],
    x: ['x.com','twitter.com','t.co'], facebook: ['facebook.com','fb.com'], instagram: ['instagram.com'],
    discord: ['discord.com','discord.gg'], github: ['github.com'], bilibili: ['bilibili.com','b23.tv'],
    xiaohongshu: ['xiaohongshu.com','xhslink.com'], chatgpt: ['chatgpt.com','chat.openai.com'],
    baidu: ['baidu.com'], douyin: ['douyin.com'], pinterest: ['pinterest.com'], yahoo: ['yahoo.com'],
}
export const channels = [...Object.keys(networks), 'other','direct']

export function channelOf(search: string, referrer: string) {
    const campaign = new URLSearchParams(search).get('utm_source')?.toLowerCase()
    if (campaign) return campaign === 'twitter' ? 'x' : Object.hasOwn(networks, campaign) ? campaign : 'other'
    if (!referrer) return 'direct'
    try {
        const { hostname } = new URL(referrer)
        if (/(^|\.)(entropydrop\.com|stripe\.com)$/.test(hostname)) return 'direct'
        return Object.entries(networks).find(([, hosts]) =>
            hosts.some(host => hostname === host || hostname.endsWith('.' + host)))?.[0] ?? 'other'
    } catch { return 'other' }
}

export const campaignMedium = /^(video|social|organic|cpc|paid|post|referral|email|banner|shorts|link|qr)$/
export const campaignLabel = /^(photo_to_pet|photo_to_skin|image_to_skin|text_to_skin|skin|pet|pets|space|figure|origami|3dprint|codex|blog|husky|cat|dog|demo|launch|tutorial|showcase|short|video|post|bio|homepage|pro|credits)(_[a-z]|_\d{1,3})?$/
// Do not accept arbitrary UTM text, even if it looks like a slug.
function campaignQuery(search: URLSearchParams) {
    const clean = new URLSearchParams()
    if (search.has('utm_source')) clean.set('utm_source', channelOf(search.toString(), ''))
    const medium = search.get('utm_medium')?.toLowerCase()
    if (medium && campaignMedium.test(medium)) clean.set('utm_medium', medium)
    for (const key of ['utm_campaign','utm_content']) {
        const value = search.get(key)?.toLowerCase()
        if (value && campaignLabel.test(value)) clean.set(key, value)
    }
    return clean.size ? '?' + clean.toString() : ''
}

export function analyticsUrl(input: unknown, origin: string, isReferrer = false): string {
    if (!input || typeof input !== 'string') return ''
    try {
        const url = new URL(input, origin)
        if (url.origin !== origin) {
            if (!isReferrer || !/^https?:$/.test(url.protocol)) return ''
            const host = networks[channelOf('', url.href)]?.[0]
            return host ? 'https://' + host + '/' : ''
        }
        const path = analyticsPath(url.pathname)
        return path && (isReferrer ? path : path + campaignQuery(url.searchParams))
    } catch { return '' }
}

export const events = new Set((
    'login_success login_failed home_view home_click carousel_view carousel_click blog_read blog_generate resource_failed resource_recovered ' +
    'credits_insufficient pro_gate_view pricing_view credits_pack_select pro_plan_select checkout_start checkout_confirmed checkout_cancel checkout_pending checkout_failed ' +
    'skin_login_gate skin_upload skin_generate_submit skin_generate_accepted skin_generate_ready skin_generate_failed skin_result_view skin_queue_hint skin_pro_click ' +
    'skin_detail skin_download skin_edit skin_remix skin_like skin_collect skin_share skin_feedback skin_search skin_use ' +
    'skin_editor_change skin_editor_undo skin_editor_session skin_editor_save skin_editor_export skin_figure_ready skin_figure_failed skin_figure_download skin_figure_adjust skin_preview_failed skin_preview_recovered ' +
    'pet_login_gate pet_upload pet_upload_failed pet_generate pet_generate_failed pet_result_view pet_workshop pet_edit pet_save pet_remix pet_detail pet_like pet_share pet_primary ' +
    'pet_motion pet_expression pet_export pet_app_download pet_preview_failed pet_use space_world_select space_launch space_ready space_load_failed space_play_5m space_play_duration'
).split(' '))

const phaseSeconds = 'lt1 1to3 3to5 5to15 15to30 30to60 60to120 120to300 gte300'
const editCounts = '0 1 2to5 6to20 21to50 gte51'
export const enums: Record<string, string> = {
    queue_wait: phaseSeconds, processing: phaseSeconds, poll_delay: phaseSeconds, result_load: phaseSeconds,
    undos: editCounts, changes: editCounts,
    failure: 'offline css module context texture render animation unknown',
    product: 'skin pet space figure credits pro order',
    tier: 'free pro_plus pro_max', days: '31 93 372', pack: '5 10 20 50',
    motive: 'private commercial priority credits model voluntary', membership: 'guest free pro-plus pro-max pro',
    channel: channels.join(' '), language: 'en zh-hans zh-hant ja ko fr es ru de',
    placement: 'overview loop skin pet space figure closing model visibility queue guest print origami commercial header',
    mode: 'text image edit online offline manual photo', queue: 'unknown none short long', repeat: 'yes no',
    wait: 'lt15 15to30 30to60 60to120 gte120', visibility: 'public private', rating: 'good bad', view: '3d list',
    source: 'discovery_3d discovery_list generated history collection editor other home local linked workshop preview pet offline_return',
    reason: 'credits access rate_limit request task upload invalid_image busy unavailable limit insufficient_credits pro_required generation invalid_result private commercial model priority webgpu bootstrap login world config google script image style chunk video font',
    results: 'empty found', action: 'download collect edit primary export purchase upgrade',
    stage: 'import loadFailed invalidSkin buildFailed exportFailed', setting: 'model layer overlay guide', kind: 'print origami', species: 'dog cat', platform: 'macos windows android codex ios',
    format: 'stl svg png glb obj paper codex_zip codex_install', world: 'aether-archipelago nature copper-metropolis',
    duration: 'lt1m 1to5m 5to15m 15to30m gte30m', entry: 'home nav blog discovery share direct other',
}
export type Properties = Record<string, unknown>
export function eventProperties(data: unknown) {
    const safe: Record<string, string|number> = {}
    if (!data || typeof data !== 'object') return safe
    for (const [key, value] of Object.entries(data)) {
        if (typeof value !== 'string' && typeof value !== 'number') continue
        if (key === 'target' && typeof value === 'string' && pages.has(value)) safe[key] = value
        if (key === 'model' && typeof value === 'string' && /^(v\d{2,4}[a-z]?|unknown)$/.test(value)) safe[key] = value
        if (Object.hasOwn(enums,key) && enums[key].split(' ').includes(String(value))) safe[key] = value
        if (Object.hasOwn(petAnalyticsValues,key) && petAnalyticsValues[key].includes(String(value))) safe[key] = value
    }
    return safe
}

export function sanitizePayload(type: string, payload: Properties, origin: string, website: string): Properties | false {
    if (type !== 'event' && type !== 'performance') return false
    const url = analyticsUrl(payload.url, origin)
    if (!url || payload.website !== website) return false
    const safe: Properties = { website, hostname: new URL(origin).hostname, url, title: url.split('?')[0],
        referrer: analyticsUrl(payload.referrer, origin, true) }
    if (typeof payload.screen === 'string' && /^\d{1,5}x\d{1,5}$/.test(payload.screen)) safe.screen = payload.screen
    if (typeof payload.language === 'string' && /^[a-z]{2,3}(-[a-z]{2,4}){0,2}$/i.test(payload.language)) safe.language = payload.language
    if (type === 'performance') {
        for (const key of ['ttfb','fcp','lcp','cls','inp','duration']) {
            const value = payload[key]
            if (typeof value === 'number' && Number.isFinite(value) && value >= 0) safe[key] = value
        }
    } else if (payload.name !== undefined) {
        if (typeof payload.name !== 'string' || !events.has(payload.name)) return false
        safe.name = payload.name
        safe.data = eventProperties(payload.data)
    }
    return safe
}
