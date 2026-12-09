# Usage Bars

A small window for your Linux desktop that shows your Claude plan limits: the
5-hour limit, the weekly limit for all models, and the weekly Fable limit, each
with when it resets. It's the same bars as claude.ai → Settings → Usage, without
opening the website. It also adds a tray icon and pops up a notice at 75%, 90% and 100%.

It does **not** show cost, model split, cache hit, or what each project used:
claude.ai doesn't share those numbers.

## Install (Ubuntu, Debian, Mint)

1. Open the download page:
   https://github.com/joaquimbellot-cpu/spotifyesthetic/releases/tag/usage-bars-latest
2. Download the file ending in `.deb`.
3. Open a terminal in your Downloads folder and run:
   ```
   sudo apt install ./Usage-Bars-*.deb
   ```
4. Open **Usage Bars** from your apps menu.

(On other Linux versions, download the `.AppImage` instead, right-click it →
Properties → Permissions → allow running as a program, then double-click it.)

## First run

1. Click **Log in to Claude**.
2. Choose **Continue with email** and type your email. Google sign-in usually
   doesn't work inside apps.
3. If claude.ai emails you a sign-in link, right-click the link, copy it, paste it
   into the box in Usage Bars and click **Open**.
4. The login window closes by itself and the bars appear. They refresh every 2 minutes.

Tick **Start when I log in** to have it open with your computer. Closing the window
keeps it in the top-bar tray; quit from the tray menu.

## Good to know

- Your claude.ai login stays inside this app on your computer. It isn't sent anywhere
  except claude.ai. **Log out** in the window removes it.
- It reads the same unofficial address the claude.ai settings page uses. If claude.ai
  changes it, the app shows an error until it's updated.

## For developers

```
cd usage-bars
npm install
npm start          # real data (log in in the app)
npm run sample     # made-up numbers, no login
npm run dist:linux # builds release/*.deb and release/*.AppImage
```
