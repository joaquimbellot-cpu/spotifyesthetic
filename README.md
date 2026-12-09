# Aesthetic Player

A Spotify music player for your computer (Linux or Mac) with two modes:

- **Aesthetic**: a big clock, your playlists, a floating album card, synced lyrics that pop in word by word, a frosted playback bar, and the song's music video playing behind everything.
- **Focus**: a calm screen with a focus timer (25/5, 50/10 or 90/15 minutes, a long break every 4 sessions, **T** to start or pause), a line for what you're working on, and a quiet music strip. "Quiet breaks" pauses the music during breaks.

Press **L** (or **/**) to open your library: search songs, artists, albums and playlists, see what you played recently, and browse your playlists by cover. Press **V** for **Video mode**: the song's music video full screen and clear, with controls that fade away when you stop moving the mouse (**C** turns the lyric subtitles on or off, **V** or **Esc** goes back). Press **F** to switch between Aesthetic and Focus. **Space** plays or pauses, and the **arrow keys** skip.

Playing music needs **Spotify Premium**.

## First-time setup (about 15 minutes)

1. **Install Node.js and git.**
   - **Linux (Ubuntu, Mint, Debian…):** open a terminal and run:
     ```
     sudo apt install -y git curl
     curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
     ```
     Close the terminal, open a new one, then run `nvm install --lts`.
   - **Mac:** download the "LTS" installer from https://nodejs.org and run it.
   - Use **Google Chrome** (not the Chromium that some Linux systems come with): Spotify's in-app player needs Chrome's built-in copy protection to play music.
2. **Create a Spotify developer app.** Go to https://developer.spotify.com/dashboard and click **Create app**. Set the Redirect URI to `http://127.0.0.1:5173/callback`, tick **Web API** and **Web Playback SDK**, and save. Then copy the **Client ID** from the app's Settings.
3. **Optional: get a YouTube key** for the music video backgrounds. In https://console.cloud.google.com, create a project, turn on **YouTube Data API v3**, and create an **API key**.
4. **Download this project.** Open a terminal and run:
   ```
   git clone https://github.com/joaquimbellot-cpu/spotifyesthetic.git
   cd spotifyesthetic
   cp .env.example .env
   nano .env
   ```
   Paste your Client ID (and your YouTube key, if you have one) after the `=` signs. In nano, save with Ctrl + O, Enter, then exit with Ctrl + X. (On a Mac you can use `open -e .env` instead.)
5. **Install and start the app:**
   ```
   npm install
   npm start
   ```
   Chrome opens at http://127.0.0.1:5173. Click **Connect Spotify** and approve.

To make it feel like a real app, open Chrome's menu (⋮), choose **Cast, save and share → Install page as app**. It then gets its own window and Dock icon.

## Every time after that

Open a terminal and run:

```
cd spotifyesthetic
git pull
npm start
```

(`npm start` runs the fast, finished version. `npm run dev` is for working on the code; it is slower.)

## Good to know

- **Where the sound comes from:** under **Style → Play sound on**, choose **This app** (plays in Chrome) or **Spotify app** (remote-controls the Spotify desktop app, which needs to be open).
- **Playlists made by others:** since 2026 Spotify only lets apps list the songs in playlists you made yourself. You can still play playlists you follow, but their song list won't show.
- **Lyrics** come from [LRCLIB](https://lrclib.net), a free database. Some songs won't have any.
- **Music videos** are found on YouTube automatically, once per song (results are remembered). If a video is out of sync, change **Video timing** under **Style**. Putting lyrics over a YouTube video goes against YouTube's embed rules, so keep this app for yourself and don't publish it.
- The free YouTube key allows about 100 new song look-ups a day.
