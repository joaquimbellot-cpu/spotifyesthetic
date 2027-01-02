# Aesthetic Player

A Spotify music player for your computer (Linux, Windows or Mac) with three screens:

- **Aesthetic**: a big clock, your playlists, a floating album card, synced lyrics where each word lights up as it's sung, a frosted playback bar, and the song's music video playing behind everything.
- **Focus**: a calm screen with a focus timer (25/5, 50/10 or 90/15 minutes, a long break every 4 sessions, **T** to start or pause), a line for what you're working on, and a quiet music strip. "Quiet breaks" pauses the music during breaks.
- **Lyrics**: nothing but the words, full screen, lit one by one as they're sung. Press **K** to open it and **K** or **Esc** to go back. When the mouse rests the buttons fade away, except three bubbles at the bottom: back, play/pause and skip.

Press **L** (or **/**) to open your library: search songs, artists, albums and playlists, see what you played recently, and browse your playlists by cover. Press **F** to switch between Aesthetic and Focus. **Space** plays or pauses, and the **arrow keys** skip. Your keyboard's media keys work too.

In Aesthetic mode and on the lyrics screen the buttons at the top (**Lyrics**, **Focus**, **Style**…) disappear after a few seconds. Move the mouse to the top of the screen to see them; their keys always work.

Without a music video, the background takes the album cover's colours: strongest at the edges of the screen, and fading into the middle. A black and white cover has no colours to give, so it gets a soft blue, or the clock colour you last picked under **Style**.

A thin **ring of light** glows around the edge of the screen. Under **Style → Ring of light** you can make it white, give it the song's colour, or turn it off.

The clock takes the song's colour too, in a light shade that is easy to read. If you'd rather have one colour that never changes, turn off **Style → Clock colour matches the song** and pick one.

Click the album cover and it grows into a wide window with black around it: the picture, the words being sung, and the buttons low over it. The small screen button there goes through the **Ring of light** (white, the song's colour, off), and the lyrics button takes the words away or brings them back, only there (also under **Style → Lyrics on the big cover**). The songs at the side are gone until you click the picture or press **Esc** to make it small again.

The songs at the side of Aesthetic mode float. Leave them alone and they shrink to a few round covers around the song that's playing; move the mouse to the left edge of the screen and they grow back. Press **H** (or the **✕** above them) to take them away completely, and **H** or **Songs** at the top to bring them back. If you'd rather have them big all the time, switch off **Style → Make them small when I'm not using them**.

**Up next** (on the left, next to **Playlist**) shows which songs are coming. To line a song up without stopping the music, point at it and press **+**, in a playlist, your library or the search results (**Shift + Enter** adds the top result). To take a song out, point at it in **Up next** and press **✕**. The bar at the bottom has shuffle and repeat.

### The lyrics screen

Press **S** there (or **Style** at the top) to choose how the words are shown, with the song still playing next to it. Point at a style to see it move.

- **Style**: Edit, Poster, Karaoke, Wall, Messages, Typewriter, Neon, Constellation and Tunnel. **Match each song** picks the one that suits the song's mood.
  - In **Messages** each line arrives as a text message and its words light up as they're sung. Now and then a word gets a small reaction, and about once a minute something drifts by: a few dollars when they sing about money, petals for flowers. It knows words in English, Spanish, French, Portuguese, Italian and German.
  - In **Neon** a soft glow in the song's colours goes all the way around the screen. The colours slowly turn, and it swells a little on the strong words.
  - In **Tunnel** a strong word, or the last one of a verse, hits harder than the others: about every ten seconds, and best of all right before a small pause in the singing. When a line sets two opposites against each other ("it felt so **wrong**, and then so **right**"), the first one hits in a second colour and waits for the other, and they light up together.
- **Text**: size, font and capitals.
- **Colours**: the words, the highlighted word and the background (the album cover, a colour, black, or the music video if you've added a YouTube key). On **Auto** they come from the album cover.
- **Timing**: the words follow the sound itself and can be read just before they are sung (0.1 seconds). Move them earlier or later, for this song or for all of them (that goes back to zero when you open the app again), and keep the computer's screen on while music plays.

Playing music needs **Spotify Premium**.

## Install the app

Download the installer for your computer from the [Releases page](https://github.com/joaquimbellot-cpu/spotifyesthetic/releases/latest):

- **Linux (Ubuntu, Mint, Debian…):** download the `.deb` file and double-click it (or run `sudo apt install ./Aesthetic-Player-*.deb` in the folder you downloaded it to). Then open **Aesthetic Player** from your apps menu. Other Linux: use the `.AppImage` (right-click → Properties → allow running as a program). The AppImage needs FUSE 2, which Ubuntu doesn't include: if it won't open, run `sudo apt install libfuse2t64` (Ubuntu 24.04) or `sudo apt install libfuse2` (older versions), or just use the `.deb`.
- **Windows:** download the `.exe` and run it. If Windows says "Windows protected your PC", click **More info → Run anyway** (the app isn't signed with a paid certificate).
- **Mac (Apple silicon):** download the `.dmg`, open it and drag the app to Applications. The first time, macOS blocks it: open **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.

Open the app and click **Connect Spotify**. Your web browser opens: log in to Spotify there (Google, Apple or Facebook login all work), then go back to the app window.

### Mini player in the top bar (Ubuntu) or tray (Windows)

**Ubuntu:** the first time the app starts, it adds a small ♪ next to the clock and battery at the top of the screen. **Log out and back in once** to see it. Then put your pointer on it: a small player opens with the song, play/pause, previous/next, and a search box (type a song, press Enter or click a result to play it). It closes when you move away, or click it again. It works while the Aesthetic Player window is open (it can be minimized); when the app is closed, the popup has an **Open Aesthetic Player** button.

It is a small GNOME Shell extension that the app installs for you (in `~/.local/share/gnome-shell/extensions/aesthetic-player@joaquimbellot-cpu.github.io`). To switch it off, use the **Extensions** app (or **Extension Manager**) if you have one, or run `gnome-extensions disable aesthetic-player@joaquimbellot-cpu.github.io` in a terminal; the app won't switch it back on.

**Windows:** the same mini player opens from the app's icon in the tray next to the clock (hover or click it; right-click for **Open** and **Quit**). Windows 11 first puts new icons behind the small **^** arrow next to the clock; drag the Aesthetic Player icon from there onto the taskbar (or turn it on under **Settings → Personalization → Taskbar → Other system tray icons**) so hovering works.

### Sharing with friends

The app comes with a shared Spotify developer app. Spotify only lets **5 people** use one developer app (the owner included), and each of them needs **Spotify Premium**. Before a friend can log in, the owner adds them:

1. Go to https://developer.spotify.com/dashboard and open the app.
2. Open **User Management**, type the friend's name and **the email of their Spotify account**, and click **Add user**.

That's it: the friend installs the app and clicks **Connect Spotify**.

More than 5 people? A friend can make their own free developer app (step 2 under "Run it from the code" below, with the same Redirect URI `http://127.0.0.1:5173/callback`), then on the app's login screen click **Use your own Spotify app** and paste its Client ID.

**Music videos:** paste a YouTube key (step 3 below) under **Style → YouTube key**.

**Sound on Windows and Mac:** Spotify's copy protection checks a signature on Windows and Mac apps. Until the app carries that signature (see "Making new installers"), choose **Style → Play sound on → Spotify app** there, with the Spotify desktop app open. Linux doesn't need it.

### Making new installers

Installers are built automatically by GitHub. To publish a new version, first set its number in `desktop/package.json` (like `"version": "1.0.1"`) and push that to main: the release's tag has to be the same number, or nothing is built. Then go to the repository on GitHub → **Releases → Draft a new release**, type a version like `v1.0.1` as the tag, and click **Publish release**. After about 10 minutes the installers appear on that release.

To sign the Windows and Mac versions for in-app sound, create a free account at https://castlabs.com/evs (Widevine "EVS" signing), then in the repository on GitHub go to **Settings → Secrets and variables → Actions** and add two secrets: `EVS_ACCOUNT_NAME` and `EVS_PASSWD`. New releases are then signed automatically.

To build the app on your own computer instead: `cd desktop`, `npm install`, then `npm start` to try it, or `npm run dist:linux` (`dist:win`, `dist:mac`) to make an installer in `desktop/release`.

## Run it from the code (first-time setup, about 15 minutes)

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
   Paste your Client ID (and your YouTube key, if you have one) after the `=` signs. (Without a Client ID, the app uses the shared one.) In nano, save with Ctrl + O, Enter, then exit with Ctrl + X. (On a Mac you can use `open -e .env` instead.)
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
- **Playlists made by others:** Spotify lets apps list the songs of playlists made by people. Some of its own (its mixes, for example) can only be played, not listed.
- **Up next:** Spotify lets apps add songs to the queue but not remove or reorder them. A song you take out here is hidden and skipped the moment its turn comes, so you may hear a split second of it, and Spotify's own app still lists it. This only works while the player is open. To reorder songs, use Spotify's own app.
- **Lyrics** come from [LRCLIB](https://lrclib.net), a free database. Some songs won't have any. Every word comes in when it is sung. For about 9 well-known songs in 10 LRCLIB knows the moment of each word (the app searches it in a few ways, and also uses the word times of a longer or shorter version of the same song); for the rest the app works it out from when each line starts, how long its words are and how fast the song is sung, which can be a little off. Anybody can send lyrics to LRCLIB, so when several people sent in the same song the app goes by the timing most of them agree on. If a song's words still come too early or too late, point at the lyrics, click the little tag that shows above them and press **Earlier** or **Later**. If all songs are early, which happens with wireless headphones, set **Style → Lyrics delay**. Every timing setting is back at zero the next time you open the app. The lyrics of the last 300 songs you heard are kept on your computer, so they are there at once when you play one again (and looked up again after a week, for the time after that).
- **Lyrics match each song's vibe** (hype, party, chill, sad, love, dark or dreamy): font, colours and how the words come in. Spotify no longer shares a song's mood or tempo with new apps, so the app guesses from how fast the words come, what they say, the album cover's colours and the artist's genres (from Spotify, or [MusicBrainz](https://musicbrainz.org) when Spotify has none). If a guess is wrong, point at the lyrics, click the little tag that shows above them and pick another look; it's remembered for that song. Turn it off under **Style**.
- **Music videos** are found on YouTube automatically, once per song (results are remembered). If a video is out of sync, change **Video timing** under **Style** (also back at zero the next time). Putting lyrics over a YouTube video goes against YouTube's embed rules, so keep this app for yourself and don't publish it.
- The free YouTube key allows about 100 new song look-ups a day.

## For developers: checking changes without a Spotify account

`dev/` has a pretend Spotify (`fake-spotify.js`) and a script that tries the built app against it: `npm run build`, then `node dev/check.mjs` (needs [Playwright](https://playwright.dev) installed, for example with `npm install -g playwright`). `desktop/memtest/run.sh` measures the desktop app's memory.
