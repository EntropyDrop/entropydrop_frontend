const test = require('node:test')
const assert = require('node:assert/strict')
const { render } = require('../scripts/umami/render.cjs')

test('receiver policy is site-specific and has the same events as the production funnels', () => {
    assert.throws(() => render("bad uuid'"))
    const id = '00000000-0000-0000-0000-000000000001'
    const sql = render(id)
    assert.equal(sql.split(id).length - 1, 2)
    assert.doesNotMatch(sql, /@@[A-Z]+@@/)
    for (const { steps } of require('../docs/umami-funnels.json')) {
        for (const name of steps) assert.ok(sql.includes(JSON.stringify(name)), name)
    }
    for (const name of ['skin_editor_session','skin_preview_recovered','resource_recovered',
        'processing','poll_delay','queue_wait','result_load','failure','changes','undos']) {
        assert.ok(sql.includes(JSON.stringify(name)), name)
    }
})
