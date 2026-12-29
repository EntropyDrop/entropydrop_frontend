// Mirrors the public USD catalog. Checkout always uses the server's price.
export const CREDIT_PACKS = [5, 10, 20, 50] as const
export const CREDIT_RATE = 10
export const PASS_PRICING = {
    pro_plus: { 31: 8, 93: 21, 372: 76 },
    pro_max: { 31: 20, 93: 54, 372: 192 },
} as const
export type DurationDays = keyof typeof PASS_PRICING.pro_plus
export const PRO_CYCLE_DAYS = 31
export const FREE_LOGIN_CREDITS = 10
export const PRO_CYCLE_CREDITS = {
    pro_plus: 100,
    pro_max: 300,
} as const satisfies Record<keyof typeof PASS_PRICING, number>
