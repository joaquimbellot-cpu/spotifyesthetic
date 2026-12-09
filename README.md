# Aesthetic Player

A Spotify music player for your Mac with two modes:

- **Aesthetic**: a big clock, your playlists, a floating album card, synced lyrics that pop in word by word, a frosted playback bar, and the song's music video playing behind everything.
- **Focus**: one small, quiet bar so you can work.

Press **F** to switch modes. **Space** plays or pauses, and the **arrow keys** skip.

Playing music needs **Spotify Premium**.

## First-time setup (about 15 minutes)

1. **Install Node.js.** Download the "LTS" installer for macOS from https://nodejs.org and run it.
2. **Create a Spotify developer app.** Go to https://developer.spotify.com/dashboard and click **Create app**. Set the Redirect URI to `http://127.0.0.1:5173/callback`, tick **Web API** and **Web Playback SDK**, and save. Then copy the **Client ID** from the app's Settings.
3. **Optional: get a YouTube key** for the music video backgrounds. In https://console.cloud.google.com, create a project, turn on **YouTube Data API v3**, and create an **API key**.
4. **Download this project.** Open the **Terminal** app and run:
   ```
   git clone https://github.com/joaquimbellot-cpu/spotifyesthetic.git
   cd spotifyesthetic
   cp .env.example .env
   open -e .env
   ```
   Paste your Client ID (and your YouTube key, if you have one) after the `=` signs, then save and close the file.
5. **Install and start the app:**
   ```
   npm install
   npm run dev
   ```
   Chrome opens at http://127.0.0.1:5173. Click **Connect Spotify** and approve.

To make it feel like a real app, open Chrome's menu (⋮), choose **Cast, save and share → Install page as app**. It then gets its own window and Dock icon.

## Every time after that

Open Terminal and run:

```
cd spotifyesthetic
npm run dev
```

## Good to know

- **Where the sound comes from:** under **Style → Play sound on**, choose **This app** (plays in Chrome) or **Spotify app** (remote-controls the Spotify app on your Mac, which needs to be open).
- **Playlists made by others:** since 2026 Spotify only lets apps list the songs in playlists you made yourself. You can still play playlists you follow, but their song list won't show.
- **Lyrics** come from [LRCLIB](https://lrclib.net), a free database. Some songs won't have any.
- **Music videos** are found on YouTube automatically, once per song (results are remembered). If a video is out of sync, change **Video timing** under **Style**. Putting lyrics over a YouTube video goes against YouTube's embed rules, so keep this app for yourself and don't publish it.
- The free YouTube key allows about 100 new song look-ups a day.
