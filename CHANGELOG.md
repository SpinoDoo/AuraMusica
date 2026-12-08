# Changelog

## 2.1.0 – 2026-12-07

### Library and discovery

- Album, artist, playlist and shared-playlist detail pages with cover, metadata, track list and play-all.
- Grouped search results: songs, albums and artists in separate sections.
- Artist pages with album grid and an artist-radio action.
- Playlist metadata import from pasted `Artist - Title` lists or CSV/M3U/JSON exports, with library
  matching and a missing-track list that opens the upload form.
- Playlist duplicate action and `POST /api/playlists/:id/duplicate` with ordered song copying.
- Playlist rename, cover change, track reordering and track removal.
- Public share links (`?share=<token>`) with revoke and "copy to my playlists".
- Song editor for title, artist, album and track number (uploader or admin).
- Album metadata editor for admins, opened from the album page.
- Password change with current-password verification.
- Copyable public-profile link and a confirmation before deleting a playlist.
- Multi-file upload with an XHR progress bar and per-file status.
- Public profiles at `?u=<username>`; uploader links from the context menu.
- Public community directory on the home page, with profile cards for every uploader.
- Clickable artist names in song rows, cards, the player and the queue open the artist collection.
- Admin moderation card listing every upload with edit/delete.
- Downloadable 1080×1080 Wrapped recap card drawn on a canvas.

### Player and PWA

- Installable PWA: manifest, generated icons, service-worker app-shell cache for static assets.
- Fullscreen synced lyrics with Escape to exit.
- Playback speed selector (0.75×–2×), persisted with the other audio settings.
- Queue tools: save the current queue as a new playlist, or clear upcoming tracks while keeping the
  current song.
- Upload quota (2000 songs per account) and an upload rate limit.

### API and operations

- Migration `004-playlist-sharing` adds `playlists.share_token` and a unique index.
- Endpoints for artists, grouped search, playlist detail/edit/reorder/duplicate/share/copy/import, public profiles, the community directory, song/album editing.
- OpenAPI 3.1 description in `openapi.yaml`.
- `npm run backup` uses SQLite's online backup API and keeps the last 14 files.
- `Dockerfile`, `docker-compose.yml` and `.dockerignore` for a single-node container deployment.
- 20 API checks, including sharing, copying, reordering, importing, editing, grouped search, public-profile privacy and password change.
- Hungarian course/project documentation in `docs/PROJEKT.md` expanded to cover the second brief:
  three roles with RACI, I–IV. phase schedule, deliverables, 10-minute demo elements, evaluation
  matrix and the playlist-import flow.

### Deferred

- Realtime collaborative playlists and queue sync need a WebSocket/SSE layer.
- Equalizer, gapless playback and ReplayGain need deeper Web Audio work.
- Email verification, password reset and 2FA need an email/SMS provider and additional secrets.
- Automatic audio downloads from Spotify/YouTube Music via yt-dlp are intentionally not implemented;
  importing metadata and uploading files you have rights to is the supported path.
- ESLint, Playwright E2E, server split and staging deployment remain future work.
