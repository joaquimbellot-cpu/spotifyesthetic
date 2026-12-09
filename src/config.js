// Which Spotify developer app (Client ID) and YouTube key the player uses.
// A value saved in the app (Settings or the login screen) wins over the one
// built in, so a friend can switch to their own Spotify app without rebuilding.

// The Client ID is public (it is not a password), so the shared one lives here.
// Its owner adds each person's Spotify email in the Spotify developer dashboard.
const SHARED_CLIENT_ID = 'd390dd56d3d64e328336d354b8998305'

const read = (k) => { try { return localStorage.getItem(k) || '' } catch { return '' } }
const write = (k, v) => { try { v ? localStorage.setItem(k, v.trim()) : localStorage.removeItem(k) } catch { /* ignore */ } }

export const getClientId = () => read('own-client-id') || import.meta.env.VITE_SPOTIFY_CLIENT_ID || SHARED_CLIENT_ID
export const getOwnClientId = () => read('own-client-id')
export const setOwnClientId = (v) => write('own-client-id', v)

export const getYoutubeKey = () => read('own-youtube-key') || import.meta.env.VITE_YOUTUBE_API_KEY || ''
export const getOwnYoutubeKey = () => read('own-youtube-key')
export const setOwnYoutubeKey = (v) => write('own-youtube-key', v)

// True inside the desktop app (set by electron/preload.cjs).
export const isDesktop = () => Boolean(window.desktop?.isApp)
