import { getCountryName } from '../constants/countries'

export interface ShippingSnapshot {
    recipient_name?: string
    country: string
    state?: string
    city?: string
    detail_address: string
    zip_code?: string
    phone: string
}

export function OrderShippingDetails({ address, lang, showCountryCode = false }: {
    address: ShippingSnapshot
    lang: string
    showCountryCode?: boolean
}) {
    const country = getCountryName(address.country, lang)
    const region = [address.state, address.city].filter(Boolean).join(' ')
    return (
        <div className="flex flex-col gap-0.5 break-words">
            {address.recipient_name && <div dir="auto" className="text-white/80">{address.recipient_name}</div>}
            <div>{country}{showCountryCode && country !== address.country && ` (${address.country})`}</div>
            {region && <div dir="auto">{region}</div>}
            <div dir="auto" className="whitespace-pre-line text-white/70">{address.detail_address}</div>
            {address.zip_code && <div dir="auto">{address.zip_code}</div>}
            {address.phone && <div dir="ltr">{address.phone}</div>}
        </div>
    )
}
