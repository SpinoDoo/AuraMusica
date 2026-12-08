const API_BASE_URL = "/api";

/* ==========================================================================
   API KOMMUNIKÁCIÓ
   ========================================================================== */
async function apiRequest(endpoint, { method = "GET", body } = {}) {
    const headers = {};
    const token = localStorage.getItem("token");
    if (token) headers.Authorization = `Bearer ${token}`;

    let payload;
    if (body instanceof FormData) {
        payload = body;
    } else if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        payload = JSON.stringify(body);
    }

    const res = await fetch(`${API_BASE_URL}${endpoint}`, { method, headers, body: payload });
    if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
            const data = await res.json();
            if (data?.error) message = data.error;
        } catch { /* nincs JSON törzs */ }
        const error = new Error(message);
        error.status = res.status;
        throw error;
    }
    if (res.status === 204) return null;
    return res.json();
}

async function apiSafe(...args) {
    try {
        return await apiRequest(...args);
    } catch (error) {
        console.warn(`API ${args[0]}: ${error.status || ''} ${error.message}`);
        return null;
    }
}

function uploadSongWithProgress(formData, onProgress) {
    return new Promise(resolve => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${API_BASE_URL}/upload`);
        const token = localStorage.getItem('token');
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        xhr.upload.onprogress = event => {
            if (event.lengthComputable && onProgress) onProgress(event.loaded / event.total);
        };
        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                try { resolve(JSON.parse(xhr.responseText)); } catch { resolve(null); }
            } else {
                console.warn(`Upload failed: HTTP ${xhr.status} ${xhr.responseText}`);
                resolve(null);
            }
        };
        xhr.onerror = () => resolve(null);
        xhr.send(formData);
    });
}

const api = {
    getRecents: () => apiSafe("/songs"),
    getSongs: () => apiSafe("/songs"),
    getAlbums: () => apiSafe("/albums"),
    getAlbum: (id) => apiSafe(`/albums/${id}`),
    getArtists: () => apiSafe("/artists"),
    getArtist: (name) => apiSafe(`/artists/${encodeURIComponent(name)}`),
    search: (query) => apiSafe(`/search?q=${encodeURIComponent(query)}`),
    searchGrouped: (query) => apiSafe(`/search/grouped?q=${encodeURIComponent(query)}`),
    getPlaylists: () => apiSafe("/playlists"),
    getPlaylist: (id) => apiSafe(`/playlists/${id}`),
    createPlaylist: (name, cover) => apiSafe("/playlists", { method: "POST", body: { name, cover } }),
    importPlaylist: (name, tracks) => apiSafe("/playlists/import", { method: "POST", body: { name, tracks } }),
    updatePlaylist: (id, body) => apiSafe(`/playlists/${id}`, { method: "PATCH", body }),
    reorderPlaylist: (id, songIds) => apiSafe(`/playlists/${id}/reorder`, { method: "PATCH", body: { songIds } }),
    duplicatePlaylist: (id, name) => apiSafe(`/playlists/${id}/duplicate`, { method: "POST", body: { name } }),
    sharePlaylist: (id) => apiSafe(`/playlists/${id}/share`, { method: "POST" }),
    unsharePlaylist: (id) => apiSafe(`/playlists/${id}/share`, { method: "DELETE" }),
    getShared: (token) => apiSafe(`/shared/${encodeURIComponent(token)}`),
    copyShared: (token) => apiSafe(`/shared/${encodeURIComponent(token)}/copy`, { method: "POST" }),
    deletePlaylist: (id) => apiSafe(`/playlists/${id}`, { method: "DELETE" }),
    addSongToPlaylist: (playlistId, songId) => apiSafe(`/playlists/${playlistId}/songs`, { method: "POST", body: { songId } }),
    removeSongFromPlaylist: (playlistId, songId) => apiSafe(`/playlists/${playlistId}/songs/${songId}`, { method: "DELETE" }),
    uploadSong: (formData, onProgress) => uploadSongWithProgress(formData, onProgress),
    getFavorites: () => apiSafe("/favorites"),
    addFavorite: (id) => apiSafe(`/favorites/${id}`, { method: "POST" }),
    removeFavorite: (id) => apiSafe(`/favorites/${id}`, { method: "DELETE" }),
    getLyrics: (id) => apiSafe(`/songs/${id}/lyrics`),
    saveLyrics: (id, lyrics) => apiSafe(`/songs/${id}/lyrics`, { method: "PUT", body: { lyrics } }),
    trackListen: (payload) => apiSafe("/listen", { method: "POST", body: payload }),
    updateSong: (id, body) => apiSafe(`/songs/${id}`, { method: "PATCH", body }),
    deleteSong: (id) => apiSafe(`/songs/${id}`, { method: "DELETE" }),
    getMe: () => apiRequest("/me"),
    getHomeProfile: () => apiSafe("/me"),
    getUsers: () => apiSafe("/users"),
    getPublicProfile: (username) => apiSafe(`/users/${encodeURIComponent(username)}`),
    updateBio: (bio) => apiSafe("/me", { method: "PATCH", body: { bio } }),
    updateAlbum: (id, body) => apiSafe(`/albums/${id}`, { method: "PATCH", body }),
    changePassword: (currentPassword, newPassword) =>
        apiSafe("/me/password", { method: "PATCH", body: { currentPassword, newPassword } })
};

/* ==========================================================================
   ÁLLAPOT & DOM ELEMEK
   ========================================================================== */
const state = {
    currentTrack: null,
    isPlaying: false,
    queue: [],
    originalQueue: [], 
    currentIndex: 0,
    isShuffle: false,
    repeatMode: 'off',
    lyrics: [],
    activeLyricIndex: -1,
    crossfadeMs: 2500,
    isTransitioning: false,
    normalizeAudio: true,
    mobileQueueSwipe: true,
    playbackRate: 1,
    favoriteIds: new Set(),
    favoriteSongs: [],
    me: null
};

let userPlaylists = [];
let selectedContextSong = null;
let draggedQueueIndex = null;
let homeSongs = [];
let homeAlbums = [];
let homeArtists = [];
let homeRecent = [];
let homeUsers = [];

const audio = document.getElementById("audio-player");
const progressBar = document.getElementById("progress-bar");
const currentTimeEl = document.getElementById("current-time");
const totalDurationEl = document.getElementById("total-duration");
const playBtn = document.getElementById("btn-play");
const playIcon = document.getElementById("play-icon");

const DEFAULT_COVER = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#1e293b"/><text x="60" y="76" font-size="52" text-anchor="middle" fill="#38bdf8" font-family="sans-serif">♪</text></svg>'
);

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
}

function durationLabel(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return formatTime(value);
    if (typeof value === 'string' && /^\d+$/.test(value)) return formatTime(Number(value));
    if (typeof value === 'string' && value.includes(':')) return value;
    return '--:--';
}

function coverUrl(item) {
    return item?.cover || DEFAULT_COVER;
}

function renderEmpty(containerId, key) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = `<div class="empty-state">${escapeHtml(t(key))}</div>`;
}

/* ==========================================================================
   ZENE HOSSZ LERENDEZÉS ÉS UTILITY-K
   ========================================================================== */
function formatTime(sec) {
    if (isNaN(sec) || sec === null || sec === undefined) return "--:--";
    const mins = Math.floor(sec / 60);
    const secs = Math.floor(sec % 60);
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

// Segédfunkció az audio fájl tényleges hosszának lekéréséhez, ha nincs eltárolva
function getAudioDuration(url) {
    return new Promise((resolve) => {
        if (!url) return resolve("--:--");
        const tempAudio = new Audio();
        tempAudio.src = url;
        tempAudio.addEventListener('loadedmetadata', () => {
            resolve(formatTime(tempAudio.duration));
        });
        tempAudio.addEventListener('error', () => {
            resolve("--:--");
        });
    });
}

/* ==========================================================================
   ALAP ZENELEJÁTSZÁSI MECHANIKÁK
   ========================================================================== */
function setTrackSource(track) {
    const src = track.url || "";
    audio.crossOrigin = src && isSameOrigin(src) ? 'anonymous' : null;
    audio.src = src;
}

function fadeAudioVolume(from, to, duration = state.crossfadeMs) {
    return new Promise(resolve => {
        const start = performance.now();
        const tick = now => {
            const ratio = Math.min(1, (now - start) / duration);
            audio.volume = from + (to - from) * ratio;
            if (ratio < 1) requestAnimationFrame(tick);
            else resolve();
        };
        requestAnimationFrame(tick);
    });
}

async function playTrack(track, queue = [], options = {}) {
    const requestedVolume = parseFloat(document.getElementById("volume-bar")?.value ?? audio.volume ?? 0.5);
    const shouldFade = options.crossfade !== false && state.currentTrack && state.isPlaying && !state.isTransitioning;
    state.isTransitioning = true;

    if (shouldFade) {
        await fadeAudioVolume(audio.volume, 0, state.crossfadeMs * 0.45);
    }

    state.currentTrack = track;
    startListenSession(track);
    
    if (queue.length > 0) {
        state.queue = [...queue];
        state.originalQueue = [...queue];
    }

    if (state.queue.length > 0) {
        const foundIdx = state.queue.findIndex(s => s.id === track.id || (s.title === track.title && s.artist === track.artist));
        if (foundIdx !== -1) state.currentIndex = foundIdx;
    }

    setTrackSource(track);
    audio.volume = shouldFade ? 0 : requestedVolume;
    audio.play()?.catch(err => { if (err.name !== 'AbortError') showToast(t('toast.playFailed')); });
    state.isPlaying = true;

    updatePlayerUI(track);
    renderQueue();
    updateLikeButtonUI();
    loadLyricsForTrack(track);

    if (shouldFade) await fadeAudioVolume(0, requestedVolume, state.crossfadeMs * 0.55);
    state.isTransitioning = false;
}

function playNextTrack() {
    if (!state.queue || state.queue.length === 0) return;

    if (state.repeatMode === 'one') {
        audio.currentTime = 0;
        audio.play();
        return;
    }

    if (state.currentIndex < state.queue.length - 1) {
        state.currentIndex++;
    } else if (state.repeatMode === 'all') {
        state.currentIndex = 0;
    } else {
        return;
    }
    
    playTrack(state.queue[state.currentIndex]);
}

function playPrevTrack() {
    if (!state.queue || state.queue.length === 0) return;
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }

    if (state.currentIndex > 0) {
        state.currentIndex--;
    } else {
        state.currentIndex = state.queue.length - 1;
    }
    playTrack(state.queue[state.currentIndex]);
}

async function playAlbum(album) {
    const fullAlbum = await api.getAlbum(album.id);

    if (!fullAlbum || !fullAlbum.songs || fullAlbum.songs.length === 0) {
        showToast(t('toast.albumEmpty'));
        return;
    }

    navigateToPage("player-page");
    playTrack(fullAlbum.songs[0], fullAlbum.songs);
    showToast(t('toast.playingAlbum', { title: fullAlbum.title }));
}

function toggleShuffle() {
    state.isShuffle = !state.isShuffle;
    const shuffleBtn = document.getElementById("btn-shuffle");
    if (shuffleBtn) shuffleBtn.classList.toggle("active", state.isShuffle);

    if (state.isShuffle) {
        if (state.queue.length > 1) {
            const currentSong = state.queue[state.currentIndex];
            let restSongs = state.queue.filter((_, idx) => idx !== state.currentIndex);
            
            for (let i = restSongs.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [restSongs[i], restSongs[j]] = [restSongs[j], restSongs[i]];
            }

            state.queue = [currentSong, ...restSongs];
            state.currentIndex = 0;
        }
        showToast(t('toast.shuffleOn'));
    } else {
        if (state.originalQueue.length > 0) {
            const currentSong = state.queue[state.currentIndex];
            state.queue = [...state.originalQueue];
            const origIdx = state.queue.findIndex(s => s.id === currentSong.id || (s.title === currentSong.title && s.artist === currentSong.artist));
            state.currentIndex = origIdx !== -1 ? origIdx : 0;
        }
        showToast(t('toast.shuffleOff'));
    }
    renderQueue();
}

/* ==========================================================================
   UI RENDERELES & QUEUE DRAG-AND-DROP MOZGATÁS
   ========================================================================== */
function updatePlayerUI(track) {
    document.dispatchEvent(new CustomEvent('trackchange', { detail: track }));
    document.querySelector('.now-playing-btn').hidden = false;
    setPlain(document.getElementById("mini-title"), track.title);
    setPlain(document.getElementById("mini-artist"), track.artist);
    document.getElementById("mini-cover").src = coverUrl(track);

    setPlain(document.getElementById("player-title"), track.title);
    const playerArtist = document.getElementById("player-artist");
    setPlain(playerArtist, track.artist || "");
    playerArtist.classList.toggle("artist-link", Boolean(track.artist));
    playerArtist.tabIndex = track.artist ? 0 : -1;
    playerArtist.setAttribute('role', track.artist ? 'link' : 'presentation');
    if (track.artist) playerArtist.dataset.artist = track.artist;
    else delete playerArtist.dataset.artist;

    const playerAlbum = document.getElementById("player-album");
    setPlain(playerAlbum, track.album || "");
    const albumLinked = Boolean(track.album && track.album_id);
    playerAlbum.classList.toggle("artist-link", albumLinked);
    playerAlbum.tabIndex = albumLinked ? 0 : -1;
    playerAlbum.setAttribute('role', albumLinked ? 'link' : 'presentation');
    if (albumLinked) playerAlbum.dataset.albumId = String(track.album_id);
    else delete playerAlbum.dataset.albumId;
    document.getElementById("player-cover").src = coverUrl(track);

    playIcon.innerHTML = `<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>`;
}

function renderGrid(items, containerId, onClick, { contextMenu = true, linkArtist = false } = {}) {
    const container = document.getElementById(containerId);
    if(!container) return;
    
    container.innerHTML = items.map((item, index) => {
        const artistText = item.artist || t('common.album');
        const subtitle = item.artist
            ? (linkArtist
                ? `<span class="card-artist artist-link" data-artist="${escapeHtml(item.artist)}" role="link" tabindex="0">${escapeHtml(item.artist)}</span>`
                : escapeHtml(item.artist))
            : escapeHtml(artistText);
        return `
        <div class="card" data-index="${index}">
            <img class="card-cover" src="${escapeHtml(coverUrl(item))}" alt="">
            <div class="card-title">${escapeHtml(item.title || item.name || '')}</div>
            <div class="card-subtitle"${item.artist ? '' : ' data-i18n="common.album"'}>${subtitle}</div>
        </div>
    `;
    }).join("");

    if (onClick) {
        container.querySelectorAll(".card").forEach((card, idx) => {
            card.addEventListener("click", () => onClick(items[idx]));
            if (contextMenu) {
                card.addEventListener("contextmenu", (e) => {
                    if(items[idx].title) showContextMenu(e, items[idx]);
                });
            }
        });
    }
}

function renderSongList(songs, containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    container.innerHTML = songs.map((song, index) => `
        <div class="song-item" data-index="${index}">
            <div class="song-item-left">
                <img class="song-cover" src="${escapeHtml(coverUrl(song))}" alt="">
                <div class="song-details">
                    <span class="song-name">${escapeHtml(song.title)}</span>
                    <span class="song-artist${song.artist ? ' artist-link' : ''}"${song.artist ? ` data-artist="${escapeHtml(song.artist)}" role="link" tabindex="0"` : ''}>${escapeHtml(song.artist || '')}</span>
                </div>
            </div>
            <div class="song-item-right">
                <span class="song-duration" data-id="${song.id}">${durationLabel(song.duration)}</span>
            </div>
        </div>
    `).join("");

    // Hossz lekérése dinamikusan, ha a feltöltés óta nincs eltárolva
    songs.forEach(async (song) => {
        if (!song.duration) {
            const dur = await getAudioDuration(song.url);
            song.duration = dur;
            const el = container.querySelector(`.song-duration[data-id="${song.id}"]`);
            if (el) el.innerText = dur;
        }
    });

    container.querySelectorAll(".song-item").forEach((item, idx) => {
        item.addEventListener("click", () => {
            navigateToPage("player-page");
            playTrack(songs[idx], songs);
            showToast(t('toast.playing', { title: songs[idx].title }));
        });
        item.addEventListener("contextmenu", (e) => showContextMenu(e, songs[idx]));
    });
}

/* QUEUE RENDERELES ÉS DRAG & DROP MOZGATÁS KIJELÖLÉSSEL */
function renderQueue() {
    const queueContainer = document.getElementById("queue-container");
    if (!queueContainer) return;

    if (!state.queue || state.queue.length === 0) {
        queueContainer.innerHTML = `<div data-i18n="queue.empty" style="color:#aaa; text-align:center; padding:20px;">${t('queue.empty')}</div>`;
        return;
    }

    queueContainer.innerHTML = state.queue.map((song, idx) => `
        <div class="queue-item ${idx === state.currentIndex ? 'active' : ''}" data-index="${idx}" draggable="true" tabindex="0">
            <div class="queue-item-left">
                <span class="queue-grip" aria-hidden="true">⠿</span>
                <img class="queue-cover" src="${escapeHtml(coverUrl(song))}" alt="" draggable="false">
                <div class="song-details">
                    <span class="song-name">${escapeHtml(song.title)}</span>
                    <span class="song-artist${song.artist ? ' artist-link' : ''}"${song.artist ? ` data-artist="${escapeHtml(song.artist)}" role="link" tabindex="0"` : ''}>${escapeHtml(song.artist || '')}</span>
                </div>
            </div>
            <div class="queue-item-right">
                <span class="queue-duration" data-index="${idx}">${durationLabel(song.duration)}</span>
            </div>
        </div>
    `).join("");

    // Valós időtartam dinamikus betöltése a queue elemeinek
    state.queue.forEach(async (song, idx) => {
        if (!song.duration) {
            const dur = await getAudioDuration(song.url);
            song.duration = dur;
            const el = queueContainer.querySelector(`.queue-duration[data-index="${idx}"]`);
            if (el) el.innerText = dur;
        }
    });

    const items = queueContainer.querySelectorAll(".queue-item");
    items.forEach(item => {
        item.addEventListener('keydown', event => {
            if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
            event.preventDefault();
            const from = Number(item.dataset.index);
            const to = Math.max(0, Math.min(state.queue.length - 1, from + (event.key === 'ArrowUp' ? -1 : 1)));
            moveQueueItem(from, to);
            queueContainer.querySelector(`[data-index="${to}"]`)?.focus();
        });
        item.addEventListener("click", () => {
            const idx = parseInt(item.getAttribute("data-index"));
            state.currentIndex = idx;
            playTrack(state.queue[idx]);
            document.dispatchEvent(new CustomEvent('mobile-queue-close'));
        });

        item.addEventListener("contextmenu", (e) => {
            const idx = parseInt(item.getAttribute("data-index"));
            showContextMenu(e, state.queue[idx]);
        });

        // Drag and Drop események kijelöléssel
        item.addEventListener("dragstart", (e) => {
            draggedQueueIndex = parseInt(item.getAttribute("data-index"));
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData('text/plain', String(draggedQueueIndex));
            item.classList.add("dragging");
            queueContainer.classList.add('is-dragging');
        });

        item.addEventListener("dragend", () => {
            item.classList.remove("dragging");
            clearQueueHighlights();
            queueContainer.classList.remove('is-dragging');
            draggedQueueIndex = null;
        });

        item.addEventListener("dragover", (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";

            const targetIndex = parseInt(item.getAttribute("data-index"));
            clearQueueHighlights();

            // Felette és alatta lévő kártyák kijelölése
            if (draggedQueueIndex !== null && targetIndex !== draggedQueueIndex) {
                const rect = item.getBoundingClientRect();
                const offset = e.clientY - rect.top;

                if (offset < rect.height / 2) {
                    item.classList.add("drag-over-above");
                } else {
                    item.classList.add("drag-over-below");
                }
            }
        });

        item.addEventListener("dragleave", (e) => {
            if (!item.contains(e.relatedTarget)) clearQueueHighlights();
        });

        item.addEventListener("drop", (e) => {
            e.preventDefault();
            clearQueueHighlights();
            let targetIndex = parseInt(item.getAttribute("data-index"));

            const rect = item.getBoundingClientRect();
            const offset = e.clientY - rect.top;
            targetIndex = queueDropIndex(draggedQueueIndex, targetIndex, offset > rect.height / 2);

            if (draggedQueueIndex !== null && draggedQueueIndex !== targetIndex) {
                moveQueueItem(draggedQueueIndex, targetIndex);
            }
            draggedQueueIndex = null;
            queueContainer.classList.remove('is-dragging');
            item.classList.remove('dragging');
        });
    });
}

function clearQueueHighlights() {
    document.querySelectorAll(".queue-item").forEach(el => {
        el.classList.remove("drag-over-above", "drag-over-below");
    });
}

function queueDropIndex(fromIndex, targetIndex, after) {
    const insertionIndex = targetIndex + (after ? 1 : 0);
    return insertionIndex - (fromIndex < insertionIndex ? 1 : 0);
}

function moveQueueItem(fromIndex, toIndex) {
    if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)
        || fromIndex < 0 || toIndex < 0 || fromIndex >= state.queue.length
        || toIndex >= state.queue.length || fromIndex === toIndex) return;
    const previousRows = [...document.querySelectorAll('.queue-item')];
    const previousTops = previousRows.map(row => row.getBoundingClientRect().top);
    const order = previousRows.map((_, index) => index);
    order.splice(toIndex, 0, order.splice(fromIndex, 1)[0]);
    const movedTrack = state.queue.splice(fromIndex, 1)[0];
    state.queue.splice(toIndex, 0, movedTrack);

    if (state.currentIndex === fromIndex) {
        state.currentIndex = toIndex;
    } else if (fromIndex < state.currentIndex && toIndex >= state.currentIndex) {
        state.currentIndex--;
    } else if (fromIndex > state.currentIndex && toIndex <= state.currentIndex) {
        state.currentIndex++;
    }

    renderQueue();
    const rows = document.querySelectorAll('.queue-item');
    if (designAnimationsEnabled()) {
        rows.forEach((row, index) => {
            const distance = previousTops[order[index]] - row.getBoundingClientRect().top;
            row.animate([{ transform: `translateY(${distance}px)` }, { transform: 'translateY(0)' }], {
                duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'
            });
        });
    }
    rows[toIndex]?.classList.add('queue-moved');
    showToast(t('toast.orderUpdated'));
}

async function loadHomePageData() {
    const token = localStorage.getItem("token");
    const [songs, albums, artists, users, profile] = await Promise.all([
        api.getSongs(),
        api.getAlbums(),
        api.getArtists(),
        api.getUsers(),
        token ? api.getHomeProfile() : Promise.resolve(null)
    ]);

    homeSongs = songs || [];
    homeAlbums = albums || [];
    homeArtists = artists || [];
    homeUsers = users || [];
    homeRecent = profile?.recent_listens?.length ? profile.recent_listens : homeSongs;

    renderHomeHero(profile);
    renderQuickPicks(buildHomeQuickPicks(profile), "home-quick-grid");

    if (songs === null) {
        renderEmpty("recents-grid", "error.load");
        showToast(t('error.load'));
    } else if (!homeRecent.length) {
        renderEmpty("recents-grid", "home.empty");
    } else {
        renderGrid(homeRecent.slice(0, 14), "recents-grid", (item) => {
            navigateToPage("player-page");
            playTrack(item, homeRecent);
        }, { linkArtist: true });
    }

    if (albums === null) {
        renderEmpty("albums-grid", "error.load");
    } else if (!albums.length) {
        renderEmpty("albums-grid", "home.emptyAlbums");
    } else {
        renderGrid(albums.slice(0, 14), "albums-grid", (album) => openAlbum(album.id), { contextMenu: false, linkArtist: true });
    }

    if (artists === null) {
        renderEmpty("home-artists", "error.load");
    } else if (!artists.length) {
        renderEmpty("home-artists", "home.emptyArtists");
    } else {
        renderGrid(artists.slice(0, 14).map(artist => ({
            title: artist.name,
            artist: t('home.artistSongCount', { count: artist.song_count }),
            cover: artist.cover,
            name: artist.name
        })), "home-artists", (artist) => openArtist(artist.name), { contextMenu: false });
    }

    renderHomePlaylists(profile);
    renderHomeCommunity(homeUsers);
    setupHomeFilters();
}

function renderHomeCommunity(users) {
    const container = document.getElementById('home-community');
    if (!container) return;

    const ownName = localStorage.getItem('username')?.toLowerCase();
    const others = users.filter(user => user.username.toLowerCase() !== ownName);
    const visible = (others.length ? others : users).slice(0, 8);

    if (!visible.length) {
        renderEmpty('home-community', 'home.emptyCommunity');
        return;
    }

    container.innerHTML = visible.map(user => `
        <button class="community-card" type="button" data-username="${escapeHtml(user.username)}">
            <span class="community-avatar">
                ${user.cover
                    ? `<img src="${escapeHtml(user.cover)}" alt="" loading="lazy">`
                    : `<span>${escapeHtml(initialsFor(user.username))}</span>`}
            </span>
            <span class="community-info">
                <span class="community-name">
                    ${escapeHtml(user.username)}
                    ${user.is_admin ? `<span class="community-badge">${escapeHtml(t('profile.admin'))}</span>` : ''}
                </span>
                <span class="community-meta">${escapeHtml(t('home.communityMeta', {
                    uploads: user.uploads,
                    playlists: user.playlists
                }))}</span>
                ${user.bio ? `<span class="community-bio">${escapeHtml(user.bio)}</span>` : ''}
            </span>
        </button>
    `).join("");

    container.querySelectorAll('.community-card').forEach(card => {
        card.addEventListener('click', () => viewUploader(card.dataset.username));
    });
}

function buildHomeQuickPicks(profile) {
    const pool = [
        ...(profile?.top_songs || []),
        ...homeRecent,
        ...(profile?.recent_listens || []),
        ...homeSongs
    ];
    const seen = new Set();
    return pool.filter(song => {
        const key = song?.id ?? `${song?.title}|${song?.artist}`;
        if (!song?.title || seen.has(key)) return false;
        seen.add(key);
        return true;
    }).slice(0, 8);
}

function renderHomeHero(profile) {
    const title = document.getElementById('home-hero-title');
    const subtitle = document.getElementById('home-hero-subtitle');
    if (!title || !subtitle) return;

    const featured = homeRecent[0] || homeSongs[0];
    const username = profile?.user?.username;
    title.textContent = username ? t('home.greeting', { name: username }) : t('home.welcome');
    subtitle.textContent = profile?.recent_listens?.length
        ? t('home.heroSubtitleSong', { title: featured.title, artist: featured.artist || t('common.album') })
        : featured
            ? t('home.heroSubtitleFeatured', { title: featured.title, artist: featured.artist || t('common.album') })
            : t('home.heroSubtitle');

    const art = document.getElementById('home-hero-art');
    if (!art) return;
    const artItems = [homeAlbums[0], homeRecent[0], homeSongs[0]].filter(Boolean);
    art.innerHTML = artItems.slice(0, 3).map((item, index) => `
        <div class="hero-art-card hero-art-${index}">
            <img src="${escapeHtml(coverUrl(item))}" alt="">
        </div>
    `).join("");
}

function renderQuickPicks(songs, containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;
    if (!songs.length) {
        renderEmpty(containerId, 'home.empty');
        return;
    }

    container.innerHTML = songs.map((song, index) => `
        <div class="quick-pick" role="button" tabindex="0" data-index="${index}">
            <span class="quick-pick-cover-wrap">
                <img class="quick-pick-cover" src="${escapeHtml(coverUrl(song))}" alt="">
                <span class="quick-pick-play">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
                </span>
            </span>
            <span class="quick-pick-info">
                <span class="quick-pick-title">${escapeHtml(song.title)}</span>
                <span class="quick-pick-artist${song.artist ? ' artist-link' : ''}"${song.artist ? ` data-artist="${escapeHtml(song.artist)}" role="link" tabindex="0"` : ''}>${escapeHtml(song.artist || t('common.album'))}</span>
            </span>
            ${song.duration ? `<span class="quick-pick-duration">${escapeHtml(durationLabel(song.duration))}</span>` : ''}
        </div>
    `).join("");

    container.querySelectorAll('.quick-pick').forEach((button, index) => {
        const play = () => {
            navigateToPage('player-page');
            playTrack(songs[index], songs);
            showToast(t('toast.playing', { title: songs[index].title }));
        };
        button.addEventListener('click', play);
        button.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            play();
        });
        button.addEventListener('contextmenu', event => showContextMenu(event, songs[index]));
    });
}

function renderHomePlaylists(profile) {
    const section = document.getElementById('home-playlists-section');
    const chip = document.querySelector('[data-home-filter="playlists"]');
    const loggedIn = Boolean(localStorage.getItem('token'));
    if (!section || !chip) return;

    section.hidden = !loggedIn;
    chip.hidden = !loggedIn;
    if (!loggedIn) return;

    const playlists = profile?.playlists || [];
    if (!playlists.length) {
        renderEmpty('home-playlists', 'profile.emptyPlaylists');
        return;
    }

    renderGrid(playlists.slice(0, 14).map(playlist => ({
        title: playlist.name,
        artist: t('playlist.songs', { count: playlist.song_count || 0 }),
        cover: playlist.cover,
        id: playlist.id
    })), 'home-playlists', playlist => openPlaylist(playlist.id), { contextMenu: false });
}

function setupHomeFilters() {
    const chips = [...document.querySelectorAll('[data-home-filter]')];
    chips.forEach(chip => {
        chip.onclick = () => {
            chips.forEach(item => item.classList.toggle('active', item === chip));
            const filter = chip.dataset.homeFilter;
            document.querySelectorAll('[data-home-section]').forEach(section => {
                section.hidden = filter !== 'all' && section.dataset.homeSection !== filter;
            });
        };
    });
}

function playHomeQueue(queue) {
    if (!queue?.length) {
        showToast(t('home.empty'));
        return;
    }
    navigateToPage('player-page');
    playTrack(queue[0], queue);
    showToast(t('toast.playing', { title: queue[0].title }));
}

/* ==========================================================================
   JOBB KLIKK MENÜ (CONTEXT MENU) TELJES INTEGRÁCIÓ
   ========================================================================== */
function setupContextMenu() {
    const contextMenu = document.getElementById("context-menu");
    if (!contextMenu) return;

    // Kattintásra vagy görgetésre rejtse el a menüt
    document.addEventListener("click", hideContextMenu);
    window.addEventListener("scroll", hideContextMenu, true);
    window.addEventListener("resize", hideContextMenu);

    document.getElementById("ctx-add-favorite")?.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (selectedContextSong) {
            await toggleFavorite(selectedContextSong);
        }
        hideContextMenu();
    });

    document.getElementById("ctx-add-playlist")?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (selectedContextSong) {
            state.currentTrack = selectedContextSong; 
            openAddToPlaylistModal();
        }
        hideContextMenu();
    });

    document.getElementById("ctx-play-next")?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (selectedContextSong) {
            const existingIndex = state.queue.findIndex(s => 
                s.id === selectedContextSong.id || 
                (s.title === selectedContextSong.title && s.artist === selectedContextSong.artist)
            );

            if (existingIndex !== -1) {
                if (existingIndex === state.currentIndex) {
                    hideContextMenu();
                    return;
                }
                state.queue.splice(existingIndex, 1);
                if (existingIndex < state.currentIndex) {
                    state.currentIndex--;
                }
            }

            if (state.queue.length === 0) {
                state.queue = [selectedContextSong];
                state.currentIndex = 0;
            } else {
                const insertIndex = state.currentIndex + 1;
                state.queue.splice(insertIndex, 0, selectedContextSong);
            }

            renderQueue();
            showToast(t('toast.playNextSet', { title: selectedContextSong.title }));
        }
        hideContextMenu();
    });

    document.getElementById("ctx-view-uploader")?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (selectedContextSong?.uploader) viewUploader(selectedContextSong.uploader);
        hideContextMenu();
    });

    document.getElementById("ctx-view-artist")?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (selectedContextSong?.artist) openArtist(selectedContextSong.artist);
        hideContextMenu();
    });

    document.getElementById("ctx-edit-song")?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (selectedContextSong) openSongEdit(selectedContextSong);
        hideContextMenu();
    });

    document.getElementById("ctx-remove-queue")?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (selectedContextSong) {
            const idx = state.queue.findIndex(s => s.id === selectedContextSong.id || (s.title === selectedContextSong.title && s.artist === selectedContextSong.artist));
            if (idx !== -1) {
                state.queue.splice(idx, 1);
                if (idx < state.currentIndex) {
                    state.currentIndex--;
                }
                renderQueue();
                showToast(t('toast.removedFromQueue', { title: selectedContextSong.title }));
            }
        }
        hideContextMenu();
    });
}

function showContextMenu(e, song) {
    e.preventDefault();
    selectedContextSong = song;

    const contextMenu = document.getElementById("context-menu");
    if (!contextMenu) return;

    const favBtn = document.getElementById("ctx-add-favorite");
    if (favBtn) {
        const isLiked = state.favoriteIds.has(song.id);
        const labelSpan = favBtn.querySelector("span");

        if (labelSpan) {
            setText(labelSpan, isLiked ? 'action.removeFavorite' : 'action.addFavorite');
        }
    }

    const uploaderBtn = document.getElementById("ctx-view-uploader");
    if (uploaderBtn) uploaderBtn.hidden = !song.uploader;

    const artistBtn = document.getElementById("ctx-view-artist");
    if (artistBtn) artistBtn.hidden = !song.artist;

    const editBtn = document.getElementById("ctx-edit-song");
    if (editBtn) editBtn.hidden = !localStorage.getItem('token');

    const removeQueueBtn = document.getElementById("ctx-remove-queue");
    if (removeQueueBtn) {
        const isInQueue = state.queue.some(s => 
            s.id === song.id || (s.title === song.title && s.artist === song.artist)
        );

        if (isInQueue) {
            removeQueueBtn.style.display = "flex";
        } else {
            removeQueueBtn.style.display = "none";
        }
    }

    // 3. Pozicionálás a képernyőn
    contextMenu.classList.add("show");
    const mouseX = e.clientX;
    const mouseY = e.clientY;
    const menuWidth = contextMenu.offsetWidth || 220;
    const menuHeight = contextMenu.offsetHeight || 260;
    let posX = mouseX;
    let posY = mouseY;

    if (mouseX + menuWidth > window.innerWidth) posX = window.innerWidth - menuWidth - 10;
    if (mouseY + menuHeight > window.innerHeight) posY = window.innerHeight - menuHeight - 10;

    contextMenu.style.left = `${posX}px`;
    contextMenu.style.top = `${posY}px`;
}

function hideContextMenu() {
    const contextMenu = document.getElementById("context-menu");
    if (contextMenu) contextMenu.classList.remove("show");
}

/* ==========================================================================
   PLAYLIST LOGIKA
   ========================================================================== */
window.loadPlaylistsData = async function() {
    const container = document.getElementById("playlists-grid");
    if (!container) return;

    const playlists = await api.getPlaylists();
    userPlaylists = playlists || [];

    container.innerHTML = userPlaylists.map(p => `
        <div class="playlist-card" data-id="${p.id}">
            <button class="playlist-delete-btn" data-id="${p.id}" title="${escapeHtml(t('playlist.delete'))}" data-i18n-attr="title:playlist.delete">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
            </button>
            <div class="playlist-cover-box">
                ${p.cover ? `<img class="playlist-cover-img" src="${escapeHtml(p.cover)}" alt="${escapeHtml(p.name)}">` : ''}
            </div>
            <div class="playlist-title">${escapeHtml(p.name)}</div>
            <div class="playlist-count" data-i18n="playlist.songs" data-i18n-args='{"count":${p.songs ? p.songs.length : (p.songCount || 0)}}'>${t('playlist.songs', { count: p.songs ? p.songs.length : (p.songCount || 0) })}</div>
        </div>
    `).join("");

    container.querySelectorAll(".playlist-card").forEach(card => {
        card.addEventListener("click", () => {
            const id = Number(card.getAttribute("data-id"));
            openPlaylist(id);
        });
    });

    container.querySelectorAll(".playlist-delete-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const id = Number(btn.getAttribute("data-id"));
            deletePlaylist(id);
        });
    });
};

async function createNewPlaylist(name, cover = "") {
    if (!name || !name.trim()) return;
    const result = await api.createPlaylist(name.trim(), cover.trim());
    if (!result) {
        showToast(t('toast.playlistCreateFailed'));
        return null;
    }
    await loadPlaylistsData();
    showToast(t('toast.playlistCreated', { name: result.name }));
    return result;
}

async function deletePlaylist(id) {
    const playlist = userPlaylists.find(p => p.id === id);
    if (!playlist) return;
    if (!window.confirm(t('playlist.deleteConfirm'))) return;

    const result = await api.deletePlaylist(playlist.id);
    if (!result){
        showToast(t('toast.playlistDeleteFailed'));
        return;
    }
    await loadPlaylistsData();
    showToast(t('toast.playlistDeleted', { name: playlist.name }));
}

function updateLikeButtonUI() {
    const likeBtn = document.getElementById("btn-like");
    if (!likeBtn || !state.currentTrack) return;
    likeBtn.classList.toggle("liked", state.favoriteIds.has(state.currentTrack.id));
}

async function loadFavoriteSongs() {
    if (!localStorage.getItem('token')) return;
    const songs = await api.getFavorites();
    if (songs === null) return;
    state.favoriteSongs = songs;
    state.favoriteIds = new Set(songs.map(song => song.id));
    updateLikeButtonUI();
}

async function toggleFavorite(song) {
    if (!song) return;
    if (!localStorage.getItem('token')) {
        showToast(t('error.loginRequired'));
        return;
    }

    const isLiked = state.favoriteIds.has(song.id);
    const result = isLiked ? await api.removeFavorite(song.id) : await api.addFavorite(song.id);
    if (!result) {
        showToast(t('error.load'));
        return;
    }

    if (isLiked) {
        state.favoriteIds.delete(song.id);
        state.favoriteSongs = state.favoriteSongs.filter(item => item.id !== song.id);
    } else {
        state.favoriteIds.add(song.id);
        if (!state.favoriteSongs.some(item => item.id === song.id)) state.favoriteSongs.push(song);
    }

    showToast(t(isLiked ? 'toast.likedRemoved' : 'toast.likedAdded'));
    updateLikeButtonUI();
    if (document.getElementById('profile-page')?.classList.contains('active')) {
        window.loadProfile?.();
    }
}

async function toggleLikeCurrentTrack() {
    if (!state.currentTrack) return;
    await toggleFavorite(state.currentTrack);
}

function openAddToPlaylistModal() {
    if (!state.currentTrack) {
        showToast(t('toast.noTrack'));
        return;
    }
    const modal = document.getElementById("add-to-playlist-modal");
    const container = document.getElementById("playlist-select-list");
    if (!modal || !container) return;

        container.innerHTML = userPlaylists.map(p => `
        <div class="playlist-select-item" data-id="${p.id}">
            ${escapeHtml(p.name)} (${p.songs ? p.songs.length : 0})
        </div>
    `).join("");

    container.querySelectorAll(".playlist-select-item").forEach(item => {
        item.addEventListener("click", async () => {
            const id = Number(item.getAttribute("data-id"));
            const result = await api.addSongToPlaylist(id, state.currentTrack.id);
            
            if (!result) {
                showToast(t('toast.alreadyInPlaylist'));
            } else {
                const targetPlaylist = userPlaylists.find(s => s.id === id);
                showToast(t('toast.addedToPlaylist', { name: targetPlaylist.name }));
                await loadPlaylistsData();
            }
            modal.classList.remove("active");
        });
    });

    modal.classList.add("active");
}

/* ==========================================================================
   NAVIGÁCIÓ ÉS EGYÉB UTILITYK
   ========================================================================== */
function navigateToPage(pageId) {
    const targetPage = document.getElementById(pageId);
    if (!targetPage) return;
    document.querySelectorAll('.page').forEach(page => page.classList.toggle('active', page === targetPage));
    document.querySelectorAll('[data-page]').forEach(button => {
        const active = button.dataset.page === pageId;
        button.classList.toggle('active', active);
        if (active) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    });
}

function showToast(msg) {
    const toast = document.getElementById("toast");
    if(!toast) return;
    toast.innerText = msg;
    toast.classList.add("show");
    setTimeout(() => toast.classList.remove("show"), 3000);
}

function parseLrc(text) {
    const lines = [];
    const timePattern = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
    for (const rawLine of String(text || '').split(/\r?\n/)) {
        const lyric = rawLine.replace(timePattern, '').trim();
        const stamps = [...rawLine.matchAll(timePattern)];
        for (const stamp of stamps) {
            const minutes = Number(stamp[1]);
            const seconds = Number(stamp[2]);
            const fraction = stamp[3] ? Number(stamp[3].padEnd(3, '0').slice(0, 3)) / 1000 : 0;
            if (Number.isFinite(minutes) && Number.isFinite(seconds)) {
                lines.push({ time: minutes * 60 + seconds + fraction, text: lyric || '...' });
            }
        }
    }
    return lines.sort((a, b) => a.time - b.time);
}

function renderLyrics() {
    const container = document.getElementById('lyrics-container');
    const status = document.getElementById('lyrics-status');
    if (!container) return;
    state.activeLyricIndex = -1;
    if (!state.lyrics.length) {
        container.innerHTML = `<div class="lyrics-empty" data-i18n="lyrics.noneForSong">${t('lyrics.noneForSong')}</div>`;
        if (status) setText(status, 'lyrics.none');
        return;
    }
    container.innerHTML = state.lyrics.map((line, index) => `
        <div class="lyric-line" data-index="${index}" data-time="${line.time}">
            ${escapeHtml(line.text)}
        </div>
    `).join('');
    if (status) setText(status, 'lyrics.synced', { count: state.lyrics.length });
    syncLyrics();
}

function syncLyrics() {
    if (!state.lyrics.length) return;
    const current = audio.currentTime || 0;
    let activeIndex = state.lyrics.findIndex((line, index) => {
        const next = state.lyrics[index + 1];
        return current >= line.time && (!next || current < next.time);
    });
    if (activeIndex < 0 && current >= state.lyrics[state.lyrics.length - 1].time) activeIndex = state.lyrics.length - 1;
    if (activeIndex === state.activeLyricIndex) return;

    const container = document.getElementById('lyrics-container');
    if (!container) return;
    container.querySelector('.lyric-line.active')?.classList.remove('active');
    const activeLine = container.querySelector(`.lyric-line[data-index="${activeIndex}"]`);
    if (activeLine) {
        activeLine.classList.add('active');
        activeLine.scrollIntoView({ block: 'center', behavior: designAnimationsEnabled() ? 'smooth' : 'auto' });
    }
    state.activeLyricIndex = activeIndex;
}

let lyricsRequestId = 0;

async function loadLyricsForTrack(track) {
    const requestId = ++lyricsRequestId;
    const rawLyrics = track?.lrc || track?.lyrics || track?.syncedLyrics || '';
    state.lyrics = parseLrc(rawLyrics);
    renderLyrics();

    if (!track?.id) return;
    const result = await api.getLyrics(track.id);
    if (requestId !== lyricsRequestId || state.currentTrack?.id !== track.id) return;
    if (result?.lyrics) {
        track.lyrics = result.lyrics;
        state.lyrics = parseLrc(result.lyrics);
        renderLyrics();
    }
}

function setupLyricsTools() {
    document.querySelectorAll('[data-player-panel]').forEach(tab => {
        tab.addEventListener('click', () => {
            const targetId = tab.dataset.playerPanel;
            document.querySelectorAll('[data-player-panel]').forEach(item => {
                const active = item === tab;
                item.classList.toggle('active', active);
                item.setAttribute('aria-selected', String(active));
            });
            document.querySelectorAll('.player-panel').forEach(panel => {
                const active = panel.id === targetId;
                panel.classList.toggle('active', active);
                panel.hidden = !active;
            });
            if (targetId === 'lyrics-panel') syncLyrics();
        });
    });

    const fullscreenBtn = document.getElementById('lyrics-fullscreen-btn');
    const lyricsPanel = document.getElementById('lyrics-panel');
    fullscreenBtn?.addEventListener('click', () => {
        const fullscreen = lyricsPanel?.classList.toggle('lyrics-fullscreen');
        document.body.classList.toggle('lyrics-fullscreen-open', Boolean(fullscreen));
        const key = fullscreen ? 'lyrics.exitFullscreen' : 'lyrics.fullscreen';
        fullscreenBtn.dataset.i18n = key;
        setText(fullscreenBtn, key);
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && lyricsPanel?.classList.contains('lyrics-fullscreen')) {
            lyricsPanel.classList.remove('lyrics-fullscreen');
            document.body.classList.remove('lyrics-fullscreen-open');
            fullscreenBtn.dataset.i18n = 'lyrics.fullscreen';
            setText(fullscreenBtn, 'lyrics.fullscreen');
        }
    });

    document.getElementById('lyrics-file-input')?.addEventListener('change', async event => {
        const file = event.target.files?.[0];
        if (!file) return;
        const lrc = await file.text();
        if (!state.currentTrack) return;

        state.currentTrack.lrc = lrc;
        state.currentTrack.lyrics = lrc;
        state.lyrics = parseLrc(lrc);
        renderLyrics();

        if (!localStorage.getItem('token')) {
            showToast(t(state.lyrics.length ? 'lyrics.savedLocal' : 'lyrics.noTimestamps'));
            return;
        }

        const saved = await api.saveLyrics(state.currentTrack.id, lrc);
        if (saved) {
            showToast(t('lyrics.saved'));
        } else {
            showToast(t('lyrics.saveFailed'));
        }
    });
}

function updateAccountUI() {
    const loggedIn = Boolean(localStorage.getItem('token'));
    document.querySelectorAll('[data-auth-only]').forEach(element => {
        element.hidden = element.dataset.authOnly === 'user' ? !loggedIn : loggedIn;
    });

    const username = localStorage.getItem('username');
    const displayEl = document.getElementById('user-display-name');
    if (displayEl) {
        if (username) setPlain(displayEl, username);
        else setText(displayEl, 'account.guest');
    }
}

function toggleAccountMenu(event) {
    event.stopPropagation();
    updateAccountUI();
    const menu = document.getElementById('account-menu');
    if (menu) menu.classList.toggle('show');
}

function navigateToAuth() { window.location.href = 'auth.html'; }
function handleLogout() {
    localStorage.removeItem('username');
    localStorage.removeItem('token');
    alert(t('account.loggedOut'));
    window.location.reload();
}

/* ==========================================================================
   INICIALIZÁLÁS (DOMCONTENTLOADED)
   ========================================================================== */
function designAnimationsEnabled() {
    return document.documentElement.dataset.animations !== 'off'
        && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function validateDesign(saved, defaults) {
    const result = { ...defaults };
    if (!saved || typeof saved !== 'object') return result;
    for (const key of Object.keys(defaults)) {
        const value = saved[key];
        if (key.startsWith('--') ? /^#[\da-f]{6}$/i.test(value)
            : key === 'corners' ? ['0px', '12px', '20px'].includes(value)
            : key === 'spacing' ? ['compact', 'comfortable'].includes(value)
            : key === 'colorMode' ? ['manual', 'cover', 'song'].includes(value)
            : key === 'visualizer' ? ['off', 'glow', 'bars'].includes(value)
            : typeof value === 'boolean') result[key] = value;
    }
    return result;
}

function trackHue(track) {
    let hue = 0;
    for (const character of `${track.artist || ''}|${track.title || ''}`) hue = (hue * 31 + character.codePointAt(0)) % 360;
    return hue;
}

function coverHue(pixels, fallback) {
    let red = 0, green = 0, blue = 0, weight = 0;
    for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
        const saturation = (Math.max(r, g, b) - Math.min(r, g, b)) * pixels[i + 3] / 255;
        red += r * saturation; green += g * saturation; blue += b * saturation; weight += saturation;
    }
    if (!weight) return fallback;
    const r = red / weight, g = green / weight, b = blue / weight;
    const max = Math.max(r, g, b), delta = max - Math.min(r, g, b);
    if (delta < 10) return fallback;
    const hue = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
    return (hue * 60 + 360) % 360;
}

function setupDesignSettings() {
    const form = document.getElementById('design-settings');
    const colorContainer = document.getElementById('theme-colors');
    if (!form || !colorContainer) return;
    const colors = {
        '--bg-main': 'color.bgMain', '--bg-header': 'color.bgHeader',
        '--bg-card': 'color.bgCard', '--bg-card-hover': 'color.bgCardHover',
        '--bg-element': 'color.bgElement', '--bg-element-hover': 'color.bgElementHover',
        '--accent-primary': 'color.accent', '--accent-primary-hover': 'color.accentHover',
        '--accent-secondary': 'color.accent2', '--text-primary': 'color.text',
        '--text-secondary': 'color.text2', '--text-muted': 'color.muted',
        '--slider-track-bg': 'color.slider', '--danger': 'color.danger',
        '--danger-hover': 'color.dangerHover', '--text-on-accent': 'color.onAccent'
    };
    const root = document.documentElement;
    const styles = getComputedStyle(root);
    const defaults = { corners: '20px', spacing: 'comfortable', animations: true, stickyHeader: true, colorMode: 'manual', visualizer: 'glow' };
    for (const key of Object.keys(colors)) defaults[key] = styles.getPropertyValue(key).trim();
    let saved;
    try { saved = JSON.parse(localStorage.getItem('musik-design')); } catch { /* Az alapértékekkel is használható. */ }
    let design = validateDesign(saved, defaults);
    const status = document.getElementById('settings-status');
    const advancedContainer = document.getElementById('theme-colors-advanced');
    const primaryColors = ['--bg-main', '--bg-card', '--accent-primary', '--text-primary'];
    for (const [container, advanced] of [['theme-colors', false], ['theme-colors-advanced', true]]) {
        const target = document.getElementById(container);
        if (!target) continue;
        target.innerHTML = Object.entries(colors)
            .filter(([key]) => !advancedContainer || primaryColors.includes(key) !== advanced)
            .map(([key, label]) => `<label><span data-i18n="${label}">${t(label)}</span><input type="color" name="${key}" aria-label="${t(label)}" data-i18n-attr="aria-label:${label}"></label>`).join('');
    }
    let selectedTrack = null;
    let colorRequest = 0;
    const musicStatus = document.getElementById('music-design-status');
    function setMusicStatus(message) {
        if (musicStatus) setText(musicStatus, message);
    }
    function applyMusicPalette(hue) {
        const palette = {
            '--accent-primary': `hsl(${hue} 85% 68%)`, '--accent-secondary': `hsl(${(hue + 40) % 360} 80% 60%)`,
            '--accent-primary-hover': `hsl(${hue} 70% 45%)`, '--bg-main': `hsl(${hue} 35% 7%)`,
            '--bg-header': `hsl(${hue} 32% 10%)`, '--bg-card': `hsl(${hue} 30% 13%)`,
            '--bg-card-hover': `hsl(${hue} 30% 19%)`, '--bg-element': `hsl(${hue} 30% 10%)`,
            '--bg-element-hover': `hsl(${hue} 30% 18%)`, '--slider-track-bg': `hsl(${hue} 25% 22%)`,
            '--text-primary': '#f0f9ff', '--text-secondary': '#b6c2d2', '--text-muted': '#94a3b8', '--text-on-accent': '#0b0f17'
        };
        for (const [key, value] of Object.entries(palette)) root.style.setProperty(key, value);
    }
    function updateMusicColors() {
        const request = ++colorRequest;
        for (const key of Object.keys(colors)) root.style.setProperty(key, design[key]);
        if (!selectedTrack || design.colorMode === 'manual') {
            setMusicStatus(selectedTrack ? 'music.status.custom' : 'music.status.pick');
            return;
        }
        const fallback = trackHue(selectedTrack);
        applyMusicPalette(fallback);
        setMusicStatus(design.colorMode === 'cover' ? 'music.status.coverFallback' : 'music.status.song');
        if (design.colorMode !== 'cover' || !selectedTrack.cover) return;
        const cover = new Image();
        cover.crossOrigin = 'anonymous';
        cover.onload = () => {
            if (request !== colorRequest) return;
            try {
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = 24;
                const context = canvas.getContext('2d', { willReadFrequently: true });
                context.drawImage(cover, 0, 0, 24, 24);
                applyMusicPalette(coverHue(context.getImageData(0, 0, 24, 24).data, fallback));
                setMusicStatus('music.status.cover');
            } catch { /* Külső képnél a böngésző tilthatja a színolvasást; a dalpaletta marad. */ }
        };
        cover.onerror = () => {}; // A dalpaletta már aktív, a lejátszást nem érinti a képhiba.
        cover.src = selectedTrack.cover;
    }
    document.addEventListener('trackchange', event => {
        selectedTrack = event.detail;
        updateMusicColors();
    });
    audio.addEventListener('playing', () => { root.dataset.musicPlaying = 'true'; });
    for (const event of ['pause', 'ended', 'waiting', 'emptied', 'error']) {
        audio.addEventListener(event, () => { root.dataset.musicPlaying = 'false'; });
    }
    function applyDesign() {
        root.style.setProperty('--surface-radius', design.corners);
        root.dataset.spacing = design.spacing;
        root.dataset.animations = design.animations ? 'on' : 'off';
        root.dataset.stickyHeader = design.stickyHeader ? 'on' : 'off';
        root.dataset.visualizer = design.visualizer;
        for (const [key, value] of Object.entries(design)) {
            const input = form.elements.namedItem(key);
            if (!input) continue;
            if (input.type === 'checkbox') input.checked = value;
            else input.value = value;
        }
        updateMusicColors();
    }
    form.addEventListener('submit', event => event.preventDefault());
    form.addEventListener('input', event => {
        const input = event.target;
        if (!Object.hasOwn(defaults, input.name)) return;
        design = validateDesign({ ...design, [input.name]: input.type === 'checkbox' ? input.checked : input.value }, defaults);
        applyDesign();
        try {
            localStorage.setItem('musik-design', JSON.stringify(design));
            if (status) setText(status, 'settings.saved');
        } catch { if (status) setText(status, 'settings.saveBlocked'); }
    });
    document.getElementById('reset-design')?.addEventListener('click', () => {
        design = { ...defaults };
        applyDesign();
        try {
            localStorage.removeItem('musik-design');
            if (status) setText(status, 'settings.resetDone');
        } catch { if (status) setText(status, 'settings.resetBlocked'); }
    });
    applyDesign();
}

document.addEventListener('click', event => {
    const artistTarget = event.target.closest?.('.artist-link[data-artist]');
    if (artistTarget) {
        event.preventDefault();
        event.stopPropagation();
        openArtist(artistTarget.dataset.artist);
        return;
    }

    const albumTarget = event.target.closest?.('.artist-link[data-album-id]');
    if (albumTarget) {
        event.preventDefault();
        event.stopPropagation();
        openAlbum(Number(albumTarget.dataset.albumId));
    }
}, true);

document.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const artistTarget = event.target.closest?.('.artist-link[data-artist]');
    if (artistTarget) {
        event.preventDefault();
        event.stopPropagation();
        openArtist(artistTarget.dataset.artist);
        return;
    }
    const albumTarget = event.target.closest?.('.artist-link[data-album-id]');
    if (albumTarget) {
        event.preventDefault();
        event.stopPropagation();
        openAlbum(Number(albumTarget.dataset.albumId));
    }
}, true);

document.addEventListener('musik:languagechange', () => {
    if (document.getElementById('home-page')?.classList.contains('active')) {
        loadHomePageData();
    }
});

document.addEventListener("DOMContentLoaded", () => {
    loadHomePageData();
    setupContextMenu();

    document.getElementById('home-play')?.addEventListener('click', () => {
        playHomeQueue(homeRecent.length ? homeRecent : homeSongs);
    });

    document.getElementById('home-shuffle')?.addEventListener('click', () => {
        const pool = [...(homeRecent.length ? homeRecent : homeSongs)];
        for (let index = pool.length - 1; index > 0; index--) {
            const random = Math.floor(Math.random() * (index + 1));
            [pool[index], pool[random]] = [pool[random], pool[index]];
        }
        playHomeQueue(pool);
    });

    document.getElementById('sidebar-upload')?.addEventListener('click', () => {
        document.getElementById('add-music-btn')?.click();
    });

    document.getElementById('sidebar-community')?.addEventListener('click', () => {
        navigateToPage('home-page');
        document.querySelector('[data-home-filter="community"]')?.click();
        document.getElementById('home-community-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    document.getElementById('topbar-search')?.addEventListener('click', () => {
        setTimeout(() => document.getElementById('search-input')?.focus(), 80);
    });

    document.addEventListener('keydown', event => {
        if (event.key !== '/' || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable) return;
        event.preventDefault();
        navigateToPage('search-page');
        document.getElementById('search-input')?.focus();
    });

    document.querySelectorAll("[data-page]").forEach(btn => {
        btn.addEventListener("click", () => {
            const targetPage = btn.getAttribute("data-page");
            navigateToPage(targetPage);
            if (targetPage === "playlist-page") loadPlaylistsData();
            if (targetPage === "profile-page") window.loadProfile?.();
        });
    });

    if (playBtn) {
        playBtn.addEventListener("click", () => {
            if (!state.currentTrack) return;
            if (state.isPlaying) {
                audio.pause();
                playIcon.innerHTML = `<path d="M8 5v14l11-7z"/>`;
            } else {
                audio.play();
                playIcon.innerHTML = `<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>`;
            }
            state.isPlaying = !state.isPlaying;
        });
    }

    if (audio) {
        audio.addEventListener("timeupdate", () => {
            if (!audio.duration) return;
            progressBar.max = audio.duration;
            progressBar.value = audio.currentTime;
            currentTimeEl.innerText = formatTime(audio.currentTime);
            totalDurationEl.innerText = formatTime(audio.duration);
            syncLyrics();
        });
        audio.addEventListener("ended", playNextTrack);
    }

    if (progressBar) {
        progressBar.addEventListener("input", () => {
            audio.currentTime = progressBar.value;
        });
    }

    document.getElementById("btn-next")?.addEventListener("click", playNextTrack);
    document.getElementById("btn-prev")?.addEventListener("click", playPrevTrack);
    document.getElementById("btn-like")?.addEventListener("click", toggleLikeCurrentTrack);
    document.getElementById("btn-shuffle")?.addEventListener("click", toggleShuffle);
    
    const repeatBtn = document.getElementById("btn-repeat");
    if (repeatBtn) {
        repeatBtn.addEventListener("click", () => {
            if (state.repeatMode === 'off') {
                state.repeatMode = 'all';
                repeatBtn.classList.add("active");
                showToast(t('toast.repeatAll'));
            } else if (state.repeatMode === 'all') {
                state.repeatMode = 'one';
                repeatBtn.classList.add("active");
                showToast(t('toast.repeatOne'));
            } else {
                state.repeatMode = 'off';
                repeatBtn.classList.remove("active");
                showToast(t('toast.repeatOff'));
            }
        });
    }

    const searchInput = document.getElementById("search-input");
    if (searchInput) {
        let timer;
        searchInput.addEventListener("input", (e) => {
            clearTimeout(timer);
            timer = setTimeout(async () => {
                const query = e.target.value.trim();
                const songsSection = document.getElementById("search-songs-section");
                const albumsSection = document.getElementById("search-albums-section");
                const artistsSection = document.getElementById("search-artists-section");
                if (!query) {
                    document.getElementById("search-results").innerHTML = "";
                    document.getElementById("search-albums").innerHTML = "";
                    document.getElementById("search-artists").innerHTML = "";
                    if (songsSection) songsSection.hidden = false;
                    if (albumsSection) albumsSection.hidden = true;
                    if (artistsSection) artistsSection.hidden = true;
                    return;
                }

                const results = await api.searchGrouped(query);
                if (!results) {
                    renderEmpty("search-results", "error.load");
                    return;
                }

                const songs = results.songs || [];
                const albums = results.albums || [];
                const artists = results.artists || [];
                const nothing = !songs.length && !albums.length && !artists.length;

                if (songsSection) songsSection.hidden = !nothing && !songs.length;
                if (albumsSection) albumsSection.hidden = !albums.length;
                if (artistsSection) artistsSection.hidden = !artists.length;

                if (songs.length) renderSongList(songs, "search-results");
                else if (nothing) renderEmpty("search-results", "search.noResults");
                else document.getElementById("search-results").innerHTML = "";

                if (albums.length) {
                    renderGrid(albums, "search-albums", album => openAlbum(album.id), { linkArtist: true });
                } else {
                    document.getElementById("search-albums").innerHTML = "";
                }
                if (artists.length) {
                    renderGrid(artists.map(artist => ({
                        title: artist.name,
                        artist: t('search.artist'),
                        cover: artist.cover,
                        name: artist.name
                    })), "search-artists", artist => openArtist(artist.name));
                } else {
                    document.getElementById("search-artists").innerHTML = "";
                }
            }, 300);
        });
    }

    const volumeBar = document.getElementById("volume-bar");
    const volumeBtn = document.getElementById("btn-volume-icon");
    let lastVolume = 0.5;

    function updateVolumeIcon(vol) {
        const icon = document.getElementById("volume-icon");
        if (!icon) return;
        if (vol === 0) {
            icon.innerHTML = `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line>`;
        } else {
            icon.innerHTML = `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>`;
        }
    }

    if (volumeBar && audio) {
        audio.volume = 0.5;
        volumeBar.value = audio.volume;
        volumeBar.addEventListener("input", (e) => {
            const val = parseFloat(e.target.value);
            audio.volume = val;
            updateVolumeIcon(val);
        });
    }

    if (volumeBtn && volumeBar && audio) {
        volumeBtn.addEventListener("click", () => {
            if (audio.volume > 0) {
                lastVolume = audio.volume;
                audio.volume = 0;
                volumeBar.value = 0;
            } else {
                audio.volume = lastVolume || 0.5;
                volumeBar.value = audio.volume;
            }
            updateVolumeIcon(audio.volume);
        });
    }

    document.getElementById("btn-add-to-playlist")?.addEventListener("click", openAddToPlaylistModal);
    document.getElementById("close-add-modal")?.addEventListener("click", () => {
        document.getElementById("add-to-playlist-modal").classList.remove("active");
    });

    const playlistModal = document.getElementById("playlist-modal");
    document.getElementById("create-playlist-btn")?.addEventListener("click", () => {
        if (playlistModal) {
            playlistModal.classList.add("active");
            const nameInp = document.getElementById("playlist-name-input");
            if (nameInp) { nameInp.value = ""; nameInp.focus(); }
            const coverInp = document.getElementById("playlist-cover-input");
            if (coverInp) coverInp.value = "";
        }
    });

    const hidePlaylistModal = () => playlistModal?.classList.remove("active");
    document.getElementById("close-modal")?.addEventListener("click", hidePlaylistModal);
    document.getElementById("cancel-playlist-btn")?.addEventListener("click", hidePlaylistModal);
    document.getElementById("save-playlist-btn")?.addEventListener("click", () => {
        const nameInput = document.getElementById("playlist-name-input");
        const coverInput = document.getElementById("playlist-cover-input");
        if (nameInput && nameInput.value.trim()) {
            createNewPlaylist(nameInput.value, coverInput ? coverInput.value : "");
            hidePlaylistModal();
        }
    });

    const songModal = document.getElementById("add-song-modal");
    const hideSongModal = () => {
        songModal?.classList.remove("active");
        window.pendingPlaylistImportUpload = null;
    };
    
    document.getElementById("add-music-btn")?.addEventListener("click", () => {
        window.pendingPlaylistImportUpload = null;
        if (songModal) {
            songModal.classList.add("active");
            document.getElementById("song-title-input").value = "";
            document.getElementById("song-artist-input").value = "";
            document.getElementById("song-file-input").value = "";
            document.getElementById("song-cover-file-input").value = "";
            document.getElementById("song-lyrics-file-input").value = "";
        }
    });
    
    document.getElementById("close-add-song-modal")?.addEventListener("click", hideSongModal);
    document.getElementById("cancel-add-song-btn")?.addEventListener("click", hideSongModal);
    document.getElementById("save-song-btn")?.addEventListener("click", async () => {
        const title = document.getElementById("song-title-input").value.trim();
        const artist = document.getElementById("song-artist-input").value.trim();
        const files = [...(document.getElementById("song-file-input").files || [])];
        const coverFile = document.getElementById("song-cover-file-input").files[0];
        const lyricsFile = document.getElementById("song-lyrics-file-input").files[0];
        const status = document.getElementById("upload-status");
        const progress = document.getElementById("upload-progress");
        const statusText = document.getElementById("upload-status-text");

        if (!files.length) {
            showToast(t('toast.chooseMp3'));
            return;
        }

        const multiple = files.length > 1;
        let lyrics = '';
        if (lyricsFile) {
            try { lyrics = await lyricsFile.text(); }
            catch { showToast(t('lyrics.saveFailed')); }
        }

        let uploaded = 0;
        let lastName = '';
        const uploadedSongs = [];
        const targetPlaylist = window.pendingPlaylistImportUpload?.playlistId || null;
        for (let index = 0; index < files.length; index++) {
            const formData = new FormData();
            formData.append('song', files[index]);
            if (index === 0 && coverFile) formData.append('cover', coverFile);
            if (index === 0 && lyrics) formData.append('lyrics', lyrics);
            formData.append('title', multiple ? '' : title);
            formData.append('artist', artist);

            if (status) status.hidden = false;
            if (progress) progress.value = 0;
            if (statusText) statusText.textContent = `${index + 1}/${files.length} · ${files[index].name}`;

            const result = await api.uploadSong(formData, ratio => {
                if (progress) progress.value = Math.round(ratio * 100);
            });
            if (!result) {
                showToast(t('toast.uploadFailed'));
                if (status) status.hidden = true;
                return;
            }
            uploaded++;
            uploadedSongs.push(result);
            lastName = result.title || files[index].name;
        }

        if (status) status.hidden = true;
        showToast(t(uploaded > 1 ? 'toast.uploadedMany' : 'toast.uploaded', {
            count: uploaded,
            title: lastName
        }));
        hideSongModal();

        if (targetPlaylist) {
            for (const song of uploadedSongs) {
                await api.addSongToPlaylist(targetPlaylist, song.id);
            }
            window.pendingPlaylistImportUpload = null;
            showToast(t('playlist.importAdded', { count: uploadedSongs.length }));
        }

        loadHomePageData();
        loadPlaylistsData();
    });

    window.addEventListener('click', () => {
        const accMenu = document.getElementById('account-menu');
        if (accMenu && accMenu.classList.contains('show')) {
            accMenu.classList.remove('show');
        }
    });
    setupDesignSettings();
    setupLyricsTools();
    updateAccountUI();
    loadFavoriteSongs();
    setupListenTracking();
});

/* ==========================================================================
   KIEGÉSZÍTÉSEK: szinkron, Media Session, gyorsbillentyűk, mentés,
   alvás időzítő, vizualizáló, korábbi keresések
   ========================================================================== */
const SESSION_KEY = 'musik-session';
const RECENT_KEY = 'musik-recent-searches';
const AUDIO_SETTINGS_KEY = 'musik-audio-settings';
const PAUSE_PATH = '<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>';
const PLAY_PATH = '<path d="M8 5v14l11-7z"/>';

function isSameOrigin(url) {
    try { return new URL(url, location.href).origin === location.origin; } catch { return false; }
}
function setPlayIcon(playing) { playIcon.innerHTML = playing ? PAUSE_PATH : PLAY_PATH; }

function renderRecentSearches() {
    const box = document.getElementById('recent-searches');
    if (!box) return;
    let list = [];
    try { list = JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { /* üres lista */ }
    box.replaceChildren(...list.map(q => {
        const tag = document.createElement('button');
        tag.type = 'button'; tag.className = 'tag'; tag.textContent = q;
        tag.addEventListener('click', () => {
            const input = document.getElementById('search-input');
            input.value = q; input.dispatchEvent(new Event('input'));
        });
        return tag;
    }));
}
function rememberSearch(query) {
    let list = [];
    try { list = JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { /* üres lista */ }
    list = [query, ...list.filter(q => q !== query)].slice(0, 8);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* nem mentjük */ }
    renderRecentSearches();
}

function setupPlaybackSync() {
    audio.addEventListener('play', () => { state.isPlaying = true; setPlayIcon(true); });
    audio.addEventListener('pause', () => { state.isPlaying = false; setPlayIcon(false); });
    const search = document.getElementById('search-input');
    search?.addEventListener('change', () => { if (search.value.trim()) rememberSearch(search.value.trim()); });
}

function setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    document.addEventListener('trackchange', e => {
        const t = e.detail;
        if (!t) return;
        ms.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album || '',
            artwork: t.cover ? [{ src: t.cover }] : [] });
    });
    const handlers = {
        play: () => audio.play(), pause: () => audio.pause(),
        previoustrack: playPrevTrack, nexttrack: playNextTrack,
        seekto: d => { audio.currentTime = d.seekTime; }
    };
    for (const [action, fn] of Object.entries(handlers)) {
        try { ms.setActionHandler(action, fn); } catch { /* nem támogatott művelet */ }
    }
}

function setupShortcuts() {
    const volumeBar = document.getElementById('volume-bar');
    const setVolume = v => {
        volumeBar.value = Math.min(1, Math.max(0, v));
        volumeBar.dispatchEvent(new Event('input'));
    };
    document.addEventListener('keydown', e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.target.closest('input, textarea, select, [contenteditable]')) return;
        const key = e.key.toLowerCase();
        if (key === '?' || (e.key === '/' && e.shiftKey)) {
            openShortcutsModal();
            e.preventDefault();
            return;
        }
        const actions = {
            ' ': () => { if (!e.target.closest('button')) playBtn.click(); else return false; },
            arrowright: () => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5); },
            arrowleft: () => { audio.currentTime = Math.max(0, audio.currentTime - 5); },
            arrowup: () => setVolume(audio.volume + 0.05),
            arrowdown: () => setVolume(audio.volume - 0.05),
            n: playNextTrack, p: playPrevTrack,
            m: () => document.getElementById('btn-volume-icon').click(),
            s: toggleShuffle, r: () => document.getElementById('btn-repeat').click(),
            l: toggleLikeCurrentTrack
        };
        if (actions[key] && actions[key]() !== false) e.preventDefault();
    });
}

function openShortcutsModal() {
    navigateToPage('settings-page');
    selectSettingsTab('shortcuts');
}

function selectSettingsTab(name) {
    const tabs = document.querySelectorAll('.settings-tab');
    const sections = document.querySelectorAll('[data-settings-section]');
    if (![...sections].some(section => section.dataset.settingsSection === name)) return;
    tabs.forEach(tab => {
        const active = tab.dataset.settingsTab === name;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
    });
    sections.forEach(section => { section.hidden = section.dataset.settingsSection !== name; });
    // A visszaállítás gomb csak a testreszabható beállításoknál értelmes.
    const footer = document.getElementById('settings-footer');
    if (footer) footer.hidden = name === 'shortcuts';
}

function setupSettingsTabs() {
    const tabs = [...document.querySelectorAll('.settings-tab')];
    tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => selectSettingsTab(tab.dataset.settingsTab));
        tab.addEventListener('keydown', event => {
            const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
            if (!step) return;
            event.preventDefault();
            event.stopPropagation();
            const next = tabs[(index + step + tabs.length) % tabs.length];
            next.focus();
            selectSettingsTab(next.dataset.settingsTab);
        });
    });
    selectSettingsTab('appearance');
}

function loadAudioSettings() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(AUDIO_SETTINGS_KEY)) || {}; } catch { /* alapértékek */ }
    state.crossfadeMs = Number.isFinite(saved.crossfadeMs) ? Math.max(0, Math.min(8000, saved.crossfadeMs)) : state.crossfadeMs;
    state.normalizeAudio = typeof saved.normalizeAudio === 'boolean' ? saved.normalizeAudio : true;
    state.mobileQueueSwipe = typeof saved.mobileQueueSwipe === 'boolean' ? saved.mobileQueueSwipe : true;
    state.playbackRate = Number.isFinite(saved.playbackRate) ? Math.max(0.5, Math.min(2, saved.playbackRate)) : 1;
}

function saveAudioSettings() {
    try {
        localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify({
            crossfadeMs: state.crossfadeMs,
            normalizeAudio: state.normalizeAudio,
            mobileQueueSwipe: state.mobileQueueSwipe,
            playbackRate: state.playbackRate
        }));
    } catch { /* a lejátszás ettől még működik */ }
}

function setupAudioSettings() {
    loadAudioSettings();
    const crossfade = document.getElementById('crossfade-setting');
    const crossfadeValue = document.getElementById('crossfade-value');
    const normalization = document.getElementById('normalization-setting');
    const mobileSwipe = document.getElementById('mobile-queue-swipe-setting');
    const speed = document.getElementById('speed-setting');
    const render = () => {
        if (crossfade) crossfade.value = String(state.crossfadeMs / 1000);
        if (crossfadeValue) setText(crossfadeValue, 'settings.seconds', { value: (state.crossfadeMs / 1000).toFixed(1).replace('.0', '') });
        if (normalization) normalization.checked = state.normalizeAudio;
        if (mobileSwipe) mobileSwipe.checked = state.mobileQueueSwipe;
        if (speed) speed.value = String(state.playbackRate);
        audio.playbackRate = state.playbackRate;
    };
    crossfade?.addEventListener('input', event => {
        state.crossfadeMs = Math.round(Number(event.target.value) * 1000);
        render();
        saveAudioSettings();
    });
    normalization?.addEventListener('change', event => {
        state.normalizeAudio = event.target.checked;
        saveAudioSettings();
        document.dispatchEvent(new CustomEvent('audio-settings-change'));
        showToast(t(state.normalizeAudio ? 'toast.normOn' : 'toast.normOff'));
    });
    mobileSwipe?.addEventListener('change', event => {
        state.mobileQueueSwipe = event.target.checked;
        saveAudioSettings();
    });
    speed?.addEventListener('change', event => {
        state.playbackRate = Number(event.target.value) || 1;
        audio.playbackRate = state.playbackRate;
        saveAudioSettings();
    });
    render();
}

function setupMobileQueueSheet() {
    const sheet = document.querySelector('.player-right');
    const toggle = document.getElementById('mobile-queue-toggle');
    if (!sheet) return;
    const backdrop = document.createElement('button');
    backdrop.type = 'button';
    backdrop.className = 'mobile-queue-backdrop';
    backdrop.setAttribute('aria-label', t('player.closeQueue'));
    backdrop.dataset.i18nAttr = 'aria-label:player.closeQueue';
    sheet.parentElement?.insertBefore(backdrop, sheet);
    const isMobile = () => window.matchMedia('(max-width: 900px)').matches;
    const closeSheet = () => {
        sheet?.classList.remove('queue-sheet-open');
        document.body.classList.remove('mobile-queue-open');
        toggle?.setAttribute('aria-expanded', 'false');
        setText(toggle?.querySelector('span'), 'player.queue');
    };
    const openSheet = () => {
        if (!sheet || !isMobile()) return;
        sheet.classList.add('queue-sheet-open');
        document.body.classList.add('mobile-queue-open');
        toggle?.setAttribute('aria-expanded', 'true');
        setText(toggle?.querySelector('span'), 'player.player');
        requestAnimationFrame(() => {
            const queuePanel = document.getElementById('queue-panel');
            const queueList = document.getElementById('queue-container');
            queuePanel?.setAttribute('tabindex', '-1');
            queuePanel?.focus({ preventScroll: true });
            queueList?.scrollTo({ top: 0 });
        });
    };
    const toggleSheet = () => {
        if (!sheet || !isMobile()) return;
        if (sheet.classList.contains('queue-sheet-open')) closeSheet();
        else openSheet();
    };
    toggle?.setAttribute('aria-expanded', 'false');
    toggle?.setAttribute('aria-controls', 'queue-panel');
    toggle?.addEventListener('click', toggleSheet);
    backdrop.addEventListener('click', closeSheet);
    window.addEventListener('resize', () => { if (!isMobile()) closeSheet(); });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') closeSheet();
    });

    let startY = 0, currentY = 0, dragging = false;
    const canStartSheetDrag = event => {
        if (!state.mobileQueueSwipe || !isMobile() || !sheet.classList.contains('queue-sheet-open')) return false;
        if (event.target.closest('button, input, select, textarea, .queue-item')) return false;
        const scroller = event.target.closest('.queue-list, .lyrics-list');
        return !scroller || scroller.scrollTop <= 0;
    };
    sheet.addEventListener('pointerdown', event => {
        if (!canStartSheetDrag(event)) return;
        dragging = true;
        startY = event.clientY;
        currentY = event.clientY;
        sheet.setPointerCapture?.(event.pointerId);
        sheet.classList.add('queue-sheet-dragging');
    });
    sheet.addEventListener('pointermove', event => {
        if (!dragging) return;
        currentY = event.clientY;
        const offset = Math.max(0, currentY - startY);
        if (offset > 8) event.preventDefault();
        sheet.style.setProperty('--queue-drag-offset', `${offset}px`);
    });
    const finishDrag = () => {
        if (!dragging) return;
        const offset = Math.max(0, currentY - startY);
        sheet.classList.remove('queue-sheet-dragging');
        sheet.style.removeProperty('--queue-drag-offset');
        dragging = false;
        if (offset > 90) closeSheet();
    };
    sheet.addEventListener('pointerup', finishDrag);
    sheet.addEventListener('pointercancel', finishDrag);
    document.addEventListener('mobile-queue-close', closeSheet);
}

function setupSessionStore() {
    const volumeBar = document.getElementById('volume-bar');
    let restoring = true, lastSave = 0;
    const save = () => {
        if (restoring || !state.currentTrack) return;
        try {
            localStorage.setItem(SESSION_KEY, JSON.stringify({
                queue: state.queue, original: state.originalQueue, index: state.currentIndex,
                time: audio.currentTime || 0, volume: audio.volume,
                shuffle: state.isShuffle, repeat: state.repeatMode
            }));
        } catch { /* a böngésző nem engedi a mentést */ }
    };
    audio.addEventListener('timeupdate', () => { const now = Date.now(); if (now - lastSave > 3000) { lastSave = now; save(); } });
    audio.addEventListener('pause', save);
    audio.addEventListener('volumechange', save);
    document.addEventListener('trackchange', save);
    window.addEventListener('pagehide', save);

    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SESSION_KEY)); } catch { /* nincs mentett állapot */ }
    const track = saved && Array.isArray(saved.queue) ? saved.queue[saved.index] : null;
    if (!track || typeof track.title !== 'string') { restoring = false; return; }

    state.queue = saved.queue;
    state.originalQueue = Array.isArray(saved.original) ? saved.original : [...saved.queue];
    state.currentIndex = saved.index;
    state.currentTrack = track;
    state.repeatMode = ['off', 'all', 'one'].includes(saved.repeat) ? saved.repeat : 'off';
    state.isShuffle = !!saved.shuffle;
    document.getElementById('btn-shuffle').classList.toggle('active', state.isShuffle);
    document.getElementById('btn-repeat').classList.toggle('active', state.repeatMode !== 'off');
    if (typeof saved.volume === 'number') setTimeout(() => {
        volumeBar.value = saved.volume; volumeBar.dispatchEvent(new Event('input'));
    }, 0);
    const src = track.url || 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3';
    audio.crossOrigin = isSameOrigin(src) ? 'anonymous' : null;
    audio.src = src;
    audio.addEventListener('loadedmetadata', () => {
        if (saved.time > 0 && saved.time < audio.duration) audio.currentTime = saved.time;
        restoring = false;
    }, { once: true });
    audio.addEventListener('error', () => { restoring = false; }, { once: true });
    updatePlayerUI(track);
    setPlayIcon(false);
    state.isPlaying = false;
    renderQueue();
    updateLikeButtonUI();
}

function openSaveQueueModal() {
    if (!localStorage.getItem('token')) {
        showToast(t('error.loginRequired'));
        navigateToAuth();
        return;
    }
    if (!state.queue.length) {
        showToast(t('queue.empty'));
        return;
    }

    const modal = document.getElementById('save-queue-modal');
    const input = document.getElementById('save-queue-name');
    const hint = document.getElementById('save-queue-hint');
    if (!modal || !input) return;
    input.value = t('player.queueDefaultName');
    if (hint) hint.textContent = t('player.saveQueueHint', { count: state.queue.length });
    modal.classList.add('active');
    setTimeout(() => { input.focus(); input.select(); }, 50);
}

function closeSaveQueueModal() {
    document.getElementById('save-queue-modal')?.classList.remove('active');
}

async function saveQueueAsPlaylist() {
    const input = document.getElementById('save-queue-name');
    const button = document.getElementById('confirm-save-queue');
    const songs = [...state.queue];
    if (!songs.length) {
        showToast(t('queue.empty'));
        return;
    }

    const name = input?.value.trim() || t('player.queueDefaultName');
    if (button) button.disabled = true;
    const playlist = await api.createPlaylist(name, '');
    if (!playlist) {
        if (button) button.disabled = false;
        showToast(t('toast.queueSaveFailed'));
        return;
    }

    let added = 0;
    for (const song of songs) {
        if (!song?.id) continue;
        const result = await api.addSongToPlaylist(playlist.id, song.id);
        if (result) added++;
    }

    if (button) button.disabled = false;
    closeSaveQueueModal();
    await loadPlaylistsData();
    showToast(t('toast.queueSaved', { name: playlist.name, count: added }));
}

function clearQueue() {
    if (!state.queue.length) {
        showToast(t('queue.empty'));
        return;
    }
    if (!window.confirm(t('player.clearQueueConfirm'))) return;

    state.queue = state.currentTrack ? [state.currentTrack] : [];
    state.originalQueue = [...state.queue];
    state.currentIndex = 0;
    renderQueue();
    document.dispatchEvent(new CustomEvent('trackchange', { detail: state.currentTrack }));
    showToast(t('player.queueCleared'));
}

function setupQueueTools() {
    document.getElementById('queue-save-btn')?.addEventListener('click', openSaveQueueModal);
    document.getElementById('queue-clear-btn')?.addEventListener('click', clearQueue);
    document.getElementById('close-save-queue')?.addEventListener('click', closeSaveQueueModal);
    document.getElementById('cancel-save-queue')?.addEventListener('click', closeSaveQueueModal);
    document.getElementById('confirm-save-queue')?.addEventListener('click', saveQueueAsPlaylist);
    document.getElementById('save-queue-name')?.addEventListener('keydown', event => {
        if (event.key === 'Enter') saveQueueAsPlaylist();
    });
}

function setupSleepTimer() {
    const btn = document.getElementById('btn-sleep'), label = document.getElementById('sleep-label');
    const volumeBar = document.getElementById('volume-bar');
    if (!btn) return;
    const steps = [0, 15, 30, 60];
    let step = 0, tick = null, endAt = 0;
    const stop = () => { clearInterval(tick); tick = null; label.textContent = ''; btn.classList.remove('active'); };
    btn.addEventListener('click', () => {
        stop();
        step = (step + 1) % steps.length;
        if (!steps[step]) { showToast(t('toast.sleepOff')); return; }
        endAt = Date.now() + steps[step] * 60000;
        btn.classList.add('active');
        showToast(t('toast.sleepSet', { min: steps[step] }));
        tick = setInterval(() => {
            const left = endAt - Date.now();
            label.textContent = `${Math.max(1, Math.ceil(left / 60000))}${currentLanguage === 'hu' ? 'p' : 'm'}`;
            const base = parseFloat(volumeBar.value);
            if (left <= 0) { audio.pause(); audio.volume = base; stop(); step = 0; showToast(t('toast.goodNight')); }
            else if (left <= 10000) audio.volume = base * left / 10000;
        }, 1000);
    });
}

function setupVisualizer() {
    const canvas = document.getElementById('visualizer');
    if (!canvas) return;
    const ctx = canvas.getContext('2d'), root = document.documentElement;
    const fake = new Array(48).fill(0);
    let graph = null, data = null, connectedUrl = '';

    function applyGraphRouting() {
        if (!graph?.source) return;
        try {
            graph.source.disconnect();
            graph.compressor.disconnect();
            graph.analyser.disconnect();
        } catch { /* lehet, hogy még nincs minden node kapcsolva */ }
        if (state.normalizeAudio) {
            graph.source.connect(graph.compressor);
            graph.compressor.connect(graph.analyser);
        } else {
            graph.source.connect(graph.analyser);
        }
        graph.analyser.connect(graph.ac.destination);
    }

    function connect() {
        const url = audio.currentSrc || audio.src || '';
        if (!url || !isSameOrigin(url) || graph?.source) return;
        try {
            const ac = new (window.AudioContext || window.webkitAudioContext)();
            const source = ac.createMediaElementSource(audio);
            const compressor = ac.createDynamicsCompressor();
            compressor.threshold.value = -24;
            compressor.knee.value = 30;
            compressor.ratio.value = 8;
            compressor.attack.value = 0.006;
            compressor.release.value = 0.22;
            const analyser = ac.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.78;
            graph = { ac, source, compressor, analyser };
            applyGraphRouting();
            connectedUrl = url;
            data = new Uint8Array(analyser.frequencyBinCount);
            audio.addEventListener('play', () => ac.resume());
            ac.resume();
        } catch {
            graph = null;
        }
    }

    document.addEventListener('audio-settings-change', applyGraphRouting);

    document.addEventListener('trackchange', () => {
        if (!graph?.source) connect();
    });

    (function frame() {
        requestAnimationFrame(frame);
        const w = canvas.width, h = canvas.height;
        ctx.clearRect(0, 0, w, h);
        if (root.dataset.visualizer !== 'bars' || root.dataset.musicPlaying !== 'true' || !designAnimationsEnabled()) return;
        if (!graph?.source) connect();
        if (graph?.analyser) graph.analyser.getByteFrequencyData(data);
        const styles = getComputedStyle(root);
        const primary = styles.getPropertyValue('--accent-primary').trim() || '#38bdf8';
        const secondary = styles.getPropertyValue('--accent-secondary').trim() || '#06b6d4';
        const gradient = ctx.createLinearGradient(0, 0, w, 0);
        gradient.addColorStop(0, primary);
        gradient.addColorStop(0.55, secondary);
        gradient.addColorStop(1, primary);
        ctx.fillStyle = gradient;
        ctx.shadowColor = primary;
        ctx.shadowBlur = 12;
        const n = fake.length, bw = w / n;
        for (let i = 0; i < n; i++) {
            let v;
            if (graph?.analyser) {
                const lowBias = Math.pow(i / n, 0.75);
                v = data[Math.floor(lowBias * data.length * 0.92)] / 255;
            } else {
                const pulse = 0.3 + Math.sin(performance.now() / 140 + i * 0.55) * 0.18;
                fake[i] += (pulse - fake[i]) * 0.18;
                v = fake[i];
            }
            const bh = Math.max(4, Math.pow(v, 0.78) * h);
            const x = i * bw + 2;
            const radius = Math.min(6, (bw - 4) / 2);
            const barWidth = Math.max(2, bw - 4);
            if (ctx.roundRect) {
                ctx.beginPath();
                ctx.roundRect(x, h - bh, barWidth, bh, radius);
                ctx.fill();
            } else {
                ctx.fillRect(x, h - bh, barWidth, bh);
            }
        }
        ctx.shadowBlur = 0;
    })();
}

document.addEventListener('DOMContentLoaded', () => {
    setupPlaybackSync();
    setupMediaSession();
    setupAudioSettings();
    setupShortcuts();
    setupSettingsTabs();
    setupMobileQueueSheet();
    setupQueueTools();
    setupSleepTimer();
    setupVisualizer();
    renderRecentSearches();
    setupSessionStore();
});
/* ==========================================================================
   HALLGATÁSI ELŐZMÉNY (v2)
   Egy lejátszási munkamenet 15 másodpercenként küld egy összesített eseményt,
   így a hallgatott idő pontosan gyűlik, a lejátszások száma viszont nem
   duzzad fel minden egyes kéréssel.
   ========================================================================== */
const listenSession = { songId: null, sessionId: null, seconds: 0, lastTime: 0 };

function startListenSession(track) {
    flushListenSession();
    listenSession.songId = track?.id ?? null;
    listenSession.sessionId = window.crypto?.randomUUID
        ? crypto.randomUUID()
        : `s-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    listenSession.seconds = 0;
    listenSession.lastTime = audio.currentTime || 0;
}

function accumulateListening() {
    if (!listenSession.songId || audio.paused) {
        listenSession.lastTime = audio.currentTime;
        return;
    }

    const now = audio.currentTime;
    const delta = now - listenSession.lastTime;
    listenSession.lastTime = now;

    // Keresés/ugrás során keletkező nagy ugrásokat nem számoljuk bele.
    if (delta > 0 && delta < 3) listenSession.seconds += delta;
    if (listenSession.seconds >= 15) flushListenSession();
}

function flushListenSession() {
    if (!listenSession.songId || listenSession.seconds < 1) {
        listenSession.seconds = 0;
        return;
    }

    const seconds = Math.min(600, Math.round(listenSession.seconds));
    listenSession.seconds = 0;
    if (!localStorage.getItem('token') || seconds < 1) return;

    api.trackListen({
        songId: listenSession.songId,
        sessionId: listenSession.sessionId,
        seconds
    });
}

function setupListenTracking() {
    if (!audio) return;
    audio.addEventListener('timeupdate', accumulateListening);
    audio.addEventListener('seeking', () => { listenSession.lastTime = audio.currentTime; });
    audio.addEventListener('pause', flushListenSession);
    audio.addEventListener('ended', flushListenSession);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) flushListenSession();
    });
    window.addEventListener('pagehide', flushListenSession);
}
