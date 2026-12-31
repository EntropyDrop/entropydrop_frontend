// Render at release time. The database uses the same bounded vocabulary as the browser.
const { buildSync } = require('esbuild')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function render(website) {
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(website)) throw new Error('Expected a website UUID')
    const code = buildSync({
        stdin: {
            contents: "export * from './analyticsPolicy'; export * from './petAnalyticsValues'",
            resolveDir: path.resolve(__dirname, '../../src/utils'),
        },
        bundle: true, platform: 'node', write: false, format: 'cjs',
    }).outputFiles[0].text
    const mod = { exports: {} }
    vm.runInNewContext(code, { module: mod })
    const { networks, pages, events, campaignMedium, campaignLabel, enums, petAnalyticsValues } = mod.exports
    const props = Object.fromEntries(Object.entries(enums).map(([key, values]) => [key, values.split(' ')]))
    const policy = {
        SITE: website, PAGES: [...pages, '/space/play'], EVENTS: [...events],
        REFERRERS: Object.values(networks).flat(), CHANNELS: props.channel,
        MEDIUM: campaignMedium.source, CAMPAIGN: campaignLabel.source.replaceAll('\\d', '[0-9]'),
        PROPS: { ...props, ...petAnalyticsValues, target: [...pages] },
    }
    return fs.readFileSync(path.join(__dirname, 'filter.sql'), 'utf8').replace(/@@([A-Z]+)@@/g, (_, key) => {
        const value = policy[key]
        if (!value) throw new Error('Unbound policy field ' + key)
        const str = typeof value === 'string' ? value : JSON.stringify(value)
        if (/['$]/.test(str.replace(/\$$/, ''))) throw new Error('Invalid policy field ' + key)
        return "'" + str + "'"
    })
}

if (require.main === module) process.stdout.write(render(process.argv[2]))
module.exports = { render }
