// A small flame graph (SVG) from a Map of "a;b;c" -> weight. Hover a box for its numbers.
import { writeFileSync } from 'node:fs'

export function flame(file, folded, title) {
  const root = { n: 'all', v: 0, c: new Map() }
  let depth = 0
  for (const [k, v] of folded) {
    let at = root
    at.v += v
    const f = k.split(';')
    depth = Math.max(depth, f.length + 1)
    for (const x of f) {
      if (!at.c.has(x)) at.c.set(x, { n: x, v: 0, c: new Map() })
      at = at.c.get(x); at.v += v
    }
  }
  const W = 1600, H = 16, top = 30, height = top + depth * H + 4
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" font-family="monospace" font-size="11"><text x="8" y="18" font-size="14">${esc(title)}</text>`]
  const draw = (node, x, w, d) => {
    if (w < 0.4) return
    let h = 0
    for (const c of node.n) h = (h * 31 + c.charCodeAt(0)) >>> 0
    const y = height - (d + 1) * H - 2
    out.push(`<g><title>${esc(node.n)} — ${Math.round(node.v)} (${(100 * node.v / root.v).toFixed(2)}%)</title><rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${H - 1}" fill="hsl(${h % 50 + 5},80%,${60 + h % 15}%)"/>${w > 24 ? `<text x="${(x + 3).toFixed(1)}" y="${y + 11}">${esc(node.n.slice(0, Math.floor((w - 6) / 6.7)))}</text>` : ''}</g>`)
    let at = x
    for (const c of [...node.c.values()].sort((a, b) => a.n.localeCompare(b.n))) { const cw = (w * c.v) / node.v; draw(c, at, cw, d + 1); at += cw }
  }
  if (root.v) draw(root, 0, W, 0)
  writeFileSync(file, out.join('\n') + '\n</svg>\n')
}
