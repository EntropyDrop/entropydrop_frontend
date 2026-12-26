// Storage can throw even when accessing the property in a restricted browser.
export function readLocal(key: string): string | null {
    try { return localStorage.getItem(key) } catch { return null }
}

export function savePreference(key: string, value: string): boolean {
    try {
        localStorage.setItem(key, value)
        return true
    } catch {
        return false
    }
}

export function removeLocal(key: string) {
    try { localStorage.removeItem(key) } catch { /* Storage is inaccessible. */ }
}
