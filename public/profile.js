/* ==========================================================================
   PROFIL OLDAL – statisztikák, feltöltések, kedvencek, előzmények
   ========================================================================== */

let currentProfile = null;

const PROFILE_ICONS = {
    minutes: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    plays: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    uploads: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>',
    favorites: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l8.72-8.72 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
    playlists: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h10M4 18h16"/><path d="M20 15v-4l-3 1.5"/></svg>',
    streak: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3c1.5 4-2 5-2 8a4 4 0 0 0 8 0c0-2-1-3.5-2-4.5 0 2-1 3-2 3 1-3 0-5-2-6.5z"/><path d="M8 21h8"/></svg>',
    trash: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>',
    edit: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>'
};

function profileLocale() {
    return getLanguage() === 'hu' ? 'hu-HU' : 'en-US';
}

function parseServerDate(value) {
    if (!value) return new Date();
    if (/Z$|[+-]\d\d:\d\d$/.test(value)) return new Date(value);
    return new Date(`${String(value).replace(' ', 'T')}Z`);
}

function formatPlaytime(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    if (total < 60) return t('time.seconds', { value: total });
    const minutes = Math.round(total / 60);
    if (minutes < 60) return t('time.minutes', { value: minutes });
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? t('time.hoursMinutes', { h: hours, m: rest }) : t('time.hours', { value: hours });
}

function formatProfileDate(value) {
    return new Intl.DateTimeFormat(profileLocale(), { year: 'numeric', month: 'long' }).format(parseServerDate(value));
}

function formatUploadDate(value) {
    return new Intl.DateTimeFormat(profileLocale(), { year: 'numeric', month: 'short', day: 'numeric' }).format(parseServerDate(value));
}

function relativeTime(value) {
    const diff = (parseServerDate(value).getTime() - Date.now()) / 1000;
    const formatter = new Intl.RelativeTimeFormat(profileLocale(), { numeric: 'auto' });
    const absolute = Math.abs(diff);
    if (absolute < 60) return formatter.format(Math.round(diff), 'second');
    if (absolute < 3600) return formatter.format(Math.round(diff / 60), 'minute');
    if (absolute < 86400) return formatter.format(Math.round(diff / 3600), 'hour');
    if (absolute < 86400 * 30) return formatter.format(Math.round(diff / 86400), 'day');
    return formatter.format(Math.round(diff / (86400 * 30)), 'month');
}

function initialsFor(name) {
    return String(name || '?').trim().slice(0, 2).toUpperCase();
}

function profileElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function showProfileEmpty(container, key) {
    const tag = container.tagName === 'OL' ? 'li' : 'div';
    container.replaceChildren(profileElement(tag, 'profile-empty', t(key)));
}

function playProfileSong(song, queue) {
    if (!song) return;
    navigateToPage('player-page');
    playTrack(song, Array.isArray(queue) ? queue : [song]);
    showToast(t('toast.playing', { title: song.title }));
}

function createProfileSongRow(song, { queue, meta, onDelete, onEdit } = {}) {
    const row = profileElement('div', 'profile-row');
    const play = () => playProfileSong(song, queue);
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.addEventListener('click', play);
    row.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            play();
        }
    });

    const cover = document.createElement('img');
    cover.className = 'profile-row-cover';
    cover.src = coverUrl(song);
    cover.alt = '';
    cover.loading = 'lazy';

    const details = profileElement('div', 'profile-row-details');
    const artist = profileElement('span', `profile-row-subtitle${song.artist ? ' artist-link' : ''}`, song.artist || '');
    if (song.artist) {
        artist.dataset.artist = song.artist;
        artist.tabIndex = 0;
        artist.setAttribute('role', 'link');
    }
    details.append(
        profileElement('span', 'profile-row-title', song.title || ''),
        artist
    );

    row.append(cover, details);

    if (song.has_lyrics) {
        row.append(profileElement('span', 'profile-badge profile-badge-inline', t('profile.lrcBadge')));
    }

    if (meta) row.append(profileElement('span', 'profile-row-meta', meta));

    if (onEdit) {
        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.className = 'profile-icon-btn';
        editButton.title = t('song.edit');
        editButton.setAttribute('aria-label', `${t('song.edit')}: ${song.title}`);
        editButton.innerHTML = PROFILE_ICONS.edit;
        editButton.addEventListener('click', event => {
            event.stopPropagation();
            onEdit(song);
        });
        row.append(editButton);
    }

    if (onDelete) {
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'profile-icon-btn danger';
        deleteButton.title = t('profile.deleteSong');
        deleteButton.setAttribute('aria-label', `${t('profile.deleteSong')}: ${song.title}`);
        deleteButton.innerHTML = PROFILE_ICONS.trash;
        deleteButton.addEventListener('click', event => {
            event.stopPropagation();
            onDelete(song);
        });
        row.append(deleteButton);
    }

    return row;
}

function renderProfileStats(stats) {
    const container = document.getElementById('profile-stats');
    if (!container) return;

    const cards = [
        { key: 'minutes', label: 'profile.stats.minutes', value: formatPlaytime(stats.seconds_listened) },
        { key: 'plays', label: 'profile.stats.plays', value: String(stats.plays) },
        { key: 'uploads', label: 'profile.stats.uploads', value: String(stats.uploads) },
        { key: 'favorites', label: 'profile.stats.favorites', value: String(stats.favorites) },
        { key: 'playlists', label: 'profile.stats.playlists', value: String(stats.playlists) },
        {
            key: 'streak',
            label: 'profile.stats.streak',
            value: t('profile.stats.streakValue', { count: stats.streak })
        }
    ];

    container.replaceChildren(...cards.map(card => {
        const element = profileElement('div', 'profile-stat');
        const icon = profileElement('span', 'profile-stat-icon');
        icon.innerHTML = PROFILE_ICONS[card.key] || '';
        const value = profileElement('span', 'profile-stat-value', card.value);
        const label = profileElement('span', 'profile-stat-label', t(card.label));
        label.dataset.i18n = card.label;
        element.append(icon, value, label);
        return element;
    }));
}

function renderProfileActivity(daily) {
    const chart = document.getElementById('profile-chart');
    const total = document.getElementById('profile-activity-total');
    if (!chart) return;

    const seconds = daily.reduce((sum, day) => sum + (day.seconds || 0), 0);
    if (total) total.textContent = t('profile.activityTotal', { minutes: Math.round(seconds / 60) });

    if (!daily.some(day => day.seconds > 0)) {
        showProfileEmpty(chart, 'profile.emptyActivity');
        return;
    }

    const max = Math.max(...daily.map(day => day.seconds), 1);
    const weekdayFormatter = new Intl.DateTimeFormat(profileLocale(), { weekday: 'short' });
    chart.replaceChildren(...daily.map(day => {
        const column = profileElement('div', 'profile-chart-column');
        const barArea = profileElement('div', 'profile-chart-bar-area');
        const bar = profileElement('div', 'profile-chart-bar');
        const ratio = (day.seconds || 0) / max;
        bar.style.height = `${Math.max(4, ratio * 100)}%`;
        bar.classList.toggle('is-empty', !day.seconds);
        bar.title = `${formatUploadDate(day.date)}: ${formatPlaytime(day.seconds)}`;
        barArea.append(bar);

        const label = profileElement(
            'span',
            'profile-chart-label',
            weekdayFormatter.format(parseServerDate(day.date))
        );
        const value = profileElement('span', 'profile-chart-value', day.seconds ? formatPlaytime(day.seconds) : '');
        column.append(value, barArea, label);
        return column;
    }));
}

function renderTopArtists(artists) {
    const list = document.getElementById('profile-top-artists');
    if (!list) return;
    if (!artists.length) {
        showProfileEmpty(list, 'profile.emptyActivity');
        list.classList.add('is-empty');
        return;
    }
    list.classList.remove('is-empty');

    list.replaceChildren(...artists.map((artist, index) => {
        const item = profileElement('li', 'profile-rank-item artist-link');
        item.tabIndex = 0;
        item.dataset.artist = artist.artist;
        const position = profileElement('span', 'profile-rank-number', String(index + 1));
        const details = profileElement('div', 'profile-rank-details');
        details.append(
            profileElement('span', 'profile-rank-title', artist.artist),
            profileElement('span', 'profile-rank-subtitle', `${t('profile.plays', { count: artist.plays })} · ${formatPlaytime(artist.seconds)}`)
        );
        item.append(position, details);
        return item;
    }));
}

function renderTopSongs(songs) {
    const list = document.getElementById('profile-top-songs');
    if (!list) return;
    if (!songs.length) {
        showProfileEmpty(list, 'profile.emptyActivity');
        list.classList.add('is-empty');
        return;
    }
    list.classList.remove('is-empty');

    list.replaceChildren(...songs.map((song, index) => {
        const item = profileElement('li', 'profile-rank-item');
        const button = profileElement('button', 'profile-rank-button');
        button.type = 'button';
        const position = profileElement('span', 'profile-rank-number', String(index + 1));
        const cover = document.createElement('img');
        cover.className = 'profile-rank-cover';
        cover.src = coverUrl(song);
        cover.alt = '';
        const details = profileElement('div', 'profile-rank-details');
        details.append(
            profileElement('span', 'profile-rank-title', song.title || ''),
            profileElement('span', 'profile-rank-subtitle', `${t('profile.plays', { count: song.plays })} · ${formatPlaytime(song.seconds)}`)
        );
        button.append(position, cover, details);
        button.addEventListener('click', () => playProfileSong(song, songs));
        item.append(button);
        return item;
    }));
}

function renderRecentListens(listens) {
    const container = document.getElementById('profile-recent');
    if (!container) return;
    if (!listens.length) {
        showProfileEmpty(container, 'profile.emptyRecent');
        return;
    }

    container.replaceChildren(...listens.map(song => createProfileSongRow(song, {
        queue: listens,
        meta: `${relativeTime(song.played_at)} · ${formatPlaytime(song.seconds_listened)}`
    })));
}

function deleteSong(song) {
    if (!confirm(t('profile.deleteConfirm', { title: song.title }))) return;

    api.deleteSong(song.id).then(result => {
        if (!result) {
            showToast(t('profile.deleteFailed'));
            return;
        }

        if (state.currentTrack?.id === song.id) {
            audio.pause();
            state.isPlaying = false;
            state.currentTrack = null;
        }

        state.queue = state.queue.filter(item => item.id !== song.id);
        state.originalQueue = state.originalQueue.filter(item => item.id !== song.id);
        renderQueue();

        showToast(t('profile.deleted', { title: song.title }));
        loadProfile();
        loadHomePageData();
    });
}

function renderUploads(songs) {
    const container = document.getElementById('profile-uploads');
    const count = document.getElementById('profile-uploads-count');
    if (!container) return;
    if (count) count.textContent = String(songs.length);
    if (!songs.length) {
        showProfileEmpty(container, 'profile.emptyUploads');
        return;
    }

    const own = !currentProfile?.publicView;
    container.replaceChildren(...songs.map(song => createProfileSongRow(song, {
        queue: songs,
        meta: t('profile.uploadedOn', { date: formatUploadDate(song.created_at) }),
        onEdit: own ? openSongEdit : undefined,
        onDelete: own ? deleteSong : undefined
    })));
}

function renderLikedSongs(songs) {
    const container = document.getElementById('profile-likes');
    const count = document.getElementById('profile-likes-count');
    if (!container) return;
    if (count) count.textContent = String(songs.length);
    if (!songs.length) {
        showProfileEmpty(container, 'profile.emptyLikes');
        return;
    }
    container.replaceChildren(...songs.map(song => createProfileSongRow(song, { queue: songs })));
}

function renderProfilePlaylists(playlists) {
    const container = document.getElementById('profile-playlists');
    if (!container) return;
    if (!playlists.length) {
        showProfileEmpty(container, 'profile.emptyPlaylists');
        return;
    }

    container.replaceChildren(...playlists.map(playlist => {
        const button = profileElement('button', 'profile-chip');
        button.type = 'button';
        if (playlist.cover) {
            const cover = document.createElement('img');
            cover.src = playlist.cover;
            cover.alt = '';
            button.append(cover);
        } else {
            button.append(profileElement('span', 'profile-chip-initial', initialsFor(playlist.name)));
        }
        const details = profileElement('span', 'profile-chip-details');
        details.append(
            profileElement('span', 'profile-chip-title', playlist.name),
            profileElement('span', 'profile-chip-subtitle', t('playlist.songs', { count: playlist.song_count }))
        );
        button.append(details);
        if (!currentProfile?.publicView) {
            button.addEventListener('click', () => {
                navigateToPage('playlist-page');
                loadPlaylistsData();
            });
        }
        return button;
    }));
}

function renderProfile(profile) {
    currentProfile = profile;
    const isPublic = Boolean(profile.publicView);
    if (!isPublic) state.me = profile;

    const username = document.getElementById('profile-username');
    const avatar = document.getElementById('profile-avatar');
    const meta = document.getElementById('profile-meta');
    const bio = document.getElementById('profile-bio');
    const adminBadge = document.getElementById('profile-admin-badge');

    if (username) username.textContent = profile.user.username;
    if (avatar) avatar.textContent = initialsFor(profile.user.username);
    if (meta) meta.textContent = t('profile.memberSince', { date: formatProfileDate(profile.user.created_at) });
    if (bio) {
        bio.textContent = profile.user.bio || t('profile.noBio');
        bio.classList.toggle('is-empty', !profile.user.bio);
    }
    if (adminBadge) adminBadge.hidden = !profile.user.is_admin;

    const publicBadge = document.getElementById('profile-public-badge');
    if (publicBadge) publicBadge.hidden = !isPublic;

    const uploadsTitle = document.getElementById('profile-uploads-title');
    if (uploadsTitle) setText(uploadsTitle, isPublic ? 'profile.uploadsPublic' : 'profile.uploads');
    const likesTitle = document.getElementById('profile-likes-title');
    if (likesTitle) setText(likesTitle, isPublic ? 'profile.likedPublic' : 'profile.liked');
    const playlistsTitle = document.getElementById('profile-playlists-title');
    if (playlistsTitle) setText(playlistsTitle, isPublic ? 'profile.playlistsPublic' : 'profile.playlists');

    const editBio = document.getElementById('edit-bio-btn');
    const recap = document.getElementById('download-recap-btn');
    const copyLink = document.getElementById('copy-profile-link-btn');
    const changePassword = document.getElementById('change-password-btn');
    if (editBio) editBio.hidden = isPublic;
    if (recap) recap.hidden = isPublic;
    if (copyLink) copyLink.hidden = isPublic;
    if (changePassword) changePassword.hidden = isPublic;

    renderProfileStats(profile.stats);
    renderProfileActivity(profile.daily);
    renderTopArtists(profile.top_artists);
    renderTopSongs(profile.top_songs);
    renderRecentListens(profile.recent_listens);
    renderUploads(profile.uploaded_songs);
    renderProfilePlaylists(profile.playlists);
    renderLikedSongs(profile.favorite_songs || (isPublic ? [] : state.favoriteSongs || []));
    renderAdminSongs(profile);
}

async function renderAdminSongs(profile) {
    const card = document.getElementById('profile-admin-card');
    if (!card) return;
    const show = !profile.publicView && profile.user.is_admin;
    card.hidden = !show;
    if (!show) return;

    const songs = await api.getSongs();
    const container = document.getElementById('profile-admin-songs');
    const count = document.getElementById('profile-admin-count');
    if (!container) return;
    if (count) count.textContent = songs ? String(songs.length) : '';
    if (!songs || !songs.length) {
        showProfileEmpty(container, 'admin.empty');
        return;
    }

    container.replaceChildren(...songs.slice(0, 100).map(song => createProfileSongRow(song, {
        queue: songs,
        meta: `${song.uploader || t('admin.unknownUploader')} · ${formatUploadDate(song.created_at)}`,
        onEdit: openSongEdit,
        onDelete: deleteSong
    })));
}

function clearLocalSession() {
    localStorage.removeItem('token');
    localStorage.removeItem('username');
    state.favoriteIds = new Set();
    state.favoriteSongs = [];
    state.me = null;
    if (typeof updateAccountUI === 'function') updateAccountUI();
}

async function loadProfile() {
    const guest = document.getElementById('profile-guest');
    const content = document.getElementById('profile-content');
    if (!document.getElementById('profile-page')) return;

    const publicName = new URLSearchParams(location.search).get('u');
    if (!localStorage.getItem('token') && !publicName) {
        if (guest) guest.hidden = false;
        if (content) content.hidden = true;
        return;
    }

    let profile;
    if (publicName) {
        profile = await api.getPublicProfile(publicName);
        if (!profile) {
            if (guest) guest.hidden = true;
            if (content) content.hidden = true;
            showToast(t('profile.notFound'));
            return;
        }
    } else {
        try {
            profile = await api.getMe();
        } catch (error) {
            if (error.status === 401 || error.status === 403) {
                clearLocalSession();
                if (guest) guest.hidden = false;
                if (content) content.hidden = true;
                showToast(t('error.sessionExpired'));
            } else {
                showToast(t('profile.loadFailed'));
            }
            return;
        }
    }

    if (guest) guest.hidden = true;
    if (content) content.hidden = false;

    if (!profile.publicView) {
        const favorites = await api.getFavorites();
        if (favorites) {
            state.favoriteSongs = favorites;
            state.favoriteIds = new Set(favorites.map(song => song.id));
            updateLikeButtonUI();
        }
    }

    renderProfile(profile);
}

function openProfile() {
    document.getElementById('account-menu')?.classList.remove('show');
    if (new URLSearchParams(location.search).has('u')) {
        history.replaceState({}, '', 'index.html');
    }
    navigateToPage('profile-page');
    loadProfile();
}

function viewUploader(username) {
    if (!username) return;
    history.pushState({}, '', `index.html?u=${encodeURIComponent(username)}`);
    navigateToPage('profile-page');
    loadProfile();
}

window.viewUploader = viewUploader;

function setupBioEditor() {
    const modal = document.getElementById('bio-modal');
    const input = document.getElementById('bio-input');
    const openButton = document.getElementById('edit-bio-btn');
    if (!modal || !input || !openButton) return;

    const close = () => modal.classList.remove('active');
    const open = () => {
        input.value = currentProfile?.user?.bio || '';
        modal.classList.add('active');
        input.focus();
    };

    openButton.addEventListener('click', open);
    document.getElementById('close-bio-modal')?.addEventListener('click', close);
    document.getElementById('cancel-bio-btn')?.addEventListener('click', close);
    input.addEventListener('keydown', event => {
        if (event.key === 'Escape') close();
    });

    document.getElementById('save-bio-btn')?.addEventListener('click', async event => {
        const button = event.currentTarget;
        button.disabled = true;
        const profile = await api.updateBio(input.value);
        button.disabled = false;

        if (!profile) {
            showToast(t('profile.bioFailed'));
            return;
        }
        renderProfile(profile);
        renderLikedSongs(state.favoriteSongs || []);
        showToast(t('profile.bioSaved'));
        close();
    });
}

document.addEventListener('DOMContentLoaded', () => {
    setupBioEditor();
    if (localStorage.getItem('username')) {
        const display = document.getElementById('user-display-name');
        if (display) setPlain(display, localStorage.getItem('username'));
    }
});

document.addEventListener('musik:languagechange', () => {
    if (currentProfile && document.getElementById('profile-page')?.classList.contains('active')) {
        renderProfile(currentProfile);
    }
});

window.openProfile = openProfile;
window.loadProfile = loadProfile;
