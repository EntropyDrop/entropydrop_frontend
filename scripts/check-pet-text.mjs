// Invoked after the photo checks by the backend's check_pet_photo.py --offline --text.
import assert from 'node:assert/strict'

export async function checkTextPets({ browser, origin, api, routeLocal, token, proToken }) {
    for (const [species, lang, width, height] of [['dog', 'zh-hans', 1440, 980], ['cat', 'en', 390, 844]]) {
        const pro = species === 'cat'
        const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' })
        const errors = []
        let posts = 0
        let references = 0
        page.setDefaultTimeout(20000)
        page.on('pageerror', error => errors.push(error.message))
        page.on('request', request => {
            if (request.method() === 'POST' && request.url().endsWith('/text-jobs')) posts++
            if (request.url().endsWith('/reference')) references++
        })
        try {
            await page.route('**/*', routeLocal)
            await page.addInitScript(({ origin, token, lang }) => {
                if (location.origin !== origin) return
                localStorage.setItem('lang', lang)
                localStorage.setItem('isAuto', 'false')
                localStorage.setItem('token', token)
            }, { origin, token: pro ? proToken : token, lang })
            await page.goto(origin + '/pet/generate')
            await page.locator('.pg-drop input').setInputFiles(process.env.PET_TEST_DOG)
            await page.locator('.pg-drop img').waitFor()
            const modes = page.locator('.pg-mode button')
            assert.equal(await modes.count(), 2)
            assert.equal((await modes.last().innerText()).trim(), pro ? 'Text to Pet' : '文生宠物')
            await page.locator('.pg-mode button:enabled').nth(1).waitFor()
            await modes.last().focus()
            await page.keyboard.press('Enter')
            const form = page.locator('.pg-upload')
            const field = form.locator('#pg-prompt')
            const send = form.locator('button[type=submit]')
            await field.fill('   ')
            assert.ok(await send.isDisabled())
            if (species === 'cat') await form.locator('.pg-species button').last().click()
            await page.locator('.pg-example-action').click()
            const example = await field.inputValue()
            assert.ok(example.length >= 10)
            const prompt = pro ? example : example + '\n  <b>小狗</b>'
            await field.fill(prompt)
            await modes.first().click()
            assert.equal(await field.count(), 0)
            await modes.last().click()
            assert.equal(await field.inputValue(), prompt)
            const inputBox = await form.boundingBox()
            const previewBox = await page.locator('.pg-preview').boundingBox()
            assert.ok(Math.abs(inputBox.width - previewBox.width) < 1)
            if (width >= 736) assert.ok(previewBox.x >= inputBox.x + inputBox.width)
            else assert.ok(previewBox.y >= inputBox.y + inputBox.height)
            assert.equal(await form.locator('input[type=file]').count(), 0)
            assert.equal(await form.locator('input[name=privacy]:checked').inputValue(), pro ? 'private' : 'public')
            assert.equal(await form.locator('.pg-description + .generation-visibility').count(), 1)
            const scope = form.locator('#pet-photo-scope')
            assert.ok(await scope.isHidden())
            assert.equal(await send.getAttribute('aria-describedby'), 'pet-photo-scope')
            await form.locator('button[popovertarget="pet-photo-scope"]').click()
            await scope.waitFor()
            const notice = await scope.innerText()
            assert.ok(notice.includes(pro ? 'Only you can see your saved pet and prompt' : '宠物和提示词将一起公开'))
            assert.doesNotMatch(notice, /intermediate image|中间图/i)
            await page.keyboard.press('Escape')
            await scope.waitFor({ state: 'hidden' })
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

            const [response] = await Promise.all([
                page.waitForResponse(r => r.request().method() === 'POST' && r.url() === api + '/api/pets/text-jobs'),
                send.click(),
            ])
            assert.equal(response.status(), 202)
            const req = response.request()
            const body = await new Response(req.postDataBuffer(), {
                headers: { 'Content-Type': req.headers()['content-type'] },
            }).formData()
            assert.deepEqual([...body.keys()].sort(),
                ['is_public', 'prompt', 'public_license_consent', 'request_id', 'retain_generation_details', 'species'])
            assert.equal(body.get('retain_generation_details'), 'true')
            // Multipart encoding uses CRLF, and the saved/user-facing prompt uses LF.
            assert.equal(body.get('prompt'), prompt.replaceAll('\n', '\r\n'))
            assert.equal(body.get('public_license_consent'), String(!pro))
            const job = await response.json()
            assert.equal(job.mode, 'text')
            assert.equal(job.is_public, !pro)
            assert.equal(job.species, species)
            assert.equal(job.credits_charged, 5)
            assert.ok(!JSON.stringify(job).includes(prompt))
            assert.ok(!await page.evaluate(text => JSON.stringify([localStorage, sessionStorage]).includes(text), prompt))

            if (!pro) await page.reload()
            // Free resumes the pending receipt after reload. Pro completes in place.
            const detail = page.locator('dialog.vp-detail[open]')
            await detail.locator('.vp-prompt p').waitFor()
            const receipt = await page.request.get(api + '/api/pets/photo-jobs/' + job.request_id, {
                headers: { Authorization: 'Bearer ' + (pro ? proToken : token) },
            })
            assert.equal(receipt.status(), 200)
            const petId = (await receipt.json()).saved_pet_id
            assert.ok(petId)
            assert.equal(page.url(), origin + '/pet/generate')
            assert.equal(posts, 1)
            assert.equal(await field.inputValue(), '')
            assert.equal(await page.locator('#pg-count').innerText(), '0 / 300')
            assert.ok(await send.isDisabled())
            assert.equal(references, 0)
            assert.equal(await modes.last().getAttribute('aria-pressed'), 'true')
            await page.locator('.pg-preview canvas').first().waitFor()
            const recent = page.locator('.pet-recent-list')
            await recent.locator('.pg-text-label').waitFor()
            assert.equal(await recent.locator('.pg-text-label').count(), 1)
            assert.equal(await recent.locator('button').count(), 2)
            assert.equal(await detail.locator('.vp-id code').innerText(), petId)
            assert.ok((await detail.innerText()).includes(pro ? 'From text' : '文字生成'))
            assert.equal(await detail.locator('.vp-prompt p').textContent(), prompt)
            assert.equal(await detail.locator('.vp-prompt p *').count(), 0)
            assert.equal(await detail.locator('.vp-reference').count(), 0)
            assert.equal(await page.locator('.vp-reference-viewer').count(), 0)
            assert.ok(await detail.locator('.vp-detail-scroll').evaluate(el => {
                const text = el.querySelector('.vp-prompt p').getBoundingClientRect()
                return el.scrollWidth <= el.clientWidth + 1 && text.top < el.getBoundingClientRect().bottom
            }))
            assert.equal(references, 0)
            assert.ok(!await page.evaluate(text => JSON.stringify([localStorage, sessionStorage]).includes(text), prompt))
            await page.keyboard.press('Escape')
            await detail.waitFor({ state: 'hidden' })
            await page.locator('.pg-example-action').waitFor()
            assert.equal(await field.inputValue(), '')
            assert.equal(await form.locator('input[name=privacy]:checked').inputValue(), pro ? 'private' : 'public')
            await field.fill('A new draft')
            assert.ok(await send.isEnabled())
            await page.reload()
            await recent.locator('.pg-text-label').waitFor()
            assert.equal(await detail.count(), 0, 'history alone never reopens a completed generation')
            await recent.locator('button').filter({ has: page.locator('.pg-text-label') }).click()
            const edit = detail.locator('a[href*="edit="]').first()
            assert.ok((await edit.getAttribute('href')).includes(petId))
            await edit.click()
            await page.waitForURL(origin + '/pet/' + species + '?edit=' + petId)
            await page.locator('.pet-stage-canvas').waitFor()
            assert.equal(references, 0)
            if (!pro) {
                await page.goto(origin + '/pet/generate')
                await modes.last().click()
                const invalid = '画一台蓝色的收音机，画面里没有动物。'
                await field.fill(invalid)
                const [rejected] = await Promise.all([
                    page.waitForResponse(r => r.request().method() === 'POST' && r.url() === api + '/api/pets/text-jobs'),
                    send.click(),
                ])
                assert.equal(rejected.status(), 202)
                const { request_id: requestId } = await rejected.json()
                const alert = form.getByRole('alert')
                await alert.waitFor()
                const reason = await alert.innerText()
                assert.match(reason, /只描述一只猫或狗/)
                assert.equal(reason.match(/已退回 5 积分。/g)?.length, 1)
                assert.equal(await field.inputValue(), invalid)
                assert.equal(await recent.locator('button').count(), 2)
                assert.equal(posts, 2)
                assert.equal(references, 0)
                for (let poll = 0; poll < 2; poll++) {
                    const response = await page.request.get(api + '/api/pets/photo-jobs/' + requestId, {
                        headers: { Authorization: 'Bearer ' + token },
                    })
                    assert.equal(response.status(), 200)
                    const failed = await response.json()
                    assert.equal(failed.error, 'pet_text_rejected')
                    assert.equal(failed.credits_refunded, true)
                    assert.equal(failed.saved_pet_id, null)
                    assert.ok(!JSON.stringify(failed).includes(invalid))
                }
                assert.ok(!await page.evaluate(text => JSON.stringify([localStorage, sessionStorage]).includes(text), invalid))
            }
            assert.deepEqual(errors, [])
            console.log('PASS text', species, pro ? 'Pro private' : 'Free public', 'mixed history and edit')
        } finally {
            await page.unrouteAll({ behavior: 'wait' })
            await page.close()
        }
    }
}
