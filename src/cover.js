// A cover that did not load is asked for again: a few times, waiting longer
// each time, and at once when the network comes back. Without this a short
// hiccup stayed on screen for as long as the songs shared that cover.
const WAITS = [2000, 4000, 8000, 16000, 30000]

// For a cover that is read or painted. `onFail` hears about the first failure
// only; `onImg` may still follow it. Returns how to stop.
export function loadCover(url, onImg, onFail) {
  let img, timer, tries = 0, failed = false
  const go = () => {
    clearTimeout(timer)
    failed = false
    img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => { stop(); onImg(img) }
    img.onerror = () => {
      failed = true
      if (tries < WAITS.length) timer = setTimeout(go, WAITS[tries++])
      onFail?.()
      onFail = null
    }
    img.src = url
  }
  const online = () => { tries = 0; if (failed) go() }
  const stop = () => {
    clearTimeout(timer)
    window.removeEventListener('online', online)
    if (img) img.onload = img.onerror = null
  }
  if (!url) onFail?.()
  else { window.addEventListener('online', online); go() }
  return stop
}

// The same for the pictures on the page: React doesn't load one again by itself.
export function retryImages() {
  const failed = new WeakMap() // img -> { src, tries, timer }
  // Setting the same address again makes the browser ask again.
  const again = (img) => { if (img.isConnected && img.complete && !img.naturalWidth) img.src = img.getAttribute('src') }
  const remote = (img) => img.getAttribute('src')?.startsWith('https:')
  document.addEventListener('error', ({ target: img }) => { // these events don't bubble
    if (img.tagName !== 'IMG' || !remote(img)) return
    const src = img.getAttribute('src')
    let f = failed.get(img)
    if (f?.src !== src) failed.set(img, f = { src, tries: 0 })
    clearTimeout(f.timer)
    if (f.tries < WAITS.length) f.timer = setTimeout(again, WAITS[f.tries++], img)
  }, true)
  // (one that did load starts afresh the next time)
  document.addEventListener('load', ({ target }) => failed.delete(target), true)
  window.addEventListener('online', () => {
    for (const img of document.images) {
      if (!remote(img)) continue
      const f = failed.get(img)
      if (f) { clearTimeout(f.timer); f.tries = 0 }
      again(img)
    }
  })
}
