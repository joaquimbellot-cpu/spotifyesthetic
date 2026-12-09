// Copies the built web app (../dist) next to the desktop app so it gets packaged.
const fs = require('node:fs')
const path = require('node:path')
const from = path.join(__dirname, '..', '..', 'dist')
const to = path.join(__dirname, '..', 'dist')
if (!fs.existsSync(path.join(from, 'index.html'))) {
  console.error('No built app found in ../dist. Run "npm run build" in the main folder first.')
  process.exit(1)
}
fs.rmSync(to, { recursive: true, force: true })
fs.cpSync(from, to, { recursive: true })
console.log('Copied the web app into desktop/dist')
