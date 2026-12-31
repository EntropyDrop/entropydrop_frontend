import { analyticsPath, analyticsUrl, channelOf, channels, eventProperties, sanitizePayload, type Properties } from './analyticsPolicy'
import { chunkFailure, chunkReason } from './chunkFailure'

type Item = { name?: string, data?: Properties, url: string, referrer: string }
let site = ''
let enabled = false
let loaded = false
let audience = 'pending'
let offlineChain: Promise<void> | undefined
let language = ''
let landing = ''
let previous = ''
let source = 'direct'
let motive = ''
let motiveAt = 0
let entry = 'direct'
let editorEntry = 'direct'
let navClick = false
const queue: Item[] = []
const recent = new Set<string>()

export function optedOut() {
    try {
        return Boolean((navigator as Navigator & {globalPrivacyControl?: boolean}).globalPrivacyControl ||
            ['1','yes'].includes(navigator.doNotTrack || '') || localStorage.getItem('umami.disabled') || navigator.webdriver)
    } catch { return true }
}

export function canMeasure() {
    return enabled && audience !== 'excluded' && !optedOut() && !!analyticsPath(location.pathname)
}

function firstSource() {
    const current = channelOf(location.search, document.referrer)
    // Same tab only, no device or visitor identifiers. Keep the first channel across sign-in/Checkout.
    try {
        const key = 'ed.entry.v1'
        const saved = JSON.parse(sessionStorage.getItem(key) || 'null')
        if (saved && channels.includes(saved.value) && saved.until > Date.now() && saved.until <= Date.now() + 1800000) return saved.value
        sessionStorage.setItem(key, JSON.stringify({ value: current, until: Date.now() + 1800000 }))
    } catch { /* storage is optional */ }
    return current
}

export function entryChannel(): string { return source }

function flush() {
    if (!loaded || !window.umami || audience === 'pending' || document.hidden || !canMeasure()) return
    for (const item of queue.splice(0)) dispatch(item)
}

function dispatch(item: Item) {
    if (item.name?.endsWith('_login_gate') && audience !== 'guest') return
    const context = { channel: source, membership: audience, language }
    const send = () => {
        try {
            if (!canMeasure() || audience === 'pending') return
            const result = window.umami?.track(base => ({
                ...base, ...item,
                ...(item.name ? { data: { ...item.data, ...context } } : {}),
            }))
            if (result) return Promise.resolve(result).catch(() => {})
        } catch { /* Telemetry must never break a user action. */ }
    }
    // The offline summary arrives in one batch. Keep ready before five-minute play.
    if (item.data?.source === 'offline_return') {
        offlineChain = offlineChain ? offlineChain.then(send) : send()
    } else void send()
}

// SPA cleanup can run after location has changed. Keep the summary on the
// editor route. Umami uses keepalive, so the final event can go out on hide
// without flushing unrelated queued events or bypassing the audience gate.
export function finishEditorSession(summary: { changes: string, undos: string }) {
    if (!canMeasure()) return
    const item = { name: 'skin_editor_session', data: eventProperties({ entry: editorEntry, ...summary }), url: '/skin/edit', referrer: '' }
    if (loaded && audience !== 'pending' && window.umami) dispatch(item)
    else enqueue(item)
}

function enqueue(item: Item) {
    if (queue.length >= 64) queue.shift()
    queue.push(item)
    flush()
}

export function setAnalyticsAudience(group: string, lang: string) {
    if (!enabled) return
    audience = group
    language = lang
    if (group === 'excluded' || !canMeasure()) {
        queue.length = 0
        previous = ''
        return
    }
    flush()
}

export function recordPage() {
    if (!canMeasure()) return
    const url = analyticsUrl(location.href, location.origin)
    if (!url || url.split('?')[0] === previous.split('?')[0]) return
    const from = previous.split('?')[0]
    if (from.startsWith('/public/blog/') && ['/skin/generate','/pet/generate'].includes(url)) {
        track('blog_generate', { target: url })
    }
    if (navClick) entry = 'nav'
    else if (from === '/') entry = 'home'
    else if (from.startsWith('/public/blog/')) entry = 'blog'
    else if (from === '/skin' || from === '/pet/discover') entry = 'discovery'
    else if (!from && /[?&](view|id)=/.test(location.search)) entry = 'share'
    else if (from) entry = 'other'
    if (url.split('?')[0] === '/skin/edit') editorEntry = entry
    navClick = false
    enqueue({ url, referrer: previous || landing })
    previous = url
}

export function track(name: string, props: Properties = {}) {
    if (!canMeasure()) return
    const data = eventProperties(props)
    if (name === 'credits_insufficient' || name === 'pro_gate_view' || name === 'skin_pro_click') {
        motive = name === 'credits_insufficient' ? 'credits' : data.placement === 'queue' ? 'priority'
            : data.placement === 'visibility' ? 'private' : String(data.reason ?? data.placement ?? '')
        if (['guest', 'print', 'origami'].includes(motive)) motive = 'voluntary'
        motiveAt = Date.now()
    }
    if (['pricing_view','checkout_start','credits_pack_select','pro_plan_select'].includes(name)) {
        data.motive = motive && Date.now() - motiveAt < 1800000 ? motive : 'voluntary'
    }
    const url = analyticsUrl(location.href, location.origin)
    enqueue({ name, url, referrer: previous || landing, data: { entry, ...data } })
}

export function trackOnce(name: string, localKey: string | number, props: Properties = {}) {
    if (!canMeasure()) return
    const key = name + ':' + localKey
    if (recent.has(key)) return
    if (recent.size >= 512) recent.delete(recent.values().next().value!)
    recent.add(key)
    track(name, props)
}

export function installAnalytics(website: string | undefined, scriptUrl: string | undefined, dev = false) {
    if (enabled || !website || !scriptUrl || optedOut()) return
    const production = ['entropydrop.com','www.entropydrop.com'].includes(location.hostname) &&
        location.protocol === 'https:' && scriptUrl === 'https://analytics.entropydrop.com/script.js'
    if (!production && !(dev && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/script\.js$/.test(scriptUrl))) return
    site = website
    enabled = true
    landing = analyticsUrl(document.referrer, location.origin, true)
    if (analyticsPath(location.pathname)) source = firstSource()
    window.edBeforeSend = (type, payload) => {
        if (audience === 'pending' || !canMeasure()) return false
        return sanitizePayload(type, payload, location.origin, site)
    }
    const script = document.createElement('script')
    script.async = true
    script.referrerPolicy = 'no-referrer'
    script.src = scriptUrl
    script.setAttribute('data-website-id', site)
    script.setAttribute('data-before-send', 'edBeforeSend')
    script.setAttribute('data-auto-pageview', 'false')
    script.setAttribute('data-exclude-hash', 'true')
    script.setAttribute('data-exclude-search', 'true')
    script.setAttribute('data-do-not-track', 'true')
    script.setAttribute('data-performance', 'true')
    script.onload = () => { loaded = true; flush() }
    script.onerror = () => { enabled = false; queue.length = 0 }
    document.head.appendChild(script)
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('error', event => {
        const el = event.target
        if (el instanceof HTMLScriptElement && el.src.startsWith('https://accounts.google.com/')) return
        const reason = el instanceof HTMLScriptElement ? 'script' : el instanceof HTMLLinkElement && el.rel === 'stylesheet' ? 'style'
            : el instanceof HTMLImageElement ? 'image' : el instanceof HTMLVideoElement ? 'video' : ''
        if (reason && el !== script) trackOnce('resource_failed', location.pathname + reason, { reason })
    }, true)
    const chunkError = (error: unknown) => {
        const failure = chunkReason(error)
        trackOnce('resource_failed', location.pathname + ':chunk:' + failure, { reason: 'chunk', failure })
    }
    window.addEventListener('vite:preloadError', event => chunkError(event.payload))
    window.addEventListener('unhandledrejection', event => {
        if (chunkFailure(event.reason) !== 'unknown') chunkError(event.reason)
    })
    document.addEventListener('click', e => {
        if (e.target instanceof Element && e.target.closest('nav a,header a')) navClick = true
    }, true)
}

// A tab may reload or retry the same Checkout return. Only retain a short digest
// locally for deduplication. The Stripe reference is never sent to the tracker.
export async function trackCheckout(event: 'checkout_confirmed' | 'checkout_start', id: string, data: Properties) {
    if (!canMeasure()) return
    // Starts must be queued synchronously before the document redirects to Stripe.
    if (event === 'checkout_start') return trackOnce(event, id, data)
    try {
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id))
        const key = 'ed.confirmed.' + Array.from(new Uint8Array(hash).slice(0,12)).join('.')
        if (sessionStorage.getItem(key)) return
        sessionStorage.setItem(key,'1')
    } catch { /* Fall back to page-local deduplication. */ }
    trackOnce(event, id, data)
}
