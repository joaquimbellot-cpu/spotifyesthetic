// Spotify login with OAuth "Authorization Code + PKCE".
// No client secret is needed, so nothing private is stored in the code.

import { getClientId } from '../config.js'

const REDIRECT_URI = `${window.location.origin}/callback`
const SCOPES = [
  'user-read-private',
  'user-read-email',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'streaming',
  'user-library-read',
  'user-library-modify',
].join(' ')

const KEY = 'sp-token'

export const hasClientId = () => Boolean(getClientId())

function base64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function randomString(len = 64) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const v = crypto.getRandomValues(new Uint8Array(len))
  return Array.from(v, (x) => chars[x % chars.length]).join('')
}

export async function login() {
  // Pressing Connect again keeps the login that is still on its way: its browser tab
  // may be the one that comes back, and a new state would refuse it.
  const verifier = sessionStorage.getItem('sp-verifier') || randomString(64)
  const challenge = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  const state = sessionStorage.getItem('sp-state') || randomString(16)
  sessionStorage.setItem('sp-verifier', verifier)
  sessionStorage.setItem('sp-state', state)
  const params = new URLSearchParams({
    client_id: getClientId(),
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SCOPES,
    state,
  })
  window.location.assign(`https://accounts.spotify.com/authorize?${params}`)
}

function saveToken(t) {
  const token = {
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expires_at: Date.now() + (t.expires_in - 60) * 1000,
  }
  localStorage.setItem(KEY, JSON.stringify(token))
  return token
}

// fetch by itself waits minutes for an answer that never comes (after sleep or a
// change of network), and everything that waits for it freezes too. So give up
// after a while: like being offline, that is an error without a status, which
// keeps you logged in. Not too soon, because a login renewal whose answer is
// thrown away can cost the login.
export function timeLimit() {
  const signal = AbortSignal.timeout(30000)
  const say = () => Object.assign(new Error('Could not reach Spotify. Check your internet connection and try again.'), { name: 'TimeoutError' })
  const gaveUp = (e) => { throw signal.aborted ? say() : e }
  return { signal, gaveUp }
}

async function tokenRequest(body) {
  const { signal, gaveUp } = timeLimit()
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: getClientId(), ...body }),
    signal,
  }).catch(gaveUp)
  if (!res.ok) {
    const e = new Error(`Spotify login failed (${res.status})`)
    e.status = res.status
    throw e
  }
  return res.json().catch(gaveUp)
}

// Called once when Spotify sends the browser back to /callback?code=...
export async function handleCallback() {
  const url = new URL(window.location.href)
  if (url.pathname !== '/callback') return false
  const code = url.searchParams.get('code')
  const err = url.searchParams.get('error')
  const state = url.searchParams.get('state')
  window.history.replaceState({}, '', '/')
  if (err) throw new Error(`Spotify said: ${err}`)
  // Only a reply to a login that this browser started: both values come from it.
  const verifier = sessionStorage.getItem('sp-verifier')
  if (!code || !verifier || !state || state !== sessionStorage.getItem('sp-state')) throw new Error('Login was interrupted, please try again.')
  const t = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  })
  sessionStorage.removeItem('sp-verifier')
  sessionStorage.removeItem('sp-state')
  saveToken(t)
  return true
}

let refreshing = null

// The web version can be open in two tabs, which renew at the same moment (after
// sleep, say), and Spotify takes each refresh token only once. So a login that
// another tab has stored meanwhile is used, not thrown away.
async function refresh(sent) {
  // Its access token, if there is one (`sent` is the refresh token we read).
  const theirs = () => {
    const token = JSON.parse(localStorage.getItem(KEY))
    return token && token.refresh_token !== sent ? token.access_token : null
  }
  // (another tab may have logged out or renewed while this one waited its turn)
  if (!isLoggedIn()) return null
  if (theirs()) return theirs()
  try {
    const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: sent })
    // (nor may a late answer undo a logout, or take the place of a newer login)
    if (!isLoggedIn()) return null
    if (theirs()) return theirs()
    return saveToken({ refresh_token: sent, ...t }).access_token
  } catch (e) {
    if (e.status !== 400 && e.status !== 401) throw e
    if (theirs()) return theirs()
    logout()
    return null
  }
}

// Returns a valid access token, refreshing it quietly when it is about to expire
// (or right away with { force: true }, after Spotify turned the current one down).
// Only a login that Spotify itself refuses logs you out: when the network isn't
// up yet (the app was opened right after the computer started or woke up), it
// keeps the login and throws, so the caller can simply try again a bit later.
export async function getToken({ force = false } = {}) {
  const raw = localStorage.getItem(KEY)
  if (!raw) return null
  const token = JSON.parse(raw)
  if (!force && Date.now() < token.expires_at) return token.access_token
  if (!refreshing) {
    const renew = () => refresh(token.refresh_token)
    // (the tabs take turns, so that the refusal can't arrive before the other's new token)
    refreshing = (navigator.locks ? navigator.locks.request(KEY, renew) : renew()).finally(() => { refreshing = null })
  }
  return refreshing
}

export const isLoggedIn = () => Boolean(localStorage.getItem(KEY))

export function logout() {
  const had = localStorage.getItem(KEY)
  localStorage.removeItem(KEY)
  // Let the app go back to the login screen instead of sitting there half-working.
  if (had) window.dispatchEvent(new Event('sp-logout'))
}

// Logged out in another tab: this one goes back to the login screen too.
window.addEventListener('storage', (e) => {
  if (e.key === KEY && !isLoggedIn()) window.dispatchEvent(new Event('sp-logout'))
})
