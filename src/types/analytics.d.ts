export {}

declare global {
    interface Window {
        edBeforeSend?: (type: string, payload: Record<string, unknown>) => Record<string, unknown> | false
        umami?: {
            track: {
                (eventName: string, eventData?: Record<string, unknown>): void | Promise<void>
                (customPayload: (props: Record<string, unknown>) => Record<string, unknown>): void | Promise<void>
            }
        }
    }
}
