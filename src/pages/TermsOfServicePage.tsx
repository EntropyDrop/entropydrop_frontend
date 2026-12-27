import { PolicyBrandHeader } from '../components/PolicyBrandHeader'
import { PolicySections } from '../components/PolicySections'
import { type LangData } from '../constants/lang'
import { FIGURE_PRINT_TERMS, TERMS_OF_SERVICE_VERSION } from '../constants/figurePrintTerms'

interface TermsOfServicePageProps {
    current: LangData
}

export function TermsOfServicePage({ current }: TermsOfServicePageProps) {
    const data = current.termsOfService;
    const printTerms = current.figurePrintTerms;

    return (
        <div className="fixed inset-0 overflow-y-auto bg-white">
            <title>{data.title}</title>
            <PolicyBrandHeader current={current} />
            <main className="text-black [overflow-wrap:anywhere] p-6 sm:p-16 max-w-4xl mx-auto font-sans leading-relaxed pb-32">
                <h1 className="text-[clamp(1.375rem,6.5vw,2.25rem)] sm:text-4xl hyphens-auto text-balance font-black mb-4 tracking-tight">
                    {data.title}
                </h1>
                <p className="text-sm text-gray-600 mb-8">{current.figurePrintTerms.versionLabel} {TERMS_OF_SERVICE_VERSION} · {current.figurePrintTerms.effectiveDateLabel} <time dateTime={TERMS_OF_SERVICE_VERSION}>{TERMS_OF_SERVICE_VERSION}</time></p>
                <div className="flex flex-col gap-10">
                    <PolicySections sections={data.sections} />
                    <section id={FIGURE_PRINT_TERMS.anchor} className="scroll-mt-20">
                        <h2 className="text-xl font-bold mb-4">{printTerms.sectionTitle}</h2>
                        <div className="flex flex-col gap-6">
                            {printTerms.sections.map(section => (
                                <div key={section.title}>
                                    <h3 className="text-lg font-bold mb-2">{section.title}</h3>
                                    <p className="text-gray-800 whitespace-pre-wrap text-base">{section.content}</p>
                                </div>
                            ))}
                        </div>
                    </section>
                </div>

                <footer className="mt-20 pt-8 border-t border-gray-200 text-sm text-gray-500">
                    <p>© {new Date().getFullYear()} EntropyDrop LLC • All Rights Reserved</p>
                    <p className="mt-2 italic">{data.lastUpdatedLabel}: {data.lastUpdated}</p>
                </footer>
            </main>
        </div>
    );
}
