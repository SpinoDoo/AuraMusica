const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auramusica-test-'));
const port = 4300 + Math.floor(Math.random() * 500);
const baseUrl = `http://127.0.0.1:${port}`;

let child;
let aliceToken;
let bobToken;
let songId;
let songId2;
let playlistId;
let shareToken;

async function api(pathname, { method = 'GET', token, body, form } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
    }

    const response = await fetch(`${baseUrl}${pathname}`, { method, headers, body: payload });
    let data = null;
    try { data = await response.json(); } catch { /* empty body */ }
    return { status: response.status, data };
}

before(async () => {
    child = spawn(process.execPath, ['server.js'], {
        cwd: ROOT,
        env: {
            ...process.env,
            PORT: String(port),
            HOST: '127.0.0.1',
            DB_PATH: path.join(tempDir, 'test.db'),
            JWT_KEY: 'test-secret-key-with-enough-characters'
        },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stdout.on('data', () => {});
    child.stderr.on('data', chunk => process.stderr.write(chunk));

    for (let attempt = 0; attempt < 80; attempt++) {
        try {
            const response = await fetch(`${baseUrl}/api/health`);
            if (response.ok) return;
        } catch { /* not ready yet */ }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('Test server did not start');
});

after(async () => {
    if (child) {
        child.kill();
        await new Promise(resolve => {
            const timer = setTimeout(resolve, 2000);
            child.once('exit', () => { clearTimeout(timer); resolve(); });
        });
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
});

test('AuraMusica v2 API', async (t) => {
    await t.test('health endpoint responds', async () => {
        const { status, data } = await api('/api/health');
        assert.equal(status, 200);
        assert.equal(data.ok, true);
    });

    await t.test('first registered user becomes admin', async () => {
        const { status, data } = await api('/api/register', {
            method: 'POST',
            body: { username: 'alice', email: 'alice@example.com', password: 'password123' }
        });
        assert.equal(status, 201);
        assert.equal(data.is_admin, true);
    });

    await t.test('registration validation rejects weak input', async () => {
        const { status } = await api('/api/register', {
            method: 'POST',
            body: { username: 'x', email: 'nope', password: '123' }
        });
        assert.equal(status, 400);
    });

    await t.test('login and private profile', async () => {
        const login = await api('/api/login', {
            method: 'POST',
            body: { username: 'alice', password: 'password123' }
        });
        assert.equal(login.status, 200);
        aliceToken = login.data.token;
        assert.ok(aliceToken);

        const unauthorized = await api('/api/me');
        assert.equal(unauthorized.status, 401);

        const me = await api('/api/me', { token: aliceToken });
        assert.equal(me.status, 200);
        assert.equal(me.data.user.username, 'alice');
        assert.equal(me.data.user.email, 'alice@example.com');
        assert.equal(me.data.stats.plays, 0);
    });

    await t.test('upload stores duration and lyrics', async () => {
        const form = new FormData();
        form.append('song', new File([Buffer.from('not-a-real-mp3')], 'demo.mp3', { type: 'audio/mpeg' }));
        form.append('title', 'Demo track');
        form.append('artist', 'Tester');
        form.append('lyrics', '[00:01.00]First line');

        const { status, data } = await api('/api/upload', {
            method: 'POST',
            token: aliceToken,
            form
        });
        assert.equal(status, 201);
        assert.equal(data.title, 'Demo track');
        assert.equal(data.has_lyrics, true);
        songId = data.id;
    });

    await t.test('a second upload is available for playlist tests', async () => {
        const form = new FormData();
        form.append('song', new File([Buffer.from('second-fake-mp3')], 'demo2.mp3', { type: 'audio/mpeg' }));
        form.append('title', 'Second track');
        form.append('artist', 'Tester');

        const { status, data } = await api('/api/upload', {
            method: 'POST',
            token: aliceToken,
            form
        });
        assert.equal(status, 201);
        songId2 = data.id;
    });

    await t.test('songs can be edited by their uploader', async () => {
        const { status, data } = await api(`/api/songs/${songId2}`, {
            method: 'PATCH',
            token: aliceToken,
            body: { title: 'Edited track', artist: 'Edited artist' }
        });
        assert.equal(status, 200);
        assert.equal(data.title, 'Edited track');
        assert.equal(data.artist, 'Edited artist');
    });

    await t.test('artists and grouped search include albums and artists', async () => {
        const artist = await api('/api/artists/Tester');
        assert.equal(artist.status, 200);
        assert.ok(artist.data.songs.length >= 1);

        const grouped = await api('/api/search/grouped?q=Tester');
        assert.equal(grouped.status, 200);
        assert.ok(Array.isArray(grouped.data.songs));
        assert.ok(Array.isArray(grouped.data.albums));
        assert.ok(Array.isArray(grouped.data.artists));
        assert.ok(grouped.data.songs.some(song => song.id === songId));

        const list = await api('/api/artists');
        assert.equal(list.status, 200);
        assert.ok(list.data.some(item => item.name === 'Tester'));
    });

    await t.test('song list exposes favorite and lyric flags', async () => {
        const { status, data } = await api('/api/songs', { token: aliceToken });
        assert.equal(status, 200);
        const song = data.find(item => item.id === songId);
        assert.ok(song);
        assert.equal(song.has_lyrics, true);
        assert.equal(song.is_favorite, false);
        assert.equal(song.url, `/music/${song.filename}`);
    });

    await t.test('favorites can be added, listed and removed', async () => {
        const add = await api(`/api/favorites/${songId}`, { method: 'POST', token: aliceToken });
        assert.equal(add.status, 201);
        assert.equal(add.data.liked, true);

        const list = await api('/api/favorites', { token: aliceToken });
        assert.equal(list.status, 200);
        assert.equal(list.data.length, 1);

        const songs = await api('/api/songs', { token: aliceToken });
        assert.equal(songs.data.find(item => item.id === songId).is_favorite, true);

        const remove = await api(`/api/favorites/${songId}`, { method: 'DELETE', token: aliceToken });
        assert.equal(remove.status, 200);
        assert.equal(remove.data.liked, false);
    });

    await t.test('lyrics can be read and updated', async () => {
        const initial = await api(`/api/songs/${songId}/lyrics`);
        assert.equal(initial.status, 200);
        assert.equal(initial.data.lyrics, '[00:01.00]First line');

        const update = await api(`/api/songs/${songId}/lyrics`, {
            method: 'PUT',
            token: aliceToken,
            body: { lyrics: '[00:02.00]Replaced line' }
        });
        assert.equal(update.status, 200);
        assert.equal(update.data.has_lyrics, true);

        const updated = await api(`/api/songs/${songId}/lyrics`);
        assert.equal(updated.data.lyrics, '[00:02.00]Replaced line');
    });

    await t.test('listening sessions accumulate seconds and count once', async () => {
        const first = await api('/api/listen', {
            method: 'POST',
            token: aliceToken,
            body: { songId, seconds: 10, sessionId: 'session-test-1234' }
        });
        assert.equal(first.status, 201);

        const second = await api('/api/listen', {
            method: 'POST',
            token: aliceToken,
            body: { songId, seconds: 5, sessionId: 'session-test-1234' }
        });
        assert.equal(second.status, 201);

        const me = await api('/api/me', { token: aliceToken });
        assert.equal(me.data.stats.seconds_listened, 15);
        assert.equal(me.data.stats.plays, 1);
        assert.equal(me.data.stats.streak, 1);
        assert.equal(me.data.daily.at(-1).seconds, 15);
        assert.equal(me.data.recent_listens.length, 1);
        assert.equal(me.data.top_songs[0].id, songId);
        assert.equal(me.data.uploaded_songs.length, 2);
    });

    await t.test('profile bio can be updated', async () => {
        const { status, data } = await api('/api/me', {
            method: 'PATCH',
            token: aliceToken,
            body: { bio: '  Music lover  ' }
        });
        assert.equal(status, 200);
        assert.equal(data.user.bio, 'Music lover');
    });

    await t.test('public profile hides email and flags the view', async () => {
        const directory = await api('/api/users');
        assert.equal(directory.status, 200);
        assert.ok(Array.isArray(directory.data));
        const aliceSummary = directory.data.find(user => user.username === 'alice');
        assert.ok(aliceSummary);
        assert.equal(aliceSummary.email, undefined);
        assert.equal(typeof aliceSummary.uploads, 'number');

        const publicView = await api('/api/users/alice');
        assert.equal(publicView.status, 200);
        assert.equal(publicView.data.publicView, true);
        assert.equal(publicView.data.user.email, undefined);
        assert.ok(Array.isArray(publicView.data.favorite_songs));

        const ownView = await api('/api/users/alice', { token: aliceToken });
        assert.equal(ownView.status, 200);
        assert.equal(ownView.data.publicView, false);
        assert.equal(ownView.data.user.email, 'alice@example.com');
    });

    await t.test('playlist detail, rename, reorder and sharing work', async () => {
        const created = await api('/api/playlists', {
            method: 'POST',
            token: aliceToken,
            body: { name: 'Road trip', cover: 'https://example.com/cover.jpg' }
        });
        assert.equal(created.status, 201);
        assert.equal(created.data.cover, 'https://example.com/cover.jpg');
        playlistId = created.data.id;

        await api(`/api/playlists/${playlistId}/songs`, {
            method: 'POST', token: aliceToken, body: { songId }
        });
        await api(`/api/playlists/${playlistId}/songs`, {
            method: 'POST', token: aliceToken, body: { songId: songId2 }
        });

        const detail = await api(`/api/playlists/${playlistId}`, { token: aliceToken });
        assert.equal(detail.status, 200);
        assert.equal(detail.data.songs.length, 2);
        assert.equal(detail.data.songs[0].uploader, 'alice');

        const reordered = await api(`/api/playlists/${playlistId}/reorder`, {
            method: 'PATCH',
            token: aliceToken,
            body: { songIds: [songId2, songId] }
        });
        assert.equal(reordered.status, 200);
        assert.deepEqual(reordered.data.songs.map(song => song.id), [songId2, songId]);

        const duplicated = await api(`/api/playlists/${playlistId}/duplicate`, {
            method: 'POST',
            token: aliceToken,
            body: { name: 'Road trip copy' }
        });
        assert.equal(duplicated.status, 201);
        assert.notEqual(duplicated.data.id, playlistId);
        assert.equal(duplicated.data.name, 'Road trip copy');
        assert.deepEqual(duplicated.data.songs.map(song => song.id), [songId2, songId]);

        const renamed = await api(`/api/playlists/${playlistId}`, {
            method: 'PATCH',
            token: aliceToken,
            body: { name: 'Renamed trip', cover: 'https://example.com/new.jpg' }
        });
        assert.equal(renamed.status, 200);
        assert.equal(renamed.data.name, 'Renamed trip');
        assert.equal(renamed.data.cover, 'https://example.com/new.jpg');

        const shared = await api(`/api/playlists/${playlistId}/share`, {
            method: 'POST', token: aliceToken
        });
        assert.equal(shared.status, 200);
        shareToken = shared.data.token;
        assert.ok(shareToken);

        const publicView = await api(`/api/shared/${shareToken}`);
        assert.equal(publicView.status, 200);
        assert.equal(publicView.data.playlist.name, 'Renamed trip');
        assert.equal(publicView.data.playlist.owner, 'alice');
        assert.deepEqual(publicView.data.songs.map(song => song.id), [songId2, songId]);
    });

    await t.test('playlist metadata import matches the library and reports missing tracks', async () => {
        const imported = await api('/api/playlists/import', {
            method: 'POST',
            token: aliceToken,
            body: {
                name: 'Imported mix',
                tracks: [
                    { title: 'Demo track', artist: 'Tester' },
                    { title: 'edited track', artist: 'edited artist' },
                    { title: 'Not in library', artist: 'Nobody' }
                ]
            }
        });

        assert.equal(imported.status, 201);
        assert.equal(imported.data.name, 'Imported mix');
        assert.equal(imported.data.matched_count, 2);
        assert.deepEqual(imported.data.songs.map(song => song.id).sort(), [songId, songId2].sort());
        assert.equal(imported.data.missing.length, 1);
        assert.equal(imported.data.missing[0].title, 'Not in library');

        const unauthenticated = await api('/api/playlists/import', {
            method: 'POST',
            body: { name: 'No auth', tracks: [{ title: 'Demo track' }] }
        });
        assert.equal(unauthenticated.status, 401);
    });

    await t.test('second user cannot delete another user upload', async () => {
        const register = await api('/api/register', {
            method: 'POST',
            body: { username: 'bob', email: 'bob@example.com', password: 'password123' }
        });
        assert.equal(register.status, 201);
        assert.equal(register.data.is_admin, false);

        const login = await api('/api/login', {
            method: 'POST',
            body: { username: 'bob', password: 'password123' }
        });
        bobToken = login.data.token;

        const forbidden = await api(`/api/songs/${songId}`, { method: 'DELETE', token: bobToken });
        assert.equal(forbidden.status, 403);

        const lyricsForbidden = await api(`/api/songs/${songId}/lyrics`, {
            method: 'PUT',
            token: bobToken,
            body: { lyrics: '[00:01.00]Bob was here' }
        });
        assert.equal(lyricsForbidden.status, 403);

        // Reusing another user's session id must not merge their stats.
        const listen = await api('/api/listen', {
            method: 'POST',
            token: bobToken,
            body: { songId, seconds: 7, sessionId: 'session-test-1234' }
        });
        assert.equal(listen.status, 201);

        const bobProfile = await api('/api/me', { token: bobToken });
        assert.equal(bobProfile.data.stats.seconds_listened, 7);
        assert.equal(bobProfile.data.stats.plays, 1);

        const copied = await api(`/api/shared/${shareToken}/copy`, {
            method: 'POST', token: bobToken
        });
        assert.equal(copied.status, 201);
        assert.equal(copied.data.songs.length, 2);
        assert.match(copied.data.name, /copy/i);

        const bobPlaylists = await api('/api/playlists', { token: bobToken });
        assert.equal(bobPlaylists.data.length, 1);

        const aliceProfile = await api('/api/me', { token: aliceToken });
        assert.equal(aliceProfile.data.stats.seconds_listened, 15);
        assert.equal(aliceProfile.data.stats.plays, 1);
    });

    await t.test('password change verifies the current password', async () => {
        const wrong = await api('/api/me/password', {
            method: 'PATCH',
            token: bobToken,
            body: { currentPassword: 'wrong-password', newPassword: 'newpassword123' }
        });
        assert.equal(wrong.status, 401);

        const changed = await api('/api/me/password', {
            method: 'PATCH',
            token: bobToken,
            body: { currentPassword: 'password123', newPassword: 'newpassword123' }
        });
        assert.equal(changed.status, 200);

        const oldLogin = await api('/api/login', {
            method: 'POST',
            body: { username: 'bob', password: 'password123' }
        });
        assert.equal(oldLogin.status, 401);

        const newLogin = await api('/api/login', {
            method: 'POST',
            body: { username: 'bob', password: 'newpassword123' }
        });
        assert.equal(newLogin.status, 200);
        bobToken = newLogin.data.token;
    });

    await t.test('owner can delete the uploads', async () => {
        const removed = await api(`/api/songs/${songId}`, { method: 'DELETE', token: aliceToken });
        assert.equal(removed.status, 200);
        const removedSecond = await api(`/api/songs/${songId2}`, { method: 'DELETE', token: aliceToken });
        assert.equal(removedSecond.status, 200);

        const songs = await api('/api/songs');
        assert.equal(songs.data.some(item => item.id === songId), false);
        assert.equal(songs.data.some(item => item.id === songId2), false);

        const me = await api('/api/me', { token: aliceToken });
        assert.equal(me.data.stats.uploads, 0);
        assert.equal(me.data.recent_listens.length, 0);
    });
});
