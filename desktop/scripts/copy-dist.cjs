// Copies the built web app (../dist) next to the desktop app so it gets packaged.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const from = path.join(__dirname, '..', '..', 'dist')
const to = path.join(__dirname, '..', 'dist')
if (!fs.existsSync(path.join(from, 'index.html'))) {
  console.error('No built app found in ../dist. Run "npm run build" in the main folder first.')
  process.exit(1)
}
fs.rmSync(to, { recursive: true, force: true })
fs.cpSync(from, to, { recursive: true })
console.log('Copied the web app into desktop/dist')

// Electron keeps the compiled code of a plain script and uses it at the next
// start, but compiles a module script again every time. So the desktop copy
// loads the app's one script as a plain one. Anything that only works in a
// module leaves the copy as it was.
try {
  const assets = path.join(to, 'assets')
  const scripts = fs.readdirSync(assets).filter((f) => f.endsWith('.js'))
  if (scripts.length !== 1) throw new Error(`${scripts.length} script files`)
  const code = `(function(){"use strict";\n${fs.readFileSync(path.join(assets, scripts[0]), 'utf8')}\n})()\n`
  new Function(code) // throws on import, export, import.meta and top-level await
  // A new name: the window may still have the module under the old one.
  const name = scripts[0].replace(/\.js$/, `-${crypto.createHash('sha1').update(code).digest('hex').slice(0, 8)}.js`)
  const page = path.join(to, 'index.html')
  const html = fs.readFileSync(page, 'utf8')
  const tag = `<script type="module" crossorigin src="/assets/${scripts[0]}">`
  if (!html.includes(tag)) throw new Error('script tag not found')
  fs.writeFileSync(path.join(assets, name), code)
  fs.writeFileSync(page, html.replace(tag, () => `<script defer crossorigin src="/assets/${name}">`))
  fs.rmSync(path.join(assets, scripts[0]))
} catch (e) {
  console.warn(`The app script stays a module (${e.message})`)
}
