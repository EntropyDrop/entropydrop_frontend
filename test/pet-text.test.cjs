const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { buildSync } = require('esbuild')
const { File } = require('node:buffer')

const script = buildSync({
    stdin: {
        contents: `
            export * from './src/pages/petLibrary/petSubmission'
            export * from './src/pages/petLibrary/textDesigns'
            export * from './src/pages/pet/petProject'
            export * from './src/pages/pet/petHistory'
            export * from './src/pages/pet/petStorage'
        `,
        resolveDir: path.resolve(__dirname, '..'),
    },
    platform: 'node', write: false, bundle: true, format: 'cjs',
    define: { 'import.meta.env': '{}' },
}).outputFiles[0].text
const tools = {}
new Function('module', 'require', script)(tools, require)
const { petSubmission, textDesigns, parsePetProject, withPhotoJob, photoJob, savePetToStorage, loadSavedDog } = tools.exports

test('text requires explicit matching visibility consent and never uploads an earlier photo', () => {
    const input = { mode: 'text', species: 'cat', prompt: '  Blue eyes  ', file: new File(['secret'], 'private.jpg') }
    assert.equal(petSubmission('id', false, 'generate', input), null)
    assert.equal(petSubmission('id', true, 'publish', input), null)
    assert.deepEqual(Object.fromEntries(petSubmission('id', false, 'publish', input)), {
        request_id: 'id', species: 'cat', prompt: 'Blue eyes', is_public: 'true', public_license_consent: 'true',
        retain_generation_details: 'true',
    })
    const privateForm = petSubmission('id', true, 'generate', input)
    assert.equal(privateForm.get('is_public'), 'false')
    assert.equal(privateForm.get('public_license_consent'), 'false')
    assert.equal(privateForm.get('retain_generation_details'), 'true')
    for (const prompt of ['   ', 'abc'.repeat(101)]) {
        assert.equal(petSubmission('id', true, 'generate', { ...input, prompt }), null)
    }
    assert.ok(petSubmission('id', true, 'generate', { ...input, prompt: '白'.repeat(300) }))
})

test('photo requests still retain a reference and never send an earlier description', () => {
    const form = petSubmission('id', true, 'generate', {
        mode: 'photo', file: new File(['testdata'], 'photo.jpg'), prompt: 'SECRET', species: 'dog',
    })
    assert.equal(form.has('prompt'), false)
    assert.equal(form.has('species'), false)
    assert.equal(form.has('retain_generation_details'), false)
    assert.equal(form.get('file').name, 'photo.jpg')
    assert.equal(form.get('auto_save'), 'true')
    assert.equal(form.get('retain_reference'), 'true')
})

test('the two real DS text samples open in the workshop and provenance never enters exports', () => {
    for (const species of ['cat', 'dog']) {
        const design = textDesigns[species]
        assert.equal(parsePetProject(JSON.stringify(design)).species, species)
        const edited = withPhotoJob(design, 'receipt', 'cc-by-nc-4.0', true, 'text')
        assert.equal(JSON.stringify(edited), JSON.stringify(design))
        assert.equal(photoJob({ ...edited }).mode, 'text')
        if (species === 'dog') {
            let saved
            savePetToStorage('dog', edited, (_, raw) => { saved = raw })
            assert.equal(photoJob(loadSavedDog(() => saved)).mode, 'text')
        }
    }
})
