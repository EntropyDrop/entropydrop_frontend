import type { LangData } from '../../constants/lang'

// Open the policy separately so reading it never discards an upload or unsaved edits.
export function PetPolicyNotice({ current, message, messageId }: { current: LangData, message?: string, messageId?: string }) {
    return <div className="text-xs leading-relaxed text-white/75">
        {message && <div id={messageId}>{message}</div>}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#b4e99c]">
            <a href="/skin/tos#pets" target="_blank" rel="noreferrer" className="underline underline-offset-2">{current.terms.tos}</a>
            <a href="/skin/privacy#pets" target="_blank" rel="noreferrer" className="underline underline-offset-2">{current.terms.privacy}</a>
        </div>
    </div>
}
