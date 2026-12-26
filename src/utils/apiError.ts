const MAX_DETAIL_DEPTH = 4;
const LOCATION_PREFIXES = new Set(['body', 'query', 'path', 'header', 'cookie']);

function formatValidationLoc(loc: unknown): string {
    if (!Array.isArray(loc)) return '';
    const parts = loc
        .map(part => (typeof part === 'string' || typeof part === 'number' ? String(part).trim() : ''))
        .filter(Boolean);
    while (parts.length > 0 && LOCATION_PREFIXES.has(parts[0].toLowerCase())) {
        parts.shift();
    }
    return parts.join('.');
}

function extractFromRecord(value: Record<string, unknown>, depth: number): string | null {
    if (depth > MAX_DETAIL_DEPTH) return null;

    if (typeof value.message === 'string' && value.message.trim()) {
        return value.message.trim();
    }
    if (value.detail !== undefined) {
        const nested = extractApiErrorMessageOrNull(value.detail, depth + 1);
        if (nested) return nested;
    }
    if (typeof value.error === 'string' && value.error.trim()) {
        return value.error.trim();
    }
    if (typeof value.msg === 'string' && value.msg.trim()) {
        const msg = value.msg.trim();
        const field = formatValidationLoc(value.loc);
        if (field && !msg.toLowerCase().startsWith(`${field.toLowerCase()}:`)) {
            return `${field}: ${msg}`;
        }
        return msg;
    }
    if (typeof value.code === 'string' && value.code.trim()) {
        return value.code.trim();
    }
    return null;
}

function extractApiErrorMessageOrNull(detail: unknown, depth: number): string | null {
    if (depth > MAX_DETAIL_DEPTH || detail == null) return null;

    if (typeof detail === 'string') {
        const trimmed = detail.trim();
        return trimmed || null;
    }

    if (Array.isArray(detail)) {
        const messages: string[] = [];
        for (const item of detail) {
            const extracted = extractApiErrorMessageOrNull(item, depth + 1);
            if (extracted && !messages.includes(extracted)) {
                messages.push(extracted);
            }
        }
        return messages.length > 0 ? messages.join('; ') : null;
    }

    if (typeof detail === 'object') {
        return extractFromRecord(detail as Record<string, unknown>, depth);
    }

    return null;
}

export function extractApiErrorMessage(detail: unknown, fallback: string): string {
    return extractApiErrorMessageOrNull(detail, 0) ?? fallback;
}
