# AutoTube Studio

Bulk YouTube uploading in the browser. Drop a folder of videos, let AI write the titles, descriptions and tags, then upload them on a schedule.

**Live:** https://autotube.privacy360.online

![AutoTube Studio landing page](docs/screenshot.webp)

## Features

- **Folder upload:** drop a folder or pick several videos. Resumable uploads go straight from the browser to YouTube, with speed and time remaining.
- **AI metadata:** title, description, tags, category and playlist for each video. You can review and edit them, or regenerate a single field.
- **Scheduling:** let AI space out the videos, or use a fixed gap from 1 to 24 hours. Scheduled, public, unlisted or private.
- **Playlists:** match an existing playlist or create a new one.
- **Shorts:** detected automatically and tagged `#Shorts`.
- **Trimming:** remove an intro or outro, with a fast lossless cut or an exact one. AI can suggest the cut points.
- **Default rules:** title prefix, description footer, fixed tags and a made-for-kids setting for every batch.
- **Lower AI cost:** clear file names are analysed without sending frames, results are cached, and a template mode uses no AI. A panel shows tokens used.

## Run it locally

Needs Node.js 22.18 or newer. Trimming also needs `ffmpeg` and `ffprobe` on your PATH.

```bash
npm install
cp .env.example .env   # add GEMINI_API_KEY
npm run dev            # http://localhost:3000
```

To run the production build: `npm run build`, then `NODE_ENV=production npm start`.

### Google sign-in

Sign-in uses the Firebase project in `firebase-applet-config.json`. To use your own:

1. Enable Google sign-in in Firebase and add your domain to the authorised domains.
2. Enable the YouTube Data API v3 in the same Google Cloud project.
3. Allow the `youtube.upload` and `youtube` scopes on the OAuth consent screen.

The YouTube access token is kept in memory only, so you sign in again after a page reload. Uploads count against the project's YouTube API quota.

## Project structure

| Path | Contents |
|---|---|
| `src/App.tsx` | Upload queue and app state |
| `src/components/` | Drop zone, review, tracker, rules and tokens screens |
| `src/services/youtube.ts` | Uploads, playlists and channel details |
| `src/services/ai.ts` | Calls to the AI routes |
| `src/utils/tokenSaver.ts` | Cache, templates and fixed schedules |
| `server.ts` | AI routes (Gemini) and FFmpeg trimming |

## Hosting

Cloudflare deploys `main` as a static site, so `server.ts` does not run there. AI metadata, AI scheduling and trimming need the `/api` routes, so they work only where the Node server is running. Without it, the app switches to title templates and a fixed upload gap.
