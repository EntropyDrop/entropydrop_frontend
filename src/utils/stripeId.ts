// Match the API's opaque, path-safe Stripe references. Never infer an object type from its ID.
export const STRIPE_ID_LENGTH = 255

export function isStripeId(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= STRIPE_ID_LENGTH && !/[^a-zA-Z0-9_-]/.test(value)
}
