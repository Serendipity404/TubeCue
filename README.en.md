<h1><img src="assets/icon.svg" width="36" height="36" alt="TubeCue icon" align="absmiddle"> TubeCue</h1>

[简体中文](README.md) · **English** · [日本語](README.ja.md)

[![Latest release](https://img.shields.io/github/v/release/Serendipity404/TubeCue)](https://github.com/Serendipity404/TubeCue/releases/latest) [![CI](https://github.com/Serendipity404/TubeCue/actions/workflows/ci.yml/badge.svg)](https://github.com/Serendipity404/TubeCue/actions/workflows/ci.yml) [![License](https://img.shields.io/badge/license-ISC-blue)](LICENSE)

A userscript for YouTube on desktop and mobile. Watch with two subtitle tracks, search for a phrase, jump to the line and loop the passage to hear it again.

**[Install from Greasy Fork](https://greasyfork.org/en/scripts/609294)** · [Download from GitHub](https://github.com/Serendipity404/TubeCue/releases/latest/download/enhancer-for-youtube.user.js) · [Release notes](https://github.com/Serendipity404/TubeCue/releases)

## Quick start

**Already installed?** Check for updates on the existing entry in your userscript manager. Reinstalling after the rename may create a duplicate.

1. Install [Violentmonkey](https://violentmonkey.github.io/get-it/) if you don't already have a userscript manager.
2. Open the [Greasy Fork listing](https://greasyfork.org/en/scripts/609294), select **Install this script** and confirm in your manager.
3. Reload a YouTube video and click the gear on the script's toolbar. If the toolbar is hidden, open `TubeCue settings` from your userscript manager's menu.

The interface follows YouTube’s display language and falls back to Simplified Chinese. At the top of Settings, choose **English**, **简体中文**, **繁體中文** or **日本語**, or select **Follow YouTube** to restore automatic selection. This has no effect on your subtitle languages.

Subtitle enhancements and scrolling comments are off by default. Both are under **Personalization**. Tested on desktop Chrome and Firefox for Android. See the [Android test notes in Chinese](FIREFOX-ANDROID.md).

## Watch with bilingual subtitles

Open **Settings → Personalization → Subtitles** and turn on **Enable enhanced subtitles**. For an English talk with Japanese subtitles, set **Preferred language** to English, set **Translate to** to Japanese and enable **Bilingual subtitles**.

<p align="center"><img src=".github/assets/subtitles.png" width="720" alt="Subtitle settings with a two-line English and Chinese preview, four presets, margins, alignment and width controls"></p>

| Goal | How to do it |
| --- | --- |
| Style each language | Expand **Original subtitle style** and **Translated subtitle style**. Preview fonts, colors, backgrounds, outlines, shadows and spacing, or start with one of four presets. |
| Move the captions | Select **Custom** to adjust position, margins, alignment and width. Bilingual mode, auto-translation, local files and nonzero offsets automatically use the custom renderer. |
| Find a phrase | Select **Load subtitles**, search and click a line to seek. The list and downloads work even when subtitle enhancements are off. |
| Fix timing | Move captions in 0.1-second steps or enter milliseconds. Positive values delay captions. Select **Reset offset** to return to zero. |
| Load a local file | Use a UTF-8 SRT or WebVTT file as either track. Each file can contain up to 30,000 cues and 5 MB of data. Files stay on your device. Changing videos clears the files and offset. |
| Save subtitles | Export the original, translation or both as SRT or TXT. Search filters don't trim the export. SRT keeps the original timing unless you select **Apply offset**. |

**While subtitles load**　On recorded videos, bilingual mode and auto-translation hide YouTube’s word-by-word captions. You may see a brief gap before the first full cue appears. If the original arrives first, the translation joins it in bilingual mode or replaces it in translation-only mode. If the translation arrives first, it appears immediately.

**Availability**　TubeCue prefers existing tracks and uses YouTube’s automatic translation when available. If YouTube returns an empty response, the script may briefly switch the player’s caption track to load it. The original stays visible if translation fails. If neither track loads, TubeCue restores YouTube CC. Live streams support live CC or local files. System fullscreen falls back to native CC when overlays are unavailable.

## Other features

| Feature | What you can do |
| --- | --- |
| Playback and volume | Set default speed, volume and adjustment steps. Loop a whole video or a section. Manual volume changes last for the current video. |
| Quality and formats | Set separate preferences for videos, playlists, embeds, pop-outs and fullscreen. Selecting 1080p prefers 1080p Premium (enhanced bitrate) when available for your account and video. Otherwise, TubeCue uses standard 1080p or a lower available resolution. Codec and frame-rate restrictions take effect after a reload and may reduce available resolutions. |
| Scrolling comments | Turn on **Enable scrolling comments** to cycle through up to 100 top-level comments or show incoming live chat. Adjust size, opacity, speed, density and placement. Regular comments aren't tied to timestamps. |
| Mini player and navigation | Keep a draggable player in view while scrolling, pop the video out into a separate window, or open video links in a new foreground tab. |
| Appearance and toolbar | Reorder and position buttons, choose a dark or custom theme, add CSS and hide page elements. |
| Settings and backups | Customize shortcuts, sync preferences across tabs and import or export JSON. Backups exclude subtitle text, local files, searches and timing offsets. |

### Default shortcuts

| Action | Shortcut |
| --- | --- |
| Speed up / slow down | `Alt + ↑` / `Alt + ↓` or `Ctrl + mouse wheel` in 0.02× steps |
| Restore your preferred speed | `Ctrl + click the video` |
| Reset to 1× | `Alt + 0` or `Ctrl + Shift + click the video` |
| Take a screenshot / toggle theater mode | `Alt + S` / `Alt + C` |

## Troubleshooting

- **Empty subtitle list?** Check that the video has CC, wait for ads to finish and select **Reload subtitles**. If the timeline is unavailable, try a local file.
- **Want native CC back?** Turn off bilingual mode and auto-translation, remove local files, reset the offset and select **YouTube default**, or disable subtitle enhancements altogether.
- **Actions firing twice?** Temporarily disable other scripts or extensions that control the same feature and reload. Open **Backup & diagnostics** for runtime details.

## Local development

Use Node.js 24 LTS (24.15.0 or later in the 24.x series). The installation links above provide a ready-to-use build.

```sh
npm ci
npm test
npm run build
```

`npm run dev` starts the development server. The build runs type checks and produces `dist/enhancer-for-youtube.user.js`. Run `npm exec vite preview -- --host 127.0.0.1 --port 4173 --strictPort` to [install the local build](http://127.0.0.1:4173/enhancer-for-youtube.user.js) in a browser on the same machine.

[Testing guide in Chinese](TESTING.md) · [Settings](src/config.ts) · [Player lifecycle](src/runtime.ts) · [Subtitles](src/subtitles.ts) · [Report an issue](https://github.com/Serendipity404/TubeCue/issues)

Built with Vue 3, TypeScript, Vite and vite-plugin-monkey. Shadow DOM isolates the interface styles. Enhancer for YouTube™ 3.0.19 served as a feature reference. The code and interface were developed independently, without the extension's code, icons or third-party theme files. Licensed under the [ISC License](LICENSE).
