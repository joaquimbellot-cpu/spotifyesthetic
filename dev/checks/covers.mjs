// Checks for one part of the app: see the end of dev/check.mjs.
import { isFiller } from '../../src/strong.js'

export default ({ open, sleep, is, until, ready, apiCalls }) => ({
  // A very long held sound must not freeze the lyrics screen.
  async heldsounds() {
    // the answers are the ones this pattern gives, which takes forever on some long words
    const same = /^(?:(?:ye+a*h*|yea+|o+h*|a+h*|u+h*|e+[hy]*|a+y*|he+y*|ho+|wh?o+a*h*|wo+|mm+|hm+|huh|na+h*|la+|da+|du+|do+h*|ba+|ya+h*|yo+|ooh|ouais|hein|oye|gonna|wanna|gotta)+)$/
    const letters = [...'abdeghilmnostuwy'], sounds = 'yeah yea ooh oh aah uh eey ay hey ho woah whoa wo mm hmm huh nah la da du doh ba yah yo ouais hein oye gonna wanna gotta love and sh'.split(' ')
    const wrong = [], try1 = (w) => { if (isFiller(w) !== same.test(w)) wrong.push(w) }
    const all = (w, n) => { try1(w); if (n) for (const c of letters) all(w + c, n - 1) }
    all('', 4)
    let r = 1
    const any = (list) => list[(r = (r * 48271) % 2147483647) % list.length]
    for (let i = 0; i < 20000; i++) {
      let w = any(sounds) + any(sounds) + (i % 2 ? any(sounds) : '')
      if (i % 3 === 0) { const k = any(Array.from(w, (_, j) => j)); w = w.slice(0, k) + any([...letters, '', w[k] + w[k]]) + w.slice(k + 1) }
      try1(w.slice(0, 12))
    }
    is('filler words are told apart as before', wrong.slice(0, 8), [])
    for (const [lyStyle, word] of [['neon', 'aaaaaaaaaaaaaaaand'], ['deep', 'wooooooooooooooooooooooow']]) {
      const { page, close } = await open({ words: false, lines: [`and I say ${word} tonight`, 'the end'], paused: true, position: 1500, settings: { mode: 'aes', lyStyle, video: false } })
      await ready(page); await sleep(600)
      await page.evaluate(() => { let last = performance.now(); window.gap = 0; setInterval(() => { const now = performance.now(); window.gap = Math.max(window.gap, now - last); last = now }, 10) })
      await page.keyboard.press('k')
      const shown = await until(page, (w) => document.querySelector('.ls')?.textContent.replace(/\s/g, '').includes(w), word)
      await sleep(300)
      is(`a very long held sound doesn’t freeze the ${lyStyle} style`, [shown, Math.round(await page.evaluate(() => window.gap))], ([s, gap]) => s && gap < 1500)
      await close()
    }
  },

  // MusicBrainz or Spotify not answering about an artist must not leave the song without its vibe.
  async silentgenres() {
    const start = async (silent) => {
      const h = await open({ settings: { mode: 'aes', video: false }, songMs: 60000 })
      await h.page.addInitScript((silent) => {
        // the app's limits ten times shorter for the long one, so the check needn't sit it out
        const timeout = AbortSignal.timeout.bind(AbortSignal)
        AbortSignal.timeout = (ms) => timeout(ms / 10)
        window.fake.respond = (u, method, init) => {
          if (!(u.hostname + u.pathname).includes(silent)) return
          return new Promise((_, no) => init.signal?.addEventListener('abort', () => no(init.signal.reason)))
        }
      }, silent)
      await h.page.reload()
      return h
    }
    const vibe = (page) => until(page, () => document.querySelector('.lyrics[class*=" v-"]'), null, 7000)
    const asked = (page) => page.evaluate(() => window.fake.calls.filter((c) => c.host === 'musicbrainz.org').map((c) => c.q))
    await Promise.all([
      (async () => {
        const { page, close } = await start('musicbrainz.org')
        is('the song gets its vibe when MusicBrainz never answers', await vibe(page), true)
        const [first] = await asked(page)
        await page.keyboard.press('ArrowRight'); await until(page, () => window.fake.calls.filter((c) => c.host === 'musicbrainz.org').length > 1)
        await page.keyboard.press('ArrowLeft')
        is('an artist MusicBrainz didn’t answer about is asked again', await until(page, (q) => window.fake.calls.filter((c) => c.host === 'musicbrainz.org' && c.q === q).length > 1, first, 7000), true)
        await close()
      })(),
      (async () => {
        const { page, close } = await start('/artists/')
        is('the song gets its vibe when Spotify never says the artist’s genres', await vibe(page), true)
        await close()
      })(),
    ])
  },
})
