/* ==========================================================================
   AuraMusica v2.1 – gyűjtemény oldalak, megosztás, dal szerkesztés, Wrapped
   ========================================================================== */

let collectionState = null;
let editSongTarget = null;
let albumsCache = null;

function collectionBack() {
    const target = collectionState?.backPage || 'home-page';
    navigateToPage(target);
    if (target === 'playlist-page') loadPlaylistsData();
}

function collectionAction(key, handler, { primary = false, danger = false } = {}) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `collection-action${primary ? ' primary' : ''}${danger ? ' danger' : ''}`;
    button.dataset.i18n = key;
    button.textContent = t(key);
    button.addEventListener('click', handler);
    return button;
}

function playCollection(songs) {
    if (!songs?.length) {
        showToast(t('toast.playlistEmpty'));
        return;
    }
    navigateToPage('player-page');
    playTrack(songs[0], songs);
    showToast(t('toast.playing', { title: songs[0].title }));
}

function playCollectionRadio(songs) {
    if (!songs?.length) {
        showToast(t('toast.playlistEmpty'));
        return;
    }
    const shuffled = [...songs].sort(() => Math.random() - 0.5);
    navigateToPage('player-page');
    playTrack(shuffled[0], shuffled);
    showToast(t('toast.radioStarted'));
}

function renderCollectionSongs(songs) {
    const container = document.getElementById('collection-songs');
    if (!container) return;

    if (!songs.length) {
        showProfileEmpty(container, 'collection.empty');
        return;
    }

    const editable = Boolean(collectionState?.editable);
    container.replaceChildren(...songs.map((song, index) => {
        const row = document.createElement('div');
        row.className = 'song-item collection-song';
        row.tabIndex = 0;
        row.setAttribute('role', 'button');

        const left = document.createElement('div');
        left.className = 'song-item-left';
        const cover = document.createElement('img');
        cover.className = 'song-cover';
        cover.src = coverUrl(song);
        cover.alt = '';
        cover.loading = 'lazy';
        const details = document.createElement('div');
        details.className = 'song-details';
        const name = document.createElement('span');
        name.className = 'song-name';
        name.textContent = song.title || '';
        const artist = document.createElement('span');
        artist.className = `song-artist${song.artist ? ' artist-link' : ''}`;
        artist.textContent = song.artist || '';
        if (song.artist) {
            artist.dataset.artist = song.artist;
            artist.tabIndex = 0;
            artist.setAttribute('role', 'link');
        }
        details.append(name, artist);
        left.append(cover, details);

        const right = document.createElement('div');
        right.className = 'song-item-right';
        const duration = document.createElement('span');
        duration.className = 'song-duration';
        duration.dataset.id = song.id;
        duration.textContent = durationLabel(song.duration);
        right.append(duration);

        row.append(left, right);

        if (editable) {
            const controls = document.createElement('div');
            controls.className = 'collection-song-controls';
            const addControl = (labelKey, text, handler, disabled = false) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'profile-icon-btn';
                button.title = t(labelKey);
                button.setAttribute('aria-label', `${t(labelKey)}: ${song.title}`);
                button.textContent = text;
                button.disabled = disabled;
                button.addEventListener('click', event => {
                    event.stopPropagation();
                    handler();
                });
                controls.append(button);
            };
            addControl('action.moveUp', '↑', () => movePlaylistSong(index, -1), index === 0);
            addControl('action.moveDown', '↓', () => movePlaylistSong(index, 1), index === songs.length - 1);
            addControl('playlist.removeSong', '×', () => removePlaylistSong(index));
            row.append(controls);
        }

        const play = () => {
            navigateToPage('player-page');
            playTrack(song, songs);
            showToast(t('toast.playing', { title: song.title }));
        };
        row.addEventListener('click', play);
        row.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                play();
            }
        });
        row.addEventListener('contextmenu', event => showContextMenu(event, song));
        return row;
    }));

    songs.forEach(async song => {
        if (song.duration) return;
        const value = await getAudioDuration(song.url);
        song.duration = value;
        const element = container.querySelector(`.song-duration[data-id="${song.id}"]`);
        if (element) element.textContent = value;
    });
}

function renderCollection() {
    const data = collectionState;
    if (!data) return;

    const cover = document.getElementById('collection-cover');
    const kind = document.getElementById('collection-kind');
    const title = document.getElementById('collection-title');
    const meta = document.getElementById('collection-meta');
    const actions = document.getElementById('collection-actions');
    const albums = document.getElementById('collection-albums');

    if (cover) cover.src = data.cover || DEFAULT_COVER;
    if (kind) kind.textContent = t(data.kindKey);
    if (title) title.textContent = data.title || '';
    if (meta) meta.textContent = data.meta || '';

    if (actions) {
        actions.replaceChildren(...data.actions.map(action =>
            collectionAction(action.key, action.handler, action)
        ));
    }

    renderCollectionSongs(data.songs || []);

    if (albums) {
        albums.hidden = !(data.albums && data.albums.length);
        if (data.albums?.length) {
            renderGrid(data.albums, 'collection-albums', album => openAlbum(album.id));
        } else {
            albums.innerHTML = '';
        }
    }

    navigateToPage('collection-page');
}

async function openAlbum(id) {
    const album = await api.getAlbum(id);
    if (!album) {
        showToast(t('toast.loadFailed'));
        return;
    }

    if (localStorage.getItem('token') && !state.me) {
        try { state.me = await api.getMe(); } catch { /* vendég nézet */ }
    }

    const actions = [{
        key: 'action.playAll',
        primary: true,
        handler: () => playCollection(album.songs || [])
    }];
    if (album.artist) {
        actions.push({ key: 'collection.artist', handler: () => openArtist(album.artist) });
    }
    if (state.me?.user?.is_admin) {
        actions.push({ key: 'album.edit', handler: () => openAlbumEdit(album) });
    }

    const metaParts = [album.artist, album.release_year, t('playlist.songs', { count: (album.songs || []).length })]
        .filter(Boolean);

    collectionState = {
        mode: 'album',
        backPage: 'home-page',
        kindKey: 'collection.album',
        title: album.title,
        meta: metaParts.join(' · '),
        cover: album.cover,
        songs: album.songs || [],
        albums: [],
        actions,
        editable: false
    };
    renderCollection();
}

async function openArtist(name) {
    const artist = await api.getArtist(name);
    if (!artist) {
        showToast(t('toast.loadFailed'));
        return;
    }

    collectionState = {
        mode: 'artist',
        backPage: 'home-page',
        kindKey: 'collection.artist',
        title: artist.name,
        meta: `${t('playlist.songs', { count: artist.song_count })} · ${t('collection.albumsCount', { count: artist.album_count })}`,
        cover: artist.cover,
        songs: artist.songs || [],
        albums: artist.albums || [],
        actions: [
            { key: 'action.playAll', primary: true, handler: () => playCollection(artist.songs || []) },
            { key: 'collection.radio', handler: () => playCollectionRadio(artist.songs || []) }
        ],
        editable: false
    };
    renderCollection();
}

async function openPlaylist(id) {
    if (!localStorage.getItem('token')) {
        navigateToAuth();
        return;
    }

    const playlist = await api.getPlaylist(id);
    if (!playlist) {
        showToast(t('toast.loadFailed'));
        return;
    }

    const actions = [
        { key: 'action.playAll', primary: true, handler: () => playCollection(playlist.songs || []) },
        { key: 'playlist.share', handler: () => sharePlaylist(playlist.id) },
        { key: 'playlist.rename', handler: () => renamePlaylist(playlist.id) },
        { key: 'playlist.duplicate', handler: () => duplicatePlaylist(playlist.id) }
    ];
    if (playlist.share_token) {
        actions.push({ key: 'playlist.stopSharing', handler: () => stopSharingPlaylist(playlist.id) });
    }
    actions.push({ key: 'playlist.delete', danger: true, handler: () => deletePlaylistFromCollection(playlist.id) });

    collectionState = {
        mode: 'playlist',
        backPage: 'playlist-page',
        kindKey: 'collection.playlist',
        title: playlist.name,
        meta: t('playlist.songs', { count: (playlist.songs || []).length }),
        cover: playlist.cover,
        songs: playlist.songs || [],
        albums: [],
        actions,
        editable: true,
        id: playlist.id,
        shareToken: playlist.share_token || null
    };
    renderCollection();
}

async function openShared(token) {
    const data = await api.getShared(token);
    if (!data) {
        showToast(t('shared.notFound'));
        return;
    }

    collectionState = {
        mode: 'shared',
        backPage: 'home-page',
        kindKey: 'collection.shared',
        title: data.playlist.name,
        meta: `${data.playlist.owner} · ${t('playlist.songs', { count: data.playlist.song_count })}`,
        cover: data.playlist.cover,
        songs: data.songs || [],
        albums: [],
        actions: [
            { key: 'action.playAll', primary: true, handler: () => playCollection(data.songs || []) },
            { key: 'shared.copy', handler: () => copySharedPlaylist(token) }
        ],
        editable: false
    };
    renderCollection();
}

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        try {
            const area = document.createElement('textarea');
            area.value = text;
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.append(area);
            area.select();
            const ok = document.execCommand('copy');
            area.remove();
            return ok;
        } catch {
            return false;
        }
    }
}

async function sharePlaylist(id) {
    const result = await api.sharePlaylist(id);
    if (!result?.token) {
        showToast(t('share.failed'));
        return;
    }
    const url = `${location.origin}/index.html?share=${result.token}`;
    if (collectionState?.mode === 'playlist') collectionState.shareToken = result.token;
    const copied = await copyText(url);
    if (copied) {
        showToast(t('share.copied'));
    } else {
        window.prompt(t('share.copyPrompt'), url);
    }
}

async function stopSharingPlaylist(id) {
    if (!window.confirm(t('playlist.stopSharingConfirm'))) return;
    const result = await api.unsharePlaylist(id);
    if (!result) {
        showToast(t('share.failed'));
        return;
    }
    showToast(t('playlist.sharingStopped'));
    openPlaylist(id);
}

async function duplicatePlaylist(id) {
    const currentName = collectionState?.title || '';
    const name = t('playlist.duplicateName', { name: currentName }).slice(0, 60);
    const result = await api.duplicatePlaylist(id, name);
    if (!result) {
        showToast(t('toast.playlistDuplicateFailed'));
        return;
    }
    await loadPlaylistsData();
    showToast(t('toast.playlistDuplicated', { name: result.name }));
    openPlaylist(result.id);
}

async function renamePlaylist(id) {
    const current = collectionState?.title || '';
    const name = window.prompt(t('playlist.renamePrompt'), current)?.trim();
    if (!name || name === current) return;

    const result = await api.updatePlaylist(id, { name });
    if (!result) {
        showToast(t('toast.playlistCreateFailed'));
        return;
    }
    collectionState.title = result.name;
    collectionState.cover = result.cover;
    renderCollection();
    loadPlaylistsData();
    showToast(t('playlist.renamed'));
}

async function deletePlaylistFromCollection(id) {
    if (!window.confirm(t('playlist.deleteConfirm'))) return;
    const name = collectionState?.title || '';
    const result = await api.deletePlaylist(id);
    if (!result) {
        showToast(t('toast.playlistDeleteFailed'));
        return;
    }
    collectionState = null;
    navigateToPage('playlist-page');
    loadPlaylistsData();
    showToast(t('toast.playlistDeleted', { name }));
}

async function removePlaylistSong(index) {
    const song = collectionState?.songs?.[index];
    if (!song || !collectionState?.id) return;
    if (!window.confirm(t('playlist.removeConfirm', { title: song.title }))) return;

    const result = await api.removeSongFromPlaylist(collectionState.id, song.id);
    if (!result) {
        showToast(t('toast.loadFailed'));
        return;
    }
    collectionState.songs.splice(index, 1);
    collectionState.meta = t('playlist.songs', { count: collectionState.songs.length });
    renderCollection();
    loadPlaylistsData();
}

async function movePlaylistSong(index, delta) {
    if (!collectionState?.editable) return;
    const target = index + delta;
    const songs = collectionState.songs;
    if (target < 0 || target >= songs.length) return;

    [songs[index], songs[target]] = [songs[target], songs[index]];
    renderCollectionSongs(songs);

    const result = await api.reorderPlaylist(collectionState.id, songs.map(song => song.id));
    if (!result) {
        showToast(t('toast.reorderFailed'));
        openPlaylist(collectionState.id);
    }
}

async function copySharedPlaylist(token) {
    if (!localStorage.getItem('token')) {
        navigateToAuth();
        return;
    }
    const result = await api.copyShared(token);
    if (!result) {
        showToast(t('share.copyFailed'));
        return;
    }
    showToast(t('share.copiedToLibrary'));
    openPlaylist(result.id);
}

/* --------------------------------------------------------------------------
   Album szerkesztése (admin)
   -------------------------------------------------------------------------- */

let albumEditTarget = null;

function openAlbumEdit(album) {
    if (!album) return;
    albumEditTarget = album;
    document.getElementById('edit-album-title').value = album.title || '';
    document.getElementById('edit-album-artist').value = album.artist || '';
    document.getElementById('edit-album-year').value = album.release_year || '';
    document.getElementById('album-edit-modal')?.classList.add('active');
}

function closeAlbumEdit() {
    document.getElementById('album-edit-modal')?.classList.remove('active');
    albumEditTarget = null;
}

async function saveAlbumEdit() {
    if (!albumEditTarget) return;
    const title = document.getElementById('edit-album-title').value.trim();
    const artist = document.getElementById('edit-album-artist').value.trim();
    const year = Number(document.getElementById('edit-album-year').value);
    if (!title) {
        showToast(t('album.titleRequired'));
        return;
    }

    const result = await api.updateAlbum(albumEditTarget.id, {
        title,
        artist,
        release_year: Number.isInteger(year) && year > 0 ? year : null
    });
    if (!result) {
        showToast(t('album.saveFailed'));
        return;
    }

    closeAlbumEdit();
    showToast(t('album.saved'));
    openAlbum(result.id);
}

/* --------------------------------------------------------------------------
   Jelszó módosítása
   -------------------------------------------------------------------------- */

function openPasswordModal() {
    ['current-password', 'new-password', 'confirm-password'].forEach(id => {
        const input = document.getElementById(id);
        if (input) input.value = '';
    });
    document.getElementById('password-modal')?.classList.add('active');
    document.getElementById('current-password')?.focus();
}

function closePasswordModal() {
    document.getElementById('password-modal')?.classList.remove('active');
}

async function savePasswordChange() {
    const currentPassword = document.getElementById('current-password').value;
    const newPassword = document.getElementById('new-password').value;
    const confirmation = document.getElementById('confirm-password').value;

    if (newPassword.length < 8) {
        showToast(t('password.tooShort'));
        return;
    }
    if (newPassword !== confirmation) {
        showToast(t('password.mismatch'));
        return;
    }

    const result = await api.changePassword(currentPassword, newPassword);
    if (!result) {
        showToast(t('password.failed'));
        return;
    }

    closePasswordModal();
    showToast(t('password.changed'));
}

async function copyProfileLink() {
    const username = currentProfile?.user?.username;
    if (!username) return;
    const url = `${location.origin}/index.html?u=${encodeURIComponent(username)}`;
    const copied = await copyText(url);
    if (copied) showToast(t('profile.linkCopied'));
    else window.prompt(t('profile.linkPrompt'), url);
}

/* --------------------------------------------------------------------------
   Dal szerkesztése
   -------------------------------------------------------------------------- */

async function openSongEdit(song) {
    if (!song) return;
    editSongTarget = song;

    const title = document.getElementById('edit-song-title');
    const artist = document.getElementById('edit-song-artist');
    const album = document.getElementById('edit-song-album');
    if (!title || !artist || !album) return;

    title.value = song.title || '';
    artist.value = song.artist || '';

    if (albumsCache === null) {
        albumsCache = await api.getAlbums() || [];
    }
    album.replaceChildren(new Option(t('song.noAlbum'), ''));
    albumsCache.forEach(item => album.append(new Option(item.title, String(item.id))));
    album.value = song.album_id ? String(song.album_id) : '';

    document.getElementById('song-edit-modal')?.classList.add('active');
}

function closeSongEdit() {
    document.getElementById('song-edit-modal')?.classList.remove('active');
    editSongTarget = null;
}

async function saveSongEdit() {
    if (!editSongTarget) return;
    const title = document.getElementById('edit-song-title').value.trim();
    const artist = document.getElementById('edit-song-artist').value.trim();
    const albumId = document.getElementById('edit-song-album').value;
    if (!title) {
        showToast(t('song.titleRequired'));
        return;
    }

    const result = await api.updateSong(editSongTarget.id, {
        title,
        artist,
        album_id: albumId ? Number(albumId) : null
    });
    if (!result) {
        showToast(t('song.saveFailed'));
        return;
    }

    showToast(t('song.saved'));
    if (collectionState?.songs) {
        const index = collectionState.songs.findIndex(song => song.id === result.id);
        if (index !== -1) collectionState.songs[index] = { ...collectionState.songs[index], ...result };
        renderCollection();
    }
    closeSongEdit();
    loadHomePageData();
    if (document.getElementById('profile-page')?.classList.contains('active')) {
        loadProfile();
    }
}

/* --------------------------------------------------------------------------
   Wrapped / recap kártya
   -------------------------------------------------------------------------- */

function fitCanvasText(ctx, text, x, y, maxWidth, size, weight = '700') {
    let current = size;
    do {
        ctx.font = `${weight} ${current}px "Segoe UI", system-ui, sans-serif`;
        if (ctx.measureText(text).width <= maxWidth) break;
        current -= 4;
    } while (current > 18);
    ctx.fillText(text, x, y);
}

function downloadRecap() {
    const profile = currentProfile;
    if (!profile) return;

    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1080;
    const ctx = canvas.getContext('2d');

    const gradient = ctx.createLinearGradient(0, 0, 1080, 1080);
    gradient.addColorStop(0, '#060913');
    gradient.addColorStop(0.55, '#0b1730');
    gradient.addColorStop(1, '#111f3a');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1080, 1080);

    const glow = ctx.createRadialGradient(860, 180, 20, 860, 180, 520);
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 1080, 1080);

    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 28px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('AURA MUSICA', 80, 110);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '800 76px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(t('recap.title'), 80, 205);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 34px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`@${profile.user.username}`, 80, 258);

    const minutes = profile.stats.minutes_listened ?? Math.round((profile.stats.seconds_listened || 0) / 60);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 170px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(String(minutes), 80, 475);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 34px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(t('recap.minutes'), 86, 520);

    const cards = [
        { value: profile.stats.plays, label: t('recap.plays') },
        { value: profile.stats.streak, label: t('recap.streak') },
        { value: profile.stats.uploads, label: t('recap.uploads') }
    ];
    cards.forEach((card, index) => {
        const x = 80 + index * 310;
        ctx.fillStyle = 'rgba(148, 163, 184, 0.12)';
        ctx.beginPath();
        ctx.roundRect(x, 590, 280, 140, 22);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.font = '800 58px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(String(card.value), x + 28, 660);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 24px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(card.label, x + 28, 700);
    });

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 24px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(t('recap.topArtist'), 80, 815);
    ctx.fillStyle = '#f8fafc';
    fitCanvasText(ctx, profile.top_artists?.[0]?.artist || t('recap.none'), 80, 870, 920, 44);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 24px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(t('recap.topSong'), 80, 935);
    ctx.fillStyle = '#f8fafc';
    fitCanvasText(ctx, profile.top_songs?.[0]?.title || t('recap.none'), 80, 990, 920, 44);

    ctx.fillStyle = '#64748b';
    ctx.font = '500 22px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(t('recap.footer'), 80, 1042);

    canvas.toBlob(blob => {
        if (!blob) return;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `auramusica-${profile.user.username}.png`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    }, 'image/png');
}

/* --------------------------------------------------------------------------
   Inicializálás
   -------------------------------------------------------------------------- */

function setupAlbumEditModal() {
    document.getElementById('close-album-edit')?.addEventListener('click', closeAlbumEdit);
    document.getElementById('cancel-album-edit')?.addEventListener('click', closeAlbumEdit);
    document.getElementById('save-album-edit')?.addEventListener('click', saveAlbumEdit);
    document.getElementById('album-edit-modal')?.addEventListener('click', event => {
        if (event.target.id === 'album-edit-modal') closeAlbumEdit();
    });
}

function setupPasswordModal() {
    document.getElementById('close-password-modal')?.addEventListener('click', closePasswordModal);
    document.getElementById('cancel-password')?.addEventListener('click', closePasswordModal);
    document.getElementById('save-password')?.addEventListener('click', savePasswordChange);
    document.getElementById('password-modal')?.addEventListener('click', event => {
        if (event.target.id === 'password-modal') closePasswordModal();
    });
}

function setupSongEditModal() {
    document.getElementById('close-song-edit')?.addEventListener('click', closeSongEdit);
    document.getElementById('cancel-song-edit')?.addEventListener('click', closeSongEdit);
    document.getElementById('save-song-edit')?.addEventListener('click', saveSongEdit);
    document.getElementById('song-edit-modal')?.addEventListener('click', event => {
        if (event.target.id === 'song-edit-modal') closeSongEdit();
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            closeSongEdit();
            closeAlbumEdit();
            closePasswordModal();
        }
    });
}

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('collection-back')?.addEventListener('click', collectionBack);
    document.getElementById('download-recap-btn')?.addEventListener('click', downloadRecap);
    document.getElementById('copy-profile-link-btn')?.addEventListener('click', copyProfileLink);
    document.getElementById('change-password-btn')?.addEventListener('click', openPasswordModal);
    setupSongEditModal();
    setupAlbumEditModal();
    setupPasswordModal();

    if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('/sw.js').catch(() => {});
        });
    }

    const params = new URLSearchParams(location.search);
    if (params.get('share')) {
        openShared(params.get('share'));
    } else if (params.get('u')) {
        navigateToPage('profile-page');
        loadProfile();
    }
});

document.addEventListener('musik:languagechange', () => {
    if (collectionState && document.getElementById('collection-page')?.classList.contains('active')) {
        renderCollection();
    }
});

window.addEventListener('popstate', () => {
    const params = new URLSearchParams(location.search);
    if (params.get('share')) openShared(params.get('share'));
    else if (params.get('u')) {
        navigateToPage('profile-page');
        loadProfile();
    }
});

window.openAlbum = openAlbum;
window.openArtist = openArtist;
window.openPlaylist = openPlaylist;
window.openShared = openShared;
window.openSongEdit = openSongEdit;
window.copySharedPlaylist = copySharedPlaylist;
window.downloadRecap = downloadRecap;
