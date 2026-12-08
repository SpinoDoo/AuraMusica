# AuraMusica v2.1

Self-hosted music streaming for a small library: MP3 uploads with ID3 metadata, albums, artists,
fuzzy search, playlists, synced LRC lyrics, favorites, listening statistics, public profiles and
a personal Wrapped card. Node.js + Express 5 + SQLite on the server, a dependency-free SPA on the
client, installable as a PWA.

v1 was a player with accounts, uploads and playlists. v2 turned it into a personal library:

- **Profile page** – listening minutes, plays, uploads, favorites, playlists, day streak, a 7-day
  activity chart, top artists, top songs, recent listens, your uploads (with delete and LRC badge),
  liked songs and playlists, plus an editable bio.
- **Real favorites** – a `favorites` table and a heart that is not a playlist called "Favorites"
  anymore. Existing v1 "Favorites" playlists are migrated automatically.
- **Persistent synced lyrics** – LRC is stored with the song (upload field or the player's
  "Load LRC" button) and loaded for every listener. The v1 session-only limit is gone.
- **Listening history** – playback is reported in 15-second chunks under a per-play session id, so
  time accumulates accurately without inflating the play count.
- **Library hygiene** – durations stored from ID3, playlist covers actually persisted, uploader or
  admin can delete a song and its files, first account is the admin.
- **Production hardening** – migrations, env-driven config, loopback binding by default, security
  headers/CSP, login rate limiting, upload size and MIME limits, JSON error handling, health check,
  `no-store` on API responses, escaped user content in the UI, no silent mock-data fallback.

v2.1 adds the library and sharing layer:

- **Collection pages** – album, artist, playlist and shared-playlist views with cover, metadata,
  play-all and (for artists) an artist-radio action.
- **Grouped search** – songs, albums and artists in separate result sections.
- **Playlist tools** – rename, cover, duplicate, drag-free track reordering, remove, share link and
  revoke. Anyone can open a shared link; signed-in users can copy it into their own library.
- **Playlist import** – paste an `Artist - Title` list or import Spotify/YouTube Music CSV, M3U or
  JSON exports. Tracks are matched against the library and missing ones are listed for manual upload;
  no audio is downloaded from third-party services.
- **Editing** – uploader/admin song editor (title, artist, album, track number) and admin album
  metadata editing, both available from the collection pages.
- **Profiles** – public profile at `?u=<username>`, copyable profile links, uploader links, admin
  moderation list and a downloadable 1080×1080 Wrapped recap card.
- **Account security** – password change with current-password verification, in addition to the
  existing login rate limiting and JWT checks.
- **Uploads and player** – multi-file upload with progress, 2000-song quota, playback speed
  (0.75×–2×), fullscreen synced lyrics, queue save/clear actions, PWA manifest/service worker and
  generated icons.
- **Operations** – OpenAPI description, `npm run backup` with retention, Dockerfile/Compose and
  Hungarian course documentation in [docs/PROJEKT.md](docs/PROJEKT.md), including the three course
  roles, I–IV. phase schedule, deliverables, 10-minute demo and evaluation matrix.

## Requirements

- Node.js 20 or newer (tested on Node 25)
- npm
- Optional: Caddy (or another reverse proxy) for HTTPS

## Quick start

```bash
npm install
cp .env.example .env
# edit .env and set JWT_KEY to a long random value, e.g. openssl rand -hex 32
npm run db:init      # creates/updates music.db (safe to re-run)
npm start            # http://127.0.0.1:3000
```

Open <http://127.0.0.1:3000>, register the first account (it becomes the admin) and upload an MP3.
Put existing files into `music/` and run `npm run scan` to import them with metadata, covers and
durations.

### Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `JWT_KEY` | required | Signing secret for 14-day JWTs. The server refuses to start without it. |
| `PORT` | `3000` | HTTP port. |
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` only if the proxy is on another host/container. |
| `DB_PATH` | `./music.db` | SQLite file, useful for tests and staging. |

`.env` is never committed. `music/`, `covers/` and `music.db*` are runtime data.

### Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Start the server. |
| `npm run dev` | Start with `node --watch`. |
| `npm run db:init` | Apply pending migrations. |
| `npm run scan` | Import new MP3s from `music/` and backfill missing durations. |
| `npm run backup` | Online SQLite backup into `backups/`, keeping the last 14 files. |
| `npm test` | End-to-end API tests on a temporary database (20 checks). |

## API overview

All `/api` responses are JSON and `Cache-Control: no-store`. Send
`Authorization: Bearer <token>` for authenticated routes.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/api/register` | – | Create an account (3–24 char username, valid email, 8+ char password). First user is admin. |
| POST | `/api/login` | – | Returns a 14-day JWT, username and admin flag. |
| GET | `/api/songs` | optional | Catalogue with `is_favorite`, `has_lyrics` and uploader flags. |
| GET | `/api/albums`, `/api/albums/:id` | optional | Albums and their ordered tracks. |
| PATCH | `/api/albums/:id` | admin | Edit album title, artist and release year. |
| GET | `/api/artists`, `/api/artists/:name` | optional | Artists with song/album counts, songs and albums. |
| GET | `/api/search?q=` | optional | Typo-tolerant search over title, artist and album. |
| GET | `/api/search/grouped?q=` | optional | Songs, albums and artists in one response. |
| GET | `/api/favorites` | yes | Liked songs. |
| POST/DELETE | `/api/favorites/:songId` | yes | Like/unlike. |
| GET | `/api/songs/:id/lyrics` | – | Stored LRC text. |
| PUT | `/api/songs/:id/lyrics` | yes | Save or clear LRC (max 100k chars). |
| POST | `/api/listen` | yes | Add `{ songId, seconds, sessionId }` to the current playback session. |
| GET | `/api/me` | yes | Private profile: user, stats, top artists/songs, 7-day activity, recent listens, uploads, playlists. |
| PATCH | `/api/me` | yes | Update bio (max 280 chars). |
| PATCH | `/api/me/password` | yes | Change password with `{ currentPassword, newPassword }`. |
| GET | `/api/users` | – | Public community directory with uploader summaries and counts. |
| GET | `/api/users/:username` | – | Public profile without email. |
| POST | `/api/upload` | yes | Multipart: `song` (MP3), optional `cover`, optional `lyrics` text, title/artist/album. |
| PATCH | `/api/songs/:id` | yes | Uploader/admin edits title, artist, album and track number. |
| DELETE | `/api/songs/:id` | yes | Uploader or admin deletes the row, files, likes and history. |
| GET/POST | `/api/playlists` | yes | List with songs, or create `{ name, cover? }`. |
| POST | `/api/playlists/import` | yes | Import metadata (`tracks`, max 500), match the library, return missing tracks. |
| GET/PATCH/DELETE | `/api/playlists/:id` | yes | Detail with ordered songs; rename/cover; delete. |
| POST | `/api/playlists/:id/duplicate` | yes | Copy a playlist and its ordered songs. |
| PATCH | `/api/playlists/:id/reorder` | yes | Persist `{ songIds }` in the new order. |
| POST/DELETE | `/api/playlists/:id/share` | yes | Create/reuse or revoke a public share token. |
| GET | `/api/shared/:token` | – | Public shared playlist and songs. |
| POST | `/api/shared/:token/copy` | yes | Copy a shared playlist into your account. |
| POST/DELETE | `/api/playlists/:id/songs[/:songId]` | yes | Add/remove tracks. |
| GET | `/api/health` | – | Liveness + database check. |

A machine-readable OpenAPI 3.1 description is in [`openapi.yaml`](openapi.yaml).

## Data model

`users` (bio, admin flag), `songs` (lyrics, duration, uploader), `albums`, `playlists` (cover),
`playlist_songs`, `favorites`, and `listen_events` (seconds + per-play `session_id`). Migrations are
tracked in `schema_migrations`; both `npm start` and `npm run db:init` apply pending ones safely.

Statistics are derived, not stored twice: `seconds_listened` is the sum of events, `plays` counts
distinct playback sessions, top artists/songs group events, and the 7-day chart buckets events by
UTC day.

## Deployment (Oracle + Caddy)

The app already runs behind Caddy with HTTPS. Keep the app on a loopback port and let Caddy handle
TLS, HTTP/2 and compression:

```caddyfile
music.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3000
}
```

- `HOST=127.0.0.1` is the safe default. If Caddy runs in a container, set `HOST=0.0.0.0` and restrict
  the port with the host firewall.
- Caddy terminates TLS, so the app trusts `X-Forwarded-*` (`trust proxy`) and returns
  `Secure`-compatible behaviour through HTTPS.
- Static `/music` and `/covers` are served with a 7-day immutable cache; filenames are unique.
- `/api/health` is suitable for a systemd/Caddy health check or uptime monitor.
- Back up `music.db` with `npm run backup` (or `sqlite3 music.db ".backup backup.db"`) and keep the
  `music/` and `covers/` folders. `npm run db:init` after restoring an older database upgrades it in
  place. `BACKUP_DIR` and `BACKUP_KEEP` tune the backup script.
- `Dockerfile` and `docker-compose.yml` build a single-node deployment. The compose file binds the
  app to `127.0.0.1:3000` and mounts `music/`, `covers/`, `backups/` and `music.db`; put Caddy in
  front of it.
- Run the process under systemd/pm2 and keep `.env` out of version control.

## Tests

`npm test` starts the server on a random port with a temporary `DB_PATH` and verifies registration,
login, admin promotion, uploads with lyrics/duration, a second upload, song editing, artist and
grouped search, favorites, lyrics update, listening session aggregation, profile stats and bio,
playlist detail/rename/reorder/duplicate/sharing, public shared view, copying, public-profile privacy,
password change, ownership rules and deletion.
It does not touch the real database.

## v1 → v2 upgrade notes

- Migrations add `songs.lyrics`, `songs.duration`, `playlists.cover`, `users.bio`, `users.is_admin`,
  `listen_events.session_id`, the `favorites` table and indexes.
- Likes stored in an auto-created playlist named `Favorites` are copied into `favorites`, and that
  pseudo-playlist is removed. A pre-migration copy is kept as `music.db.v1-backup` on this machine.
- The first existing account becomes admin. Uploaders can always delete their own songs; admins can
  delete any song.
- The frontend no longer falls back to SoundHelix/Picsum mock data when the API fails; it shows an
  error or empty state instead.

## Known limitations / next steps

- JWTs are kept in `localStorage` (simple for the course demo); an httpOnly refresh-cookie flow
  would be the next security step.
- No email verification, password reset, 2FA or account deletion UI yet; these need an email/SMS
  provider and more secrets.
- Realtime collaborative playlists and queue sync need a WebSocket/SSE layer.
- Equalizer, gapless playback and ReplayGain need deeper Web Audio work.
- SQLite and local files are single-node; object storage + a job queue would be needed for a large
  library or transcoding.
- The repository currently tracks `node_modules`; run `git rm -r --cached node_modules` once to stop
  committing dependencies (the new `.gitignore` already excludes them).
