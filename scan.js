const fs = require('fs');
const path = require('path');
const { openDatabase, migrate, ROOT } = require('./backend/db');

const db = openDatabase();
migrate(db);

const musicDir = path.join(ROOT, 'music');
const coversDir = path.join(ROOT, 'covers');
if (!fs.existsSync(coversDir)) fs.mkdirSync(coversDir, { recursive: true });

// Finds an existing album by title, or creates one. Existing albums are kept.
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
        console.log(`  Created new album: "${trimmedTitle}"`);
    }
    return album.id;
}

async function scan() {
    // music-metadata is ESM-only, so it is loaded lazily instead of via require().
    const mm = await import('music-metadata');
    const filesOnDisk = fs.readdirSync(musicDir).filter(file => file.toLowerCase().endsWith('.mp3'));
    const existing = db.prepare('SELECT filename FROM songs').all().map(song => song.filename);
    const newFiles = filesOnDisk.filter(file => !existing.includes(file));

    if (newFiles.length) {
        console.log(`Found ${newFiles.length} new file(s):`, newFiles);
        const insert = db.prepare(`
            INSERT INTO songs (title, artist, filename, cover_path, album_id, track_number, duration)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `);

        for (const filename of newFiles) {
            const filepath = path.join(musicDir, filename);
            let title = filename.replace(/\.mp3$/i, '');
            let artist = null;
            let coverPath = null;
            let albumId = null;
            let trackNumber = null;
            let duration = null;

            try {
                const metadata = await mm.parseFile(filepath);
                title = metadata.common.title || title;
                artist = metadata.common.artist || null;
                trackNumber = metadata.common.track?.no || null;
                duration = Number.isFinite(metadata.format.duration) ? Math.round(metadata.format.duration) : null;

                const picture = metadata.common.picture?.[0];
                if (picture) {
                    coverPath = filename.replace(/\.mp3$/i, '.jpg');
                    fs.writeFileSync(path.join(coversDir, coverPath), picture.data);
                }

                if (metadata.common.album) {
                    albumId = resolveAlbumId(metadata.common.album, {
                        artist,
                        year: metadata.common.year || null,
                        coverPath
                    });
                }
            } catch (err) {
                console.error(`Metadata read failed for ${filename}:`, err.message);
            }

            insert.run(title, artist, filename, coverPath, albumId, trackNumber, duration);
            console.log(`Added: ${title} — ${artist || 'Unknown artist'}`);
        }
    } else {
        console.log('No new files found.');
    }

    // Fill durations for older rows whose audio file is still on disk.
    const missingDuration = db.prepare(
        'SELECT id, filename FROM songs WHERE duration IS NULL'
    ).all();
    let updated = 0;
    for (const song of missingDuration) {
        const filepath = path.join(musicDir, song.filename);
        if (!fs.existsSync(filepath)) continue;
        try {
            const metadata = await mm.parseFile(filepath);
            if (Number.isFinite(metadata.format.duration)) {
                db.prepare('UPDATE songs SET duration = ? WHERE id = ?')
                    .run(Math.round(metadata.format.duration), song.id);
                updated++;
            }
        } catch { /* skip unreadable files */ }
    }
    if (updated) console.log(`Updated duration for ${updated} song(s).`);

    console.log('Scan complete.');
}

scan()
    .catch(err => {
        console.error(err);
        process.exitCode = 1;
    })
    .finally(() => db.close());
