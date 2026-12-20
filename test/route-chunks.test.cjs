const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const { gzipSync } = require('node:zlib')

test('production chunks keep previews, animations and editing tools on demand', async t => {
  const { build } = await import('vite')
  const { output } = await build({
    root: path.resolve(__dirname, '..'),
    envFile: false,
    logLevel: 'error',
    build: { write: false },
  })
  const chunks = output.filter(chunk => chunk.type === 'chunk')
  const files = new Map(chunks.map(chunk => [chunk.fileName, chunk]))
  const sizes = new Map()
  const entry = chunks.find(chunk => chunk.isEntry && chunk.facadeModuleId?.endsWith('/index.html'))
  assert.ok(entry, 'Missing site entry')

  // Follow only static imports, including shared chunks created by manualChunks.
  function dependencies(source) {
    // A lazy entry sharing exports with a child chunk may have no facadeModuleId.
    const start = chunks.find(chunk => chunk.moduleIds.some(id => id.endsWith('/src/' + source + '.tsx')))
    assert.ok(start, 'Missing chunk for ' + source)
    const seen = new Set()
    function visit(chunk) {
      if (seen.has(chunk)) return
      seen.add(chunk)
      for (const file of chunk.imports) {
        if (files.has(file)) visit(files.get(file))
      }
    }
    visit(entry)
    visit(start)
    return [...seen]
  }

  // Inspect the owning package, not its ancestors (e.g. Fiber's nested scheduler).
  const includesPackage = pattern => chunk => chunk.moduleIds.some(id =>
    pattern.test(id.split('/node_modules/').at(-1))
  )
  const hasThree = includesPackage(/^(?:three|three-stdlib|@react-three)\//)
  const hasFBX = includesPackage(/\/FBXLoader\.js$/)
  const hasCodeMirror = includesPackage(/^(?:@codemirror|codemirror)\//)
  for (const name of ['Home', 'Discovery', 'Generate', 'Collection', 'Orders', 'FigureManage', 'Monitor', 'Financials']) {
    const initial = dependencies('pages/' + name + 'Page')
    const total = initial.reduce((sum, chunk) => {
      if (!sizes.has(chunk)) sizes.set(chunk, gzipSync(chunk.code).length)
      return sum + sizes.get(chunk)
    }, 0)
    t.diagnostic(`${name} initial JS: ${(total / 1000).toFixed(1)} kB gzip`)
    assert.deepEqual(initial.filter(hasThree).map(chunk => chunk.fileName), [], name + ' eagerly imports 3D code')
  }
  for (const modal of ['MCModal', 'Skin3DModal']) {
    const preview = dependencies('components/' + modal)
    assert.ok(preview.some(hasThree), modal + ' should still load 3D code')
    assert.ok(!preview.some(hasFBX), modal + ' should defer the animation loader')
  }
  assert.ok(dependencies('components/DanceController').some(hasFBX))

  const forum = dependencies('pages/FigurePage')
  const compose = dependencies('pages/figure/CreatePostForm')
  const code = dependencies('components/ForumCodeBlock')
  const hasEditor = includesPackage(/^(?:@mdxeditor|@lexical|lexical)\//)
  assert.ok(!forum.some(hasEditor), 'Browsing the forum should not load the editor')
  assert.ok(compose.some(hasEditor))
  assert.ok(!compose.some(hasCodeMirror), 'Plain posts should not load CodeMirror')
  assert.ok(code.some(hasCodeMirror))
  assert.ok(!code.some(hasThree) && !compose.some(hasThree), 'Writing a post should not load Three.js')
  const extra = compose.filter(chunk => !forum.includes(chunk))
  const gzip = extra.reduce((sum, chunk) => sum + gzipSync(chunk.code).length, 0)
  t.diagnostic(`Opening the post form adds ${(gzip / 1000).toFixed(1)} kB gzip`)

  const oversized = chunks.filter(chunk => Buffer.byteLength(chunk.code) > 500_000)
  assert.deepEqual(oversized.map(chunk => chunk.fileName), [], 'JS chunks over 500 kB')
})
