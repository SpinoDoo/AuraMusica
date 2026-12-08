const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const Fuse = require('fuse.js');
require('dotenv').config();

const { openDatabase, migrate, databasePath, ROOT } = require('./backend/db');

const JWT_SECRET = process.env.JWT_KEY;
if (!JWT_SECRET) {
    throw new Error('JWT_KEY is missing. Copy .env.example to .env and set a long random value.');
}
if (JWT_SECRET.length < 16) {
    console.warn('Warning: JWT_KEY is short. Use at least 32 random characters in production.');
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const MUSIC_DIR = path.join(ROOT, 'music');
const COVERS_DIR = path.join(ROOT, 'covers');
const PUBLIC_DIR = path.join(ROOT, 'public');

for (const dir of [MUSIC_DIR, COVERS_DIR]) fs.mkdirSync(dir, { recursive: true });

const db = openDatabase();
migrate(db);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

/* --------------------------------------------------------------------------
   Security, caching and parsing
   -------------------------------------------------------------------------- */
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: https:",
        "media-src 'self' blob:",
        "connect-src 'self'",
        "font-src 'self' data:",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
        "form-action 'self'"
    ].join('; '));
    next();
});

app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

app.use('/music', express.static(MUSIC_DIR, { maxAge: '7d', immutable: true }));
app.use('/covers', express.static(COVERS_DIR, { maxAge: '7d', immutable: true }));
app.use(express.static(PUBLIC_DIR));
app.use(express.json({ limit: '256kb' }));

app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
        if (!req.path.startsWith('/api/health')) {
            console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`);
        }
    });
    next();
});

/* --------------------------------------------------------------------------
   Helpers
   -------------------------------------------------------------------------- */
// music-metadata is ESM-only, so it is loaded lazily: a top-level require()
// would throw ERR_REQUIRE_ESM on the Node 20 runtime this project supports.
let metadataParser = null;
async function parseAudioMetadata(filePath) {
    metadataParser ??= await import('music-metadata');
    return metadataParser.parseFile(filePath);
}

// Multer writes files before the request body is validated; remove them again
// when the upload is rejected so nothing is orphaned in music/ or covers/.
function discardUpload(songFile, coverFile, coverPath) {
    const files = [
        songFile?.filename ? path.join(MUSIC_DIR, songFile.filename) : null,
        (coverFile?.filename || coverPath) ? path.join(COVERS_DIR, coverFile?.filename || coverPath) : null
    ];
    for (const file of files) {
        if (!file) continue;
        try { fs.unlinkSync(file); } catch { /* nothing left to clean up */ }
    }
}

const SONG_COLUMNS = `
    s.id, s.title, s.artist, s.filename, s.cover_path, s.album_id, s.track_number,
    s.uploaded_by, s.duration, s.created_at,
    CASE WHEN s.lyrics IS NOT NULL AND TRIM(s.lyrics) <> '' THEN 1 ELSE 0 END AS has_lyrics,
    a.title AS album_title, a.cover_path AS album_cover, u.username AS uploader
`;

function serializeSong(row) {
    return {
        ...row,
        album: row.album_title || null,
        has_lyrics: Boolean(row.has_lyrics),
        is_favorite: Boolean(row.is_favorite),
        url: `/music/${row.filename}`,
        cover: row.cover_path ? `/covers/${row.cover_path}` : null
    };
}

function fetchSongs(userId, { where = '', params = [], order = 's.created_at DESC, s.id DESC', limit = null } = {}) {
    const favoriteSelect = userId
        ? ', EXISTS(SELECT 1 FROM favorites f WHERE f.song_id = s.id AND f.user_id = ?) AS is_favorite'
        : ', 0 AS is_favorite';
    const sql = `
        SELECT ${SONG_COLUMNS}${favoriteSelect}
        FROM songs s
        LEFT JOIN albums a ON a.id = s.album_id
        LEFT JOIN users u ON u.id = s.uploaded_by
        ${where ? `WHERE ${where}` : ''}
        ORDER BY ${order}
        ${limit ? `LIMIT ${Number(limit)}` : ''}
    `;
    const queryParams = userId ? [userId, ...params] : params;
    return db.prepare(sql).all(...queryParams).map(serializeSong);
}

function fetchSong(userId, id) {
    return fetchSongs(userId, { where: 's.id = ?', params: [id], limit: 1 })[0] || null;
}

function dayKey(date) {
    return date.toISOString().slice(0, 10);
}

function listeningStreak(userId) {
    const dates = db.prepare(`
        SELECT DISTINCT date(played_at) AS day
        FROM listen_events
        WHERE user_id = ?
        ORDER BY day DESC
    `).all(userId).map(row => row.day);

    if (!dates.length) return 0;
    const days = new Set(dates);
    const today = new Date();
    let cursor = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    if (!days.has(dayKey(cursor))) {
        cursor.setUTCDate(cursor.getUTCDate() - 1);
        if (!days.has(dayKey(cursor))) return 0;
    }

    let streak = 0;
    while (days.has(dayKey(cursor))) {
        streak++;
        cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
    return streak;
}

function buildProfile(userId, { includePrivate = false } = {}) {
    const user = db.prepare(`
        SELECT id, username, email, bio, is_admin, created_at
        FROM users WHERE id = ?
    `).get(userId);
    if (!user) return null;

    const totals = db.prepare(`
        SELECT COUNT(DISTINCT COALESCE(session_id, 'legacy-' || id)) AS plays,
               COALESCE(SUM(seconds_listened), 0) AS seconds
        FROM listen_events WHERE user_id = ?
    `).get(userId);

    const uploads = db.prepare('SELECT COUNT(*) AS count FROM songs WHERE uploaded_by = ?').get(userId).count;
    const favorites = db.prepare('SELECT COUNT(*) AS count FROM favorites WHERE user_id = ?').get(userId).count;
    const playlistCount = db.prepare('SELECT COUNT(*) AS count FROM playlists WHERE user_id = ?').get(userId).count;

    const topArtists = db.prepare(`
        SELECT COALESCE(NULLIF(TRIM(s.artist), ''), 'Unknown artist') AS artist,
               COUNT(DISTINCT COALESCE(le.session_id, 'legacy-' || le.id)) AS plays,
               COALESCE(SUM(le.seconds_listened), 0) AS seconds
        FROM listen_events le
        JOIN songs s ON s.id = le.song_id
        WHERE le.user_id = ?
        GROUP BY artist
        ORDER BY seconds DESC, plays DESC
        LIMIT 5
    `).all(userId);

    const topSongs = db.prepare(`
        SELECT s.id, s.title, s.artist, s.filename, s.cover_path, s.duration,
               COUNT(DISTINCT COALESCE(le.session_id, 'legacy-' || le.id)) AS plays,
               COALESCE(SUM(le.seconds_listened), 0) AS seconds
        FROM listen_events le
        JOIN songs s ON s.id = le.song_id
        WHERE le.user_id = ?
        GROUP BY s.id
        ORDER BY seconds DESC, plays DESC
        LIMIT 5
    `).all(userId).map(song => ({
        ...song,
        url: `/music/${song.filename}`,
        cover: song.cover_path ? `/covers/${song.cover_path}` : null
    }));

    const dailyRows = db.prepare(`
        SELECT date(played_at) AS day,
               COALESCE(SUM(seconds_listened), 0) AS seconds,
               COUNT(DISTINCT COALESCE(session_id, 'legacy-' || id)) AS plays
        FROM listen_events
        WHERE user_id = ? AND played_at >= datetime('now', '-8 days')
        GROUP BY day
    `).all(userId);
    const dailyMap = new Map(dailyRows.map(row => [row.day, row]));
    const daily = [];
    const today = new Date();
    for (let offset = 6; offset >= 0; offset--) {
        const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset));
        const key = dayKey(date);
        const row = dailyMap.get(key);
        daily.push({ date: key, seconds: row?.seconds || 0, plays: row?.plays || 0 });
    }

    const recentListens = db.prepare(`
        SELECT le.played_at, le.seconds_listened,
               s.id, s.title, s.artist, s.filename, s.cover_path, s.duration
        FROM listen_events le
        JOIN songs s ON s.id = le.song_id
        WHERE le.user_id = ?
        ORDER BY le.played_at DESC, le.id DESC
        LIMIT 12
    `).all(userId).map(row => ({
        ...row,
        is_favorite: false,
        url: `/music/${row.filename}`,
        cover: row.cover_path ? `/covers/${row.cover_path}` : null
    }));

    const uploadedSongs = fetchSongs(userId, {
        where: 's.uploaded_by = ?',
        params: [userId],
        order: 's.created_at DESC, s.id DESC'
    });

    const playlists = db.prepare(`
        SELECT p.id, p.name, p.cover, COUNT(ps.song_id) AS song_count, p.created_at
        FROM playlists p
        LEFT JOIN playlist_songs ps ON ps.playlist_id = p.id
        WHERE p.user_id = ?
        GROUP BY p.id
        ORDER BY p.created_at DESC
    `).all(userId);

    return {
        user: {
            id: user.id,
            username: user.username,
            ...(includePrivate ? { email: user.email } : {}),
            bio: user.bio || '',
            is_admin: Boolean(user.is_admin),
            created_at: user.created_at
        },
        stats: {
            seconds_listened: totals.seconds,
            minutes_listened: Math.round(totals.seconds / 60),
            plays: totals.plays,
            uploads,
            favorites,
            playlists: playlistCount,
            streak: listeningStreak(userId)
        },
        top_artists: topArtists,
        top_songs: topSongs,
        daily,
        recent_listens: recentListens,
        uploaded_songs: uploadedSongs,
        playlists
    };
}

function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 20 } = {}) {
    const buckets = new Map();
    const timer = setInterval(() => {
        const now = Date.now();
        for (const [key, bucket] of buckets) {
            if (bucket.resetAt <= now) buckets.delete(key);
        }
    }, windowMs);
    timer.unref?.();

    return (req, res, next) => {
        const key = req.ip || req.socket.remoteAddress || 'unknown';
        const now = Date.now();
        let bucket = buckets.get(key);
        if (!bucket || bucket.resetAt <= now) {
            bucket = { count: 0, resetAt: now + windowMs };
            buckets.set(key, bucket);
        }
        bucket.count++;
        if (bucket.count > max) {
            res.setHeader('Retry-After', Math.ceil((bucket.resetAt - now) / 1000));
            return res.status(429).json({ error: 'Too many attempts, try again later.' });
        }
        next();
    };
}

const loginLimiter = createRateLimiter({ max: 25 });
const registerLimiter = createRateLimiter({ max: 15 });
const uploadLimiter = createRateLimiter({ max: 80 });

function uploadQuota(req, res, next) {
    const count = db.prepare('SELECT COUNT(*) AS count FROM songs WHERE uploaded_by = ?').get(req.user.id).count;
    if (count >= 2000) {
        return res.status(403).json({ error: 'Upload limit reached (2000 songs per account)' });
    }
    next();
}

/* --------------------------------------------------------------------------
   Authentication
   -------------------------------------------------------------------------- */
function readToken(req) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) return null;
    return header.slice(7).trim();
}

function verifyToken(token) {
    try {
        const payload = jwt.verify(token, JWT_SECRET);
        return db.prepare('SELECT id, username, is_admin FROM users WHERE id = ?').get(payload.id) || null;
    } catch {
        return null;
    }
}

function optionalAuth(req, res, next) {
    const token = readToken(req);
    req.user = token ? verifyToken(token) : null;
    next();
}

function requireAuth(req, res, next) {
    const token = readToken(req);
    if (!token) return res.status(401).json({ error: 'No token provided' });
    const user = verifyToken(token);
    if (!user) return res.status(403).json({ error: 'Invalid or expired token' });
    req.user = user;
    next();
}

/* --------------------------------------------------------------------------
   Auth routes
   -------------------------------------------------------------------------- */
app.post('/api/register', registerLimiter, async (req, res) => {
    const username = String(req.body?.username || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!username || !password || !email) {
        return res.status(400).json({ error: 'At least one field is empty' });
    }
    if (!/^[A-Za-z0-9_.-]{3,24}$/.test(username)) {
        return res.status(400).json({ error: 'Username must be 3-24 characters (letters, numbers, . _ -)' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Invalid email address' });
    }
    if (password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }

    if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) {
        return res.status(409).json({ error: 'Username already taken' });
    }
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
        return res.status(409).json({ error: 'Email already registered' });
    }

    const passwordHash = await bcrypt.hash(password, 13);
    const isFirstUser = db.prepare('SELECT COUNT(*) AS count FROM users').get().count === 0;
    const result = db.prepare(
        'INSERT INTO users (username, email, password_hash, is_admin) VALUES (?, ?, ?, ?)'
    ).run(username, email, passwordHash, isFirstUser ? 1 : 0);

    res.status(201).json({ id: result.lastInsertRowid, username, is_admin: isFirstUser });
});

app.post('/api/login', loginLimiter, async (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user) return res.status(401).json({ error: 'Invalid username or password' });

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return res.status(401).json({ error: 'Invalid username or password' });

    const token = jwt.sign(
        { id: user.id, username: user.username, is_admin: Boolean(user.is_admin) },
        JWT_SECRET,
        { expiresIn: '14d' }
    );
    res.json({ token, id: user.id, username: user.username, is_admin: Boolean(user.is_admin) });
});

/* --------------------------------------------------------------------------
   Catalogue
   -------------------------------------------------------------------------- */
app.get('/api/songs', optionalAuth, (req, res) => {
    res.json(fetchSongs(req.user?.id || null, { order: 's.created_at DESC, s.id DESC' }));
});

app.get('/api/albums', optionalAuth, (req, res) => {
    const albums = db.prepare(`
        SELECT a.*, COUNT(s.id) AS song_count
        FROM albums a
        LEFT JOIN songs s ON s.album_id = a.id
        GROUP BY a.id
        ORDER BY a.title COLLATE NOCASE
    `).all();

    res.json(albums.map(album => ({
        ...album,
        cover: album.cover_path ? `/covers/${album.cover_path}` : null
    })));
});

app.get('/api/albums/:id', optionalAuth, (req, res) => {
    const album = db.prepare('SELECT * FROM albums WHERE id = ?').get(req.params.id);
    if (!album) return res.status(404).json({ error: 'Album not found' });

    const songs = fetchSongs(req.user?.id || null, {
        where: 's.album_id = ?',
        params: [album.id],
        order: 's.track_number IS NULL, s.track_number, s.id'
    });

    res.json({
        ...album,
        cover: album.cover_path ? `/covers/${album.cover_path}` : null,
        songs
    });
});

function serializeAlbum(album) {
    return { ...album, cover: album.cover_path ? `/covers/${album.cover_path}` : null };
}

function albumRows({ where = '', params = [], limit = null } = {}) {
    const sql = `
        SELECT a.*, COUNT(s.id) AS song_count
        FROM albums a
        LEFT JOIN songs s ON s.album_id = a.id
        ${where ? `WHERE ${where}` : ''}
        GROUP BY a.id
        ORDER BY a.title COLLATE NOCASE
        ${limit ? `LIMIT ${Number(limit)}` : ''}
    `;
    return db.prepare(sql).all(...params).map(serializeAlbum);
}

function artistRows({ where = '', params = [], limit = null } = {}) {
    const sql = `
        SELECT s.artist AS name, COUNT(*) AS song_count,
               COUNT(DISTINCT s.album_id) AS album_count, MIN(s.cover_path) AS cover_path
        FROM songs s
        WHERE TRIM(COALESCE(s.artist, '')) <> ''
        ${where ? `AND ${where}` : ''}
        GROUP BY s.artist
        ORDER BY song_count DESC, s.artist COLLATE NOCASE
        ${limit ? `LIMIT ${Number(limit)}` : ''}
    `;
    return db.prepare(sql).all(...params).map(artist => ({
        name: artist.name,
        song_count: artist.song_count,
        album_count: artist.album_count,
        cover: artist.cover_path ? `/covers/${artist.cover_path}` : null
    }));
}

app.get('/api/search', optionalAuth, (req, res) => {
    const query = String(req.query.q || '').trim().slice(0, 100);
    if (!query) return res.json([]);

    const songs = fetchSongs(req.user?.id || null, { order: 's.title COLLATE NOCASE' });
    const fuse = new Fuse(songs, {
        keys: ['title', 'artist', 'album_title'],
        threshold: 0.4,
        ignoreLocation: true
    });
    res.json(fuse.search(query).map(result => result.item).slice(0, 50));
});

app.get('/api/search/grouped', optionalAuth, (req, res) => {
    const query = String(req.query.q || '').trim().slice(0, 100);
    if (!query) return res.json({ songs: [], albums: [], artists: [] });

    const allSongs = fetchSongs(req.user?.id || null, { order: 's.title COLLATE NOCASE' });
    const fuse = new Fuse(allSongs, {
        keys: ['title', 'artist', 'album_title'],
        threshold: 0.4,
        ignoreLocation: true
    });
    const like = `%${query}%`;

    res.json({
        songs: fuse.search(query).map(result => result.item).slice(0, 20),
        albums: albumRows({ where: '(a.title LIKE ? OR a.artist LIKE ?)', params: [like, like], limit: 6 }),
        artists: artistRows({ where: 's.artist LIKE ?', params: [like], limit: 6 })
    });
});

app.get('/api/artists', (req, res) => {
    res.json(artistRows());
});

app.get('/api/artists/:name', optionalAuth, (req, res) => {
    const name = String(req.params.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Artist name is required' });

    const songs = fetchSongs(req.user?.id || null, {
        where: 's.artist = ? COLLATE NOCASE',
        params: [name],
        order: 's.title COLLATE NOCASE'
    });
    if (!songs.length) return res.status(404).json({ error: 'Artist not found' });

    const albums = albumRows({
        where: 'a.id IN (SELECT album_id FROM songs WHERE artist = ? COLLATE NOCASE AND album_id IS NOT NULL)',
        params: [name]
    });

    res.json({
        name: songs[0].artist,
        song_count: songs.length,
        album_count: albums.length,
        cover: songs.find(song => song.cover)?.cover || null,
        songs,
        albums
    });
});

/* --------------------------------------------------------------------------
   Favorites
   -------------------------------------------------------------------------- */
app.get('/api/favorites', requireAuth, (req, res) => {
    const songs = fetchSongs(req.user.id, {
        where: 'EXISTS(SELECT 1 FROM favorites fav WHERE fav.song_id = s.id AND fav.user_id = ?)',
        params: [req.user.id],
        order: 's.title COLLATE NOCASE'
    });
    res.json(songs);
});

app.post('/api/favorites/:songId', requireAuth, (req, res) => {
    const song = db.prepare('SELECT id FROM songs WHERE id = ?').get(req.params.songId);
    if (!song) return res.status(404).json({ error: 'Song not found' });

    db.prepare('INSERT OR IGNORE INTO favorites (user_id, song_id) VALUES (?, ?)')
        .run(req.user.id, song.id);
    res.status(201).json({ liked: true, song_id: song.id });
});

app.delete('/api/favorites/:songId', requireAuth, (req, res) => {
    db.prepare('DELETE FROM favorites WHERE user_id = ? AND song_id = ?')
        .run(req.user.id, req.params.songId);
    res.json({ liked: false, song_id: Number(req.params.songId) });
});

/* --------------------------------------------------------------------------
   Lyrics
   -------------------------------------------------------------------------- */
app.get('/api/songs/:id/lyrics', (req, res) => {
    const song = db.prepare('SELECT lyrics FROM songs WHERE id = ?').get(req.params.id);
    if (!song) return res.status(404).json({ error: 'Song not found' });
    res.json({ lyrics: song.lyrics || '' });
});

app.put('/api/songs/:id/lyrics', requireAuth, (req, res) => {
    const song = db.prepare('SELECT id, uploaded_by FROM songs WHERE id = ?').get(req.params.id);
    if (!song) return res.status(404).json({ error: 'Song not found' });
    if (song.uploaded_by && song.uploaded_by !== req.user.id && !req.user.is_admin) {
        return res.status(403).json({ error: 'You can only edit lyrics for your own uploads' });
    }
    if (typeof req.body?.lyrics !== 'string') {
        return res.status(400).json({ error: 'lyrics must be a string' });
    }
    if (req.body.lyrics.length > 100000) {
        return res.status(413).json({ error: 'Lyrics are too long (max 100000 characters)' });
    }

    const lyrics = req.body.lyrics.trim();
    db.prepare('UPDATE songs SET lyrics = ? WHERE id = ?').run(lyrics || null, song.id);
    res.json({ success: true, has_lyrics: Boolean(lyrics) });
});

/* --------------------------------------------------------------------------
   Listening history & profile
   -------------------------------------------------------------------------- */
app.post('/api/listen', requireAuth, (req, res) => {
    const songId = Number(req.body?.songId);
    const seconds = Math.round(Number(req.body?.seconds));
    let sessionId = String(req.body?.sessionId || '');

    if (!Number.isInteger(songId) || !Number.isFinite(seconds) || seconds < 1) {
        return res.status(400).json({ error: 'songId and a positive seconds value are required' });
    }
    if (seconds > 900) return res.status(400).json({ error: 'seconds value is too large' });
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(sessionId)) {
        sessionId = crypto.randomUUID();
    }

    const song = db.prepare('SELECT id FROM songs WHERE id = ?').get(songId);
    if (!song) return res.status(404).json({ error: 'Song not found' });

    db.prepare(`
        INSERT INTO listen_events (user_id, song_id, seconds_listened, session_id)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, session_id) DO UPDATE SET
            song_id = excluded.song_id,
            seconds_listened = COALESCE(listen_events.seconds_listened, 0) + excluded.seconds_listened,
            played_at = CURRENT_TIMESTAMP
    `).run(req.user.id, song.id, seconds, sessionId);

    res.status(201).json({ success: true });
});

app.get('/api/me', requireAuth, (req, res) => {
    const profile = buildProfile(req.user.id, { includePrivate: true });
    if (!profile) return res.status(404).json({ error: 'User not found' });
    res.json(profile);
});

app.get('/api/users', (req, res) => {
    const users = db.prepare(`
        SELECT u.id, u.username, u.bio, u.is_admin, u.created_at,
               (SELECT COUNT(*) FROM songs s WHERE s.uploaded_by = u.id) AS uploads,
               (SELECT COUNT(*) FROM playlists p WHERE p.user_id = u.id) AS playlists,
               (SELECT COUNT(*) FROM favorites f WHERE f.user_id = u.id) AS favorites,
               (SELECT COUNT(*) FROM listen_events le WHERE le.user_id = u.id) AS plays,
               (SELECT s.cover_path FROM songs s
                WHERE s.uploaded_by = u.id AND s.cover_path IS NOT NULL
                ORDER BY s.created_at DESC LIMIT 1) AS cover_path
        FROM users u
        ORDER BY uploads DESC, u.username COLLATE NOCASE
    `).all();

    res.json(users.map(user => ({
        id: user.id,
        username: user.username,
        bio: user.bio || '',
        is_admin: Boolean(user.is_admin),
        created_at: user.created_at,
        uploads: user.uploads,
        playlists: user.playlists,
        favorites: user.favorites,
        plays: user.plays,
        cover: user.cover_path ? `/covers/${user.cover_path}` : null
    })));
});

app.get('/api/users/:username', optionalAuth, (req, res) => {
    const username = String(req.params.username || '').trim();
    const user = db.prepare('SELECT id, username FROM users WHERE username = ? COLLATE NOCASE').get(username);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const own = req.user?.id === user.id;
    const profile = buildProfile(user.id, { includePrivate: own });
    const favoriteSongs = fetchSongs(own ? user.id : null, {
        where: 'EXISTS(SELECT 1 FROM favorites fav WHERE fav.song_id = s.id AND fav.user_id = ?)',
        params: [user.id],
        order: 's.title COLLATE NOCASE'
    });

    res.json({ ...profile, publicView: !own, favorite_songs: favoriteSongs });
});

app.patch('/api/me', requireAuth, (req, res) => {
    if (typeof req.body?.bio !== 'string') {
        return res.status(400).json({ error: 'bio must be a string' });
    }
    const bio = req.body.bio.trim().slice(0, 280);
    db.prepare('UPDATE users SET bio = ? WHERE id = ?').run(bio || null, req.user.id);
    res.json(buildProfile(req.user.id, { includePrivate: true }));
});

app.patch('/api/me/password', requireAuth, loginLimiter, async (req, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (!currentPassword) {
        return res.status(400).json({ error: 'currentPassword is required' });
    }
    if (newPassword.length < 8 || newPassword.length > 72) {
        return res.status(400).json({ error: 'newPassword must be 8-72 characters' });
    }

    const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const match = await bcrypt.compare(currentPassword, user.password_hash);
    if (!match) {
        return res.status(401).json({ error: 'Current password is incorrect' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 13);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, req.user.id);
    res.json({ success: true });
});

/* --------------------------------------------------------------------------
   Uploads
   -------------------------------------------------------------------------- */
function allowedCover(file) {
    return ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.mimetype);
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, file.fieldname === 'cover' ? COVERS_DIR : MUSIC_DIR);
    },
    filename: (req, file, cb) => {
        const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
        if (file.fieldname === 'cover') {
            const extension = path.extname(file.originalname || '').toLowerCase();
            cb(null, unique + (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(extension) ? extension : '.jpg'));
        } else {
            cb(null, `${unique}.mp3`);
        }
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 30 * 1024 * 1024, files: 2 },
    fileFilter: (req, file, cb) => {
        if (file.fieldname === 'song' && !['audio/mpeg', 'audio/mp3'].includes(file.mimetype)) {
            const error = new Error('Only MP3 files are allowed for the song');
            error.status = 400;
            return cb(error);
        }
        if (file.fieldname === 'cover' && !allowedCover(file)) {
            const error = new Error('Cover must be a PNG, JPEG, WebP or GIF image');
            error.status = 400;
            return cb(error);
        }
        cb(null, true);
    }
});

function resolveAlbumId(albumTitle, { artist, year, coverPath } = {}) {
    if (!albumTitle) return null;
    const trimmedTitle = albumTitle.trim();
    if (!trimmedTitle) return null;

    let album = db.prepare('SELECT id FROM albums WHERE title = ? COLLATE NOCASE').get(trimmedTitle);
    if (!album) {
        const result = db.prepare(
            'INSERT INTO albums (title, artist, release_year, cover_path) VALUES (?, ?, ?, ?)'
        ).run(trimmedTitle, artist || null, year || null, coverPath || null);
        album = { id: result.lastInsertRowid };
    }
    return album.id;
}

app.post('/api/upload', requireAuth, uploadLimiter, uploadQuota, upload.fields([
    { name: 'song', maxCount: 1 },
    { name: 'cover', maxCount: 1 }
]), async (req, res) => {
    const songFile = req.files?.song?.[0];
    const coverFile = req.files?.cover?.[0];
    const { title, artist, album_id, track_number } = req.body;

    if (!songFile) {
        return res.status(400).json({ error: 'No song file uploaded' });
    }

    let coverPath = null;
    let metadata = null;
    try {
        metadata = await parseAudioMetadata(songFile.path);
    } catch (err) {
        console.error('Metadata read failed:', err.message);
    }

    if (coverFile) {
        coverPath = coverFile.filename;
    } else if (metadata?.common.picture?.[0]) {
        coverPath = songFile.filename.replace('.mp3', '.jpg');
        fs.writeFileSync(path.join(COVERS_DIR, coverPath), metadata.common.picture[0].data);
    }

    let validAlbumId = null;
    if (album_id) {
        const album = db.prepare('SELECT id FROM albums WHERE id = ?').get(album_id);
        if (!album) {
            discardUpload(songFile, coverFile, coverPath);
            return res.status(400).json({ error: 'Album not found' });
        }
        validAlbumId = album.id;
    } else if (metadata?.common.album) {
        validAlbumId = resolveAlbumId(metadata.common.album, {
            artist: metadata.common.artist || artist,
            year: metadata.common.year || null,
            coverPath
        });
    }

    const duration = Number.isFinite(metadata?.format?.duration)
        ? Math.round(metadata.format.duration)
        : null;
    const resolvedTrackNumber = track_number || metadata?.common.track?.no || null;
    const lyrics = typeof req.body.lyrics === 'string' && req.body.lyrics.trim()
        ? req.body.lyrics.trim().slice(0, 100000)
        : null;

    const result = db.prepare(`
        INSERT INTO songs (title, artist, filename, cover_path, album_id, track_number, uploaded_by, duration, lyrics)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        String(title || metadata?.common.title || songFile.originalname).trim(),
        String(artist || metadata?.common.artist || '').trim() || null,
        songFile.filename,
        coverPath,
        validAlbumId,
        resolvedTrackNumber,
        req.user.id,
        duration,
        lyrics
    );

    res.status(201).json({
        id: result.lastInsertRowid,
        title: String(title || metadata?.common.title || songFile.originalname).trim(),
        artist: String(artist || metadata?.common.artist || '').trim() || null,
        album_id: validAlbumId,
        track_number: resolvedTrackNumber,
        duration,
        has_lyrics: Boolean(lyrics)
    });
});

app.patch('/api/songs/:id', requireAuth, (req, res) => {
    const song = db.prepare('SELECT * FROM songs WHERE id = ?').get(req.params.id);
    if (!song) return res.status(404).json({ error: 'Song not found' });
    if (song.uploaded_by !== req.user.id && !req.user.is_admin) {
        return res.status(403).json({ error: 'You can only edit your own uploads' });
    }

    const title = req.body?.title === undefined ? song.title : String(req.body.title || '').trim();
    if (!title || title.length > 200) {
        return res.status(400).json({ error: 'title must be 1-200 characters' });
    }

    const artist = req.body?.artist === undefined
        ? song.artist
        : (String(req.body.artist || '').trim().slice(0, 200) || null);

    let albumId = song.album_id;
    if (req.body?.album_id !== undefined) {
        if (req.body.album_id === null || req.body.album_id === '') {
            albumId = null;
        } else {
            const album = db.prepare('SELECT id FROM albums WHERE id = ?').get(req.body.album_id);
            if (!album) return res.status(400).json({ error: 'Album not found' });
            albumId = album.id;
        }
    }

    let trackNumber = song.track_number;
    if (req.body?.track_number !== undefined) {
        const value = Number(req.body.track_number);
        trackNumber = Number.isInteger(value) && value > 0 ? value : null;
    }

    db.prepare('UPDATE songs SET title = ?, artist = ?, album_id = ?, track_number = ? WHERE id = ?')
        .run(title, artist, albumId, trackNumber, song.id);

    res.json(fetchSong(req.user.id, song.id));
});

app.patch('/api/albums/:id', requireAuth, (req, res) => {
    if (!req.user.is_admin) return res.status(403).json({ error: 'Admin only' });

    const album = db.prepare('SELECT * FROM albums WHERE id = ?').get(req.params.id);
    if (!album) return res.status(404).json({ error: 'Album not found' });

    const title = req.body?.title === undefined ? album.title : String(req.body.title || '').trim();
    if (!title || title.length > 200) {
        return res.status(400).json({ error: 'title must be 1-200 characters' });
    }
    const artist = req.body?.artist === undefined
        ? album.artist
        : (String(req.body.artist || '').trim().slice(0, 200) || null);
    const year = req.body?.release_year === undefined
        ? album.release_year
        : (Number.isInteger(Number(req.body.release_year)) ? Number(req.body.release_year) : null);

    db.prepare('UPDATE albums SET title = ?, artist = ?, release_year = ? WHERE id = ?')
        .run(title, artist, year, album.id);
    res.json({ ...album, title, artist, release_year: year });
});

app.delete('/api/songs/:id', requireAuth, (req, res) => {
    const song = db.prepare('SELECT * FROM songs WHERE id = ?').get(req.params.id);
    if (!song) return res.status(404).json({ error: 'Song not found' });
    if (song.uploaded_by !== req.user.id && !req.user.is_admin) {
        return res.status(403).json({ error: 'You can only delete your own uploads' });
    }

    db.transaction(() => {
        db.prepare('DELETE FROM favorites WHERE song_id = ?').run(song.id);
        db.prepare('DELETE FROM listen_events WHERE song_id = ?').run(song.id);
        db.prepare('DELETE FROM playlist_songs WHERE song_id = ?').run(song.id);
        db.prepare('DELETE FROM songs WHERE id = ?').run(song.id);
    })();

    const removeFile = (filePath) => {
        try {
            if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        } catch (err) {
            console.error('Could not remove file:', filePath, err.message);
        }
    };

    removeFile(path.join(MUSIC_DIR, song.filename));
    if (song.cover_path) {
        const usedBySong = db.prepare('SELECT 1 FROM songs WHERE cover_path = ? LIMIT 1').get(song.cover_path);
        const usedByAlbum = db.prepare('SELECT 1 FROM albums WHERE cover_path = ? LIMIT 1').get(song.cover_path);
        if (!usedBySong && !usedByAlbum) removeFile(path.join(COVERS_DIR, song.cover_path));
    }

    res.json({ success: true, id: song.id });
});

/* --------------------------------------------------------------------------
   Playlists
   -------------------------------------------------------------------------- */
function playlistSongs(playlistId) {
    return db.prepare(`
        SELECT ${SONG_COLUMNS}, 0 AS is_favorite
        FROM playlist_songs ps
        JOIN songs s ON s.id = ps.song_id
        LEFT JOIN albums a ON a.id = s.album_id
        LEFT JOIN users u ON u.id = s.uploaded_by
        WHERE ps.playlist_id = ?
        ORDER BY ps.position, s.id
    `).all(playlistId).map(serializeSong);
}

function playlistWithSongs(playlist) {
    return { ...playlist, songs: playlistSongs(playlist.id) };
}

function findOwnedPlaylist(req, res) {
    const playlist = db.prepare('SELECT * FROM playlists WHERE id = ?').get(req.params.id);
    if (!playlist) {
        res.status(404).json({ error: 'Playlist not found' });
        return null;
    }
    if (playlist.user_id !== req.user.id) {
        res.status(403).json({ error: 'Not your playlist' });
        return null;
    }
    return playlist;
}

app.get('/api/playlists', requireAuth, (req, res) => {
    const playlists = db.prepare(`
        SELECT p.*, COUNT(ps.song_id) AS song_count
        FROM playlists p
        LEFT JOIN playlist_songs ps ON ps.playlist_id = p.id
        WHERE p.user_id = ?
        GROUP BY p.id
        ORDER BY p.created_at DESC
    `).all(req.user.id);

    res.json(playlists.map(playlistWithSongs));
});

app.get('/api/playlists/:id', requireAuth, (req, res) => {
    const playlist = findOwnedPlaylist(req, res);
    if (!playlist) return;
    res.json(playlistWithSongs(playlist));
});

app.post('/api/playlists', requireAuth, (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'name is required' });
    if (name.length > 60) return res.status(400).json({ error: 'name is too long' });

    let cover = null;
    if (typeof req.body?.cover === 'string' && req.body.cover.trim()) {
        const value = req.body.cover.trim();
        if (value.length > 500 || !/^https?:\/\//i.test(value)) {
            return res.status(400).json({ error: 'cover must be an http(s) URL' });
        }
        cover = value;
    }

    const result = db.prepare('INSERT INTO playlists (user_id, name, cover) VALUES (?, ?, ?)')
        .run(req.user.id, name, cover);
    res.status(201).json({
        id: result.lastInsertRowid,
        name,
        cover,
        song_count: 0,
        songs: []
    });
});

function normalizeImportText(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

function matchImportedTracks(tracks, userId) {
    const catalogue = fetchSongs(userId, { order: 's.title COLLATE NOCASE' });
    const exact = new Map();
    const byTitle = new Map();

    for (const song of catalogue) {
        const title = normalizeImportText(song.title);
        const artist = normalizeImportText(song.artist);
        const key = `${title}|${artist}`;
        if (!exact.has(key)) exact.set(key, song);
        if (!byTitle.has(title)) byTitle.set(title, song);
    }

    const fuse = new Fuse(catalogue, {
        keys: ['title', 'artist'],
        threshold: 0.28,
        ignoreLocation: true,
        includeScore: true
    });

    const matched = [];
    const missing = [];

    for (const track of tracks) {
        const title = normalizeImportText(track.title);
        const artist = normalizeImportText(track.artist);
        let song = exact.get(`${title}|${artist}`) || (!artist ? byTitle.get(title) : null);

        if (!song) {
            const result = fuse.search(`${track.title} ${track.artist || ''}`.trim())[0];
            if (result && result.score <= 0.28) {
                const candidateArtist = normalizeImportText(result.item.artist);
                const importedArtist = normalizeImportText(track.artist);
                const artistMatches = !importedArtist || !candidateArtist
                    || candidateArtist.includes(importedArtist)
                    || importedArtist.includes(candidateArtist);
                if (artistMatches) song = result.item;
            }
        }

        // Text playlists are often written as “Artist - Title”; also try that order.
        if (!song && artist) {
            song = exact.get(`${artist}|${title}`);
        }

        if (song) matched.push(song);
        else missing.push(track);
    }

    return { matched, missing };
}

app.post('/api/playlists/import', requireAuth, (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'name is required' });
    if (name.length > 60) return res.status(400).json({ error: 'name is too long' });

    const rawTracks = req.body?.tracks;
    if (!Array.isArray(rawTracks) || !rawTracks.length) {
        return res.status(400).json({ error: 'tracks are required' });
    }
    if (rawTracks.length > 500) {
        return res.status(400).json({ error: 'at most 500 tracks can be imported at once' });
    }

    const tracks = rawTracks.map((track, index) => ({
        index,
        title: String(track?.title || '').trim().slice(0, 200),
        artist: String(track?.artist || '').trim().slice(0, 200),
        album: String(track?.album || '').trim().slice(0, 200)
    })).filter(track => track.title);

    if (!tracks.length) {
        return res.status(400).json({ error: 'no valid tracks were provided' });
    }

    const { matched, missing } = matchImportedTracks(tracks, req.user.id);

    const playlistId = db.transaction(() => {
        const created = db.prepare('INSERT INTO playlists (user_id, name) VALUES (?, ?)')
            .run(req.user.id, name);
        const insert = db.prepare('INSERT OR IGNORE INTO playlist_songs (playlist_id, song_id, position) VALUES (?, ?, ?)');
        let position = 1;
        for (const song of matched) {
            const result = insert.run(created.lastInsertRowid, song.id, position);
            if (result.changes) position++;
        }
        return created.lastInsertRowid;
    })();

    const playlist = db.prepare(`
        SELECT p.*, COUNT(ps.song_id) AS song_count
        FROM playlists p
        LEFT JOIN playlist_songs ps ON ps.playlist_id = p.id
        WHERE p.id = ?
        GROUP BY p.id
    `).get(playlistId);

    res.status(201).json({
        ...playlistWithSongs(playlist),
        matched_count: new Set(matched.map(song => song.id)).size,
        missing
    });
});

app.patch('/api/playlists/:id', requireAuth, (req, res) => {
    const playlist = findOwnedPlaylist(req, res);
    if (!playlist) return;

    const name = req.body?.name === undefined ? playlist.name : String(req.body.name || '').trim();
    if (!name || name.length > 60) {
        return res.status(400).json({ error: 'name must be 1-60 characters' });
    }

    let cover = playlist.cover;
    if (req.body?.cover !== undefined) {
        const value = String(req.body.cover || '').trim();
        if (value && (value.length > 500 || !/^https?:\/\//i.test(value))) {
            return res.status(400).json({ error: 'cover must be an http(s) URL' });
        }
        cover = value || null;
    }

    db.prepare('UPDATE playlists SET name = ?, cover = ? WHERE id = ?').run(name, cover, playlist.id);
    res.json(playlistWithSongs({ ...playlist, name, cover }));
});

app.patch('/api/playlists/:id/reorder', requireAuth, (req, res) => {
    const playlist = findOwnedPlaylist(req, res);
    if (!playlist) return;

    const ids = Array.isArray(req.body?.songIds) ? req.body.songIds.map(Number) : null;
    const current = db.prepare('SELECT song_id FROM playlist_songs WHERE playlist_id = ?')
        .all(playlist.id).map(row => row.song_id);

    if (!ids || ids.length !== current.length || new Set(ids).size !== ids.length
        || ids.some(id => !current.includes(id))) {
        return res.status(400).json({ error: 'songIds must contain every playlist song exactly once' });
    }

    const update = db.prepare('UPDATE playlist_songs SET position = ? WHERE playlist_id = ? AND song_id = ?');
    db.transaction(() => {
        ids.forEach((songId, index) => update.run(index, playlist.id, songId));
    })();

    res.json(playlistWithSongs(playlist));
});

app.post('/api/playlists/:id/share', requireAuth, (req, res) => {
    const playlist = findOwnedPlaylist(req, res);
    if (!playlist) return;

    const token = playlist.share_token || crypto.randomBytes(18).toString('base64url');
    if (!playlist.share_token) {
        db.prepare('UPDATE playlists SET share_token = ? WHERE id = ?').run(token, playlist.id);
    }
    res.json({ token, url: `/index.html?share=${token}` });
});

app.delete('/api/playlists/:id/share', requireAuth, (req, res) => {
    const playlist = findOwnedPlaylist(req, res);
    if (!playlist) return;
    db.prepare('UPDATE playlists SET share_token = NULL WHERE id = ?').run(playlist.id);
    res.json({ success: true });
});

function findSharedPlaylist(token) {
    return db.prepare(`
        SELECT p.id, p.name, p.cover, p.created_at, p.user_id, u.username AS owner
        FROM playlists p
        JOIN users u ON u.id = p.user_id
        WHERE p.share_token = ?
    `).get(token);
}

app.get('/api/shared/:token', (req, res) => {
    const token = String(req.params.token || '');
    if (!/^[A-Za-z0-9_-]{10,64}$/.test(token)) {
        return res.status(404).json({ error: 'Shared playlist not found' });
    }

    const playlist = findSharedPlaylist(token);
    if (!playlist) return res.status(404).json({ error: 'Shared playlist not found' });

    const songs = playlistSongs(playlist.id);
    res.json({
        playlist: {
            id: playlist.id,
            name: playlist.name,
            cover: playlist.cover,
            owner: playlist.owner,
            created_at: playlist.created_at,
            song_count: songs.length
        },
        songs
    });
});

app.post('/api/shared/:token/copy', requireAuth, (req, res) => {
    const shared = findSharedPlaylist(String(req.params.token || ''));
    if (!shared) return res.status(404).json({ error: 'Shared playlist not found' });

    const songs = playlistSongs(shared.id);
    const result = db.prepare('INSERT INTO playlists (user_id, name, cover) VALUES (?, ?, ?)')
        .run(req.user.id, `${shared.name} (copy)`, shared.cover || null);
    const insertSong = db.prepare('INSERT INTO playlist_songs (playlist_id, song_id, position) VALUES (?, ?, ?)');
    db.transaction(() => {
        songs.forEach((song, index) => insertSong.run(result.lastInsertRowid, song.id, index));
    })();

    const playlist = db.prepare('SELECT * FROM playlists WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json(playlistWithSongs(playlist));
});

app.post('/api/playlists/:id/duplicate', requireAuth, (req, res) => {
    const playlist = findOwnedPlaylist(req, res);
    if (!playlist) return;

    const fallbackName = `${playlist.name} (copy)`.slice(0, 60);
    const requestedName = String(req.body?.name || '').trim().slice(0, 60);
    const name = requestedName || fallbackName;

    const duplicateId = db.transaction(() => {
        const created = db.prepare('INSERT INTO playlists (user_id, name, cover) VALUES (?, ?, ?)')
            .run(req.user.id, name, playlist.cover || null);
        db.prepare(`
            INSERT INTO playlist_songs (playlist_id, song_id, position)
            SELECT ?, song_id, position FROM playlist_songs WHERE playlist_id = ?
        `).run(created.lastInsertRowid, playlist.id);
        return created.lastInsertRowid;
    })();

    const duplicate = db.prepare('SELECT * FROM playlists WHERE id = ?').get(duplicateId);
    res.status(201).json(playlistWithSongs(duplicate));
});

app.delete('/api/playlists/:id', requireAuth, (req, res) => {
    const playlist = findOwnedPlaylist(req, res);
    if (!playlist) return;

    db.prepare('DELETE FROM playlists WHERE id = ?').run(playlist.id);
    res.json({ success: true });
});

app.post('/api/playlists/:id/songs', requireAuth, (req, res) => {
    const playlist = db.prepare('SELECT * FROM playlists WHERE id = ?').get(req.params.id);
    if (!playlist) return res.status(404).json({ error: 'Playlist not found' });
    if (playlist.user_id !== req.user.id) return res.status(403).json({ error: 'Not your playlist' });

    const song = db.prepare('SELECT id FROM songs WHERE id = ?').get(req.body?.songId);
    if (!song) return res.status(404).json({ error: 'Song not found' });

    const alreadyIn = db.prepare(
        'SELECT 1 FROM playlist_songs WHERE playlist_id = ? AND song_id = ?'
    ).get(playlist.id, song.id);
    if (alreadyIn) return res.status(409).json({ error: 'Song already in playlist' });

    const maxPosition = db.prepare(
        'SELECT MAX(position) AS value FROM playlist_songs WHERE playlist_id = ?'
    ).get(playlist.id).value;
    db.prepare('INSERT INTO playlist_songs (playlist_id, song_id, position) VALUES (?, ?, ?)')
        .run(playlist.id, song.id, (maxPosition ?? -1) + 1);

    res.status(201).json({ success: true });
});

app.delete('/api/playlists/:id/songs/:songId', requireAuth, (req, res) => {
    const playlist = db.prepare('SELECT * FROM playlists WHERE id = ?').get(req.params.id);
    if (!playlist) return res.status(404).json({ error: 'Playlist not found' });
    if (playlist.user_id !== req.user.id) return res.status(403).json({ error: 'Not your playlist' });

    db.prepare('DELETE FROM playlist_songs WHERE playlist_id = ? AND song_id = ?')
        .run(playlist.id, req.params.songId);
    res.json({ success: true });
});

/* --------------------------------------------------------------------------
   Health, 404 and errors
   -------------------------------------------------------------------------- */
app.get('/api/health', (req, res) => {
    try {
        db.prepare('SELECT 1').get();
        res.json({ ok: true, database: 'ok', uptime: Math.round(process.uptime()) });
    } catch (err) {
        res.status(503).json({ ok: false, database: 'error' });
    }
});

app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
});

app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);

    if (err instanceof multer.MulterError) {
        const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        return res.status(status).json({
            error: err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 30 MB)' : err.message
        });
    }

    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Internal server error' : err.message });
});

const server = app.listen(PORT, HOST, () => {
    console.log(`AuraMusica running at http://${HOST}:${PORT} (db: ${databasePath()})`);
});

function shutdown(signal) {
    console.log(`${signal} received, shutting down.`);
    server.close(() => {
        try { db.close(); } catch { /* already closed */ }
        process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
