import type { Plugin } from 'vite'
import { getHtmlLang, LANGUAGE_LABELS, loadLangData, SUPPORTED_LANGUAGES, type LangData } from '../src/constants/lang'
import { CREDIT_RATE, CREDIT_PACKS, PASS_PRICING, type DurationDays } from '../src/constants/products'
import { getProPackSavings, getProSavingsNote } from '../src/utils/proSavings'

// Use the same catalog and policy text as the application. No accounts, scripts,
// payment links or network calls are required to read these documents.
function html(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

const styles = `
  .ed-info{box-sizing:border-box;margin:0 auto;max-width:54rem;padding:1.5rem;background:#fff;color:#202b29;
    font:1rem/1.6 system-ui,sans-serif;overflow-wrap:anywhere}
  .ed-info a{color:#065d48;text-decoration:underline;text-underline-offset:3px}
  .ed-info nav{display:flex;flex-wrap:wrap;gap:.5rem 1rem;padding:.75rem 0;border-block:1px solid #c5d6d0}
  .ed-info h1,.ed-info h2,.ed-info h3{font-weight:700;line-height:1.3;margin:1.5em 0 .6em}
  .ed-info h1{font-size:1.75rem;margin-top:.75rem}.ed-info h2{font-size:1.4rem}.ed-info h3{font-size:1.12rem}
  .ed-info p{margin:.75rem 0;white-space:pre-line}.ed-info ul{padding-left:1.2rem;list-style:disc}
  .ed-info section{margin-top:2rem;border-top:2px solid #175741;scroll-margin-top:1rem}
  .ed-info strong{color:#175741}.ed-info small{color:#435b53}
`

function sections(data: readonly { title: string; content: string }[]) {
  return data.map(s => `<h3>${html(s.title)}</h3><p>${html(s.content)}</p>`).join('\n')
}

function catalog(current: LangData, prefix = '') {
  const company = current.public_page.introduction
  const langLinks = SUPPORTED_LANGUAGES.map(key =>
    `<a href="/info/${key}.html" lang="${getHtmlLang(key)}" hreflang="${getHtmlLang(key)}">${html(LANGUAGE_LABELS[key])}</a>`).join(' ')
  const { checkout, credits, pro, termsOfService, privacyPolicy, shippingRefundPolicy } = current
  const packs = CREDIT_PACKS.map(price =>
    `<li>$${price} USD · ${html(credits.creditsFor.replace('{credits}', String(price * CREDIT_RATE)))}</li>`).join('')
  const passes = (['pro_plus', 'pro_max'] as const).map(tier => {
    const perk = pro.perks[tier]
    const prices = Object.entries(PASS_PRICING[tier]).map(([days, price]) => {
      const savings = getProPackSavings(current, tier, Number(days) as DurationDays)
      const comparison = savings ? ` · <strong>${html(savings.badge)}</strong><br><small>${html(savings.summary)}</small>` : ''
      return `<li>${html(checkout.termDays.replace('{days}', days))} · $${price} USD${comparison}</li>`
    }).join('')
    return `<h3>${html(perk.title)}</h3><ul>${prices}</ul>
      <p><strong>${html(perk.totalCreditsValue)}</strong> · ${html(perk.totalCreditsLabel)}</p>`
  }).join('')
  return `<nav aria-label="${html(current.user.language)}">${langLinks}</nav>
    <h1>${html(company.company)}${current.subtitle ? ` · ${html(current.subtitle)}` : ''}</h1>
    <p>${html(checkout.intro)}</p><p><strong>${html(checkout.readOnly)}</strong></p>
    <p>${html(company.supportLabel)} · <a href="mailto:${html(company.supportEmail)}">${html(company.supportEmail)}</a></p>
    <nav aria-label="${html(current.terms.title)}"><a href="${prefix}#refund">${html(shippingRefundPolicy.title)}</a>
      <a href="${prefix}#terms">${html(termsOfService.title)}</a>
      <a href="${prefix}#privacy">${html(privacyPolicy.title)}</a></nav>
    <h2 id="credits">${html(credits.topUpTitle)}</h2><ul>${packs}</ul>
    <p>${html(credits.privateGenerationNotice)}</p>
    <p>${html(checkout.packDelivery)}</p><p>${html(credits.purchasePolicyNotice)} ${html(credits.commercialRightsNotice)}</p>
    <h2 id="pro">${html(pro.title)}</h2><p>${html(pro.billingFootnote)}</p>${passes}
    <p><small>${html(getProSavingsNote(current))}</small></p>
    <p>${html(checkout.proDelivery)}</p>
    <p>${html(company.jurisdiction)}<br>${html(company.registeredAddressLabel)} · ${html(company.registeredAddress)}
      <br>${html(company.operationsLabel)} · ${html(company.operations)}</p>`
}

function documentFor(current: LangData) {
  const print = current.figurePrintTerms
  const policies = [
    ['refund', current.shippingRefundPolicy],
    ['terms', current.termsOfService],
    ['privacy', current.privacyPolicy],
  ] as const
  return `<!doctype html><html lang="${getHtmlLang(current.lang)}"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${html(current.credits.topUpTitle)} · ${html(current.pro.title)} | EntropyDrop LLC</title>
    <style>body{margin:0;background:#edf3f0}${styles}</style></head>
    <body><main class="ed-info">${catalog(current)}
    ${policies.map(([id, policy]) => `<section id="${id}"><h2>${html(policy.title)}</h2>
      <small>${html(policy.lastUpdatedLabel)} · ${html(policy.lastUpdated)}</small>
      ${sections(policy.sections)}
      ${id === 'terms' ? `<h3 id="custom-product-files">${html(print.sectionTitle)}</h3>${sections(print.sections)}` : ''}
      <a href="#">↑ ${html(current.title)}</a></section>`).join('\n')}
    </main></body></html>`
}

export function publicInfo(): Plugin {
  return {
    name: 'entropydrop-public-info',
    async transformIndexHtml(source) {
      if (!source.includes('<!-- public-info -->')) return source
      const english = await loadLangData('en')
      return source.replace('<!-- public-info -->', () =>
        `<noscript><style>${styles}.ed-info{position:fixed;inset:0;overflow:auto}</style>
         <main class="ed-info">${catalog(english, '/info/en.html')}</main></noscript>`)
    },
    async generateBundle() {
      for (const lang of SUPPORTED_LANGUAGES) {
        this.emitFile({ type: 'asset', fileName: `info/${lang}.html`, source: documentFor(await loadLangData(lang)) })
      }
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = req.url?.split('?')[0]
        const lang = SUPPORTED_LANGUAGES.find(key => path === `/info/${key}.html`)
        if (!lang) return next()
        try {
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.end(documentFor(await loadLangData(lang)))
        } catch (error) { next(error) }
      })
    },
  }
}
