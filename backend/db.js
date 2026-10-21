const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..');

function databasePath() {
    if (process.env.DB_PATH) return path.resolve(process.env.DB_PATH);
    return path.join(ROOT, 'music.db');
}

function openDatabase() {
    const file = databasePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const db = new Database(file);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    return db;
}

function addColumn(db, table, column, definition) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!columns.some(c => c.name === column)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
}

const MIGRATIONS = [
    {
        name: '001-baseline',
        up(db) {
            db.exec(`
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT UNIQUE NOT NULL,
                    email TEXT UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS albums (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    artist TEXT,
                    cover_path TEXT,
                    release_year INTEGER,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS songs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    artist TEXT,
                    filename TEXT NOT NULL,
                    cover_path TEXT,
                    album_id INTEGER,
                    track_number INTEGER,
                    uploaded_by INTEGER,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE SET NULL,
                    FOREIGN KEY (uploaded_by) REFERENCES users(id)
                );

                CREATE TABLE IF NOT EXISTS playlists (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (user_id) REFERENCES users(id)
                );

                CREATE TABLE IF NOT EXISTS playlist_songs (
                    playlist_id INTEGER NOT NULL,
                    song_id INTEGER NOT NULL,
                    position INTEGER NOT NULL,
                    PRIMARY KEY (playlist_id, song_id),
                    FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
                    FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS listen_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    song_id INTEGER NOT NULL,
                    played_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    seconds_listened INTEGER,
                    FOREIGN KEY (user_id) REFERENCES users(id),
                    FOREIGN KEY (song_id) REFERENCES songs(id)
                );

                CREATE INDEX IF NOT EXISTS idx_songs_album ON songs(album_id);
                CREATE INDEX IF NOT EXISTS idx_songs_uploader ON songs(uploaded_by);
                CREATE INDEX IF NOT EXISTS idx_playlist_songs_playlist ON playlist_songs(playlist_id);
                CREATE INDEX IF NOT EXISTS idx_listen_user_date ON listen_events(user_id, played_at);
                CREATE INDEX IF NOT EXISTS idx_listen_song ON listen_events(song_id);
            `);
        }
    },
    {
        name: '002-v2-profile-favorites-lyrics',
        up(db) {
            addColumn(db, 'songs', 'lyrics', 'TEXT');
            addColumn(db, 'songs', 'duration', 'REAL');
            addColumn(db, 'playlists', 'cover', 'TEXT');
            addColumn(db, 'users', 'bio', 'TEXT');
            addColumn(db, 'users', 'is_admin', 'INTEGER NOT NULL DEFAULT 0');
            addColumn(db, 'listen_events', 'session_id', 'TEXT');

            db.exec(`
                CREATE TABLE IF NOT EXISTS favorites (
                    user_id INTEGER NOT NULL,
                    song_id INTEGER NOT NULL,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (user_id, song_id),
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                    FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_favorites_user ON favorites(user_id);
                CREATE UNIQUE INDEX IF NOT EXISTS idx_listen_user_session ON listen_events(user_id, session_id);
            `);

            // v1 stored likes in an auto-created playlist called "Favorites".
            // Copy those likes into the real favorites table and drop the pseudo-playlist.
            const legacy = db.prepare("SELECT id FROM playlists WHERE name = 'Favorites'").all();
            if (legacy.length) {
                const copy = db.prepare(`
                    INSERT OR IGNORE INTO favorites (user_id, song_id)
                    SELECT p.user_id, ps.song_id
                    FROM playlists p
                    JOIN playlist_songs ps ON ps.playlist_id = p.id
                    WHERE p.id = ?
                `);
                const remove = db.prepare('DELETE FROM playlists WHERE id = ?');
                for (const playlist of legacy) {
                    copy.run(playlist.id);
                    remove.run(playlist.id);
                }
            }

            // The first account becomes the moderator/admin for the v2 catalogue.
            const hasAdmin = db.prepare('SELECT 1 FROM users WHERE is_admin = 1 LIMIT 1').get();
            if (!hasAdmin) {
                db.prepare('UPDATE users SET is_admin = 1 WHERE id = (SELECT MIN(id) FROM users)').run();
            }
        }
    },
    {
        name: '003-scope-listen-sessions-per-user',
        up(db) {
            db.exec('DROP INDEX IF EXISTS idx_listen_session');
            db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_listen_user_session ON listen_events(user_id, session_id)');
        }
    },
    {
        name: '004-playlist-sharing',
        up(db) {
            addColumn(db, 'playlists', 'share_token', 'TEXT');
            db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_playlists_share ON playlists(share_token)');
        }
    }
];

function migrate(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
            name TEXT PRIMARY KEY,
            applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    `);

    const applied = new Set(db.prepare('SELECT name FROM schema_migrations').all().map(row => row.name));
    const record = db.prepare('INSERT INTO schema_migrations (name) VALUES (?)');

    for (const migration of MIGRATIONS) {
        if (applied.has(migration.name)) continue;
        const run = db.transaction(() => {
            migration.up(db);
            record.run(migration.name);
        });
        run();
        console.log(`Applied migration: ${migration.name}`);
    }

    return db;
}

module.exports = { openDatabase, migrate, databasePath, ROOT };
