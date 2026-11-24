/* ==========================================================================
   PLAYLIST IMPORT – metadata import with library matching
   Accepts pasted track lists and CSV / M3U / JSON exports. Audio is never
   downloaded from another service; unmatched tracks are offered for upload.
   ========================================================================== */

let importTracks = [];

function normalizeImportKey(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

function dedupeImportTracks(tracks) {
    const seen = new Set();
    const result = [];
    for (const track of tracks) {
        const title = String(track?.title || '').trim().slice(0, 200);
        const artist = String(track?.artist || '').trim().slice(0, 200);
        const album = String(track?.album || '').trim().slice(0, 200);
        if (!title) continue;
        const key = normalizeImportKey(`${title}|${artist}`);
        if (seen.has(key)) continue;
        seen.add(key);
        result.push({ title, artist, album });
        if (result.length >= 500) break;
    }
    return result;
}

function parsePlainImportTrack(line) {
    let value = String(line || '').replace(/^\uFEFF/, '').trim();
    if (!value || value.startsWith('#')) return null;

    value = value.replace(/^\s*\d+[.)]\s*/, '').replace(/^[-*•]\s*/, '').trim();
    if (!value) return null;

    if (value.includes('\t')) {
        const cells = value.split('\t').map(cell => cell.trim()).filter(Boolean);
        if (cells.length >= 2) return { title: cells[0], artist: cells[1] };
        return { title: cells[0] || value, artist: '' };
    }

    const byIndex = value.toLowerCase().lastIndexOf(' by ');
    if (byIndex > 0) {
        return { title: value.slice(0, byIndex).trim(), artist: value.slice(byIndex + 4).trim() };
    }

    const dash = value.split(/\s+[-–—•]\s+/);
    if (dash.length > 1) {
        return { artist: dash[0].trim(), title: dash.slice(1).join(' - ').trim() };
    }

    return { title: value, artist: '' };
}

function parseCsvImportLine(line) {
    const cells = [];
    let value = '';
    let quoted = false;
    for (let index = 0; index < line.length; index++) {
        const character = line[index];
        if (quoted) {
            if (character === '"' && line[index + 1] === '"') {
                value += '"';
                index++;
            } else if (character === '"') {
                quoted = false;
            } else {
                value += character;
            }
        } else if (character === '"') {
            quoted = true;
        } else if (character === ',') {
            cells.push(value.trim());
            value = '';
        } else {
            value += character;
        }
    }
    cells.push(value.trim());
    return cells;
}

function trackFromJsonItem(item) {
    if (typeof item === 'string') return parsePlainImportTrack(item);
    if (!item || typeof item !== 'object') return null;

    const source = item.track || item.song || item;
    const title = source.title || source.name || source.trackName || source.track_name;
    let artist = source.artist || source.artistName || source.artist_name || '';
    if (!artist && Array.isArray(source.artists)) {
        artist = source.artists
            .map(value => (typeof value === 'string' ? value : value?.name))
            .filter(Boolean)
            .join(', ');
    }
    if (!title) return null;
    return { title: String(title), artist: String(artist || '') };
}

function parseJsonImportTracks(text) {
    try {
        const data = JSON.parse(text);
        const items = Array.isArray(data)
            ? data
            : data.items || data.tracks || data.songs;
        if (!Array.isArray(items)) return null;
        return items.map(trackFromJsonItem).filter(Boolean);
    } catch {
        return null;
    }
}

function parseM3uImportTracks(text) {
    const tracks = [];
    let pending = null;
    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        if (/^#EXTINF:/i.test(line)) {
            pending = parsePlainImportTrack(line.slice(line.indexOf(',') + 1));
            continue;
        }
        if (line.startsWith('#')) continue;
        if (pending) {
            tracks.push(pending);
            pending = null;
            continue;
        }
        const filename = line.split(/[\\/]/).pop().replace(/\.[a-z0-9]{2,5}$/i, '');
        const parsed = parsePlainImportTrack(filename);
        if (parsed) tracks.push(parsed);
    }
    if (pending) tracks.push(pending);
    return tracks;
}

function parseCsvImportTracks(lines) {
    const header = parseCsvImportLine(lines[0]).map(cell => normalizeImportKey(cell));
    const titleIndex = header.findIndex(cell => ['track name', 'title', 'song', 'name', 'track'].includes(cell));
    const artistIndex = header.findIndex(cell => ['artist name s', 'artist name', 'artist', 'artists'].includes(cell));
    const albumIndex = header.findIndex(cell => ['album name', 'album'].includes(cell));
    if (titleIndex < 0 || artistIndex < 0) return null;

    return lines.slice(1).map(line => {
        const cells = parseCsvImportLine(line);
        return {
            title: cells[titleIndex] || '',
            artist: cells[artistIndex] || '',
            album: albumIndex >= 0 ? cells[albumIndex] || '' : ''
        };
    }).filter(track => track.title);
}

function parseImportTracks(text) {
    const source = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!source) return [];

    const jsonTracks = parseJsonImportTracks(source);
    if (jsonTracks) return dedupeImportTracks(jsonTracks);

    if (/^#EXTM3U|^#EXTINF/mi.test(source)) {
        return dedupeImportTracks(parseM3uImportTracks(source));
    }

    const lines = source.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!lines.length) return [];

    const csvTracks = parseCsvImportTracks(lines);
    if (csvTracks) return dedupeImportTracks(csvTracks);

    return dedupeImportTracks(lines.map(parsePlainImportTrack).filter(Boolean));
}

function renderImportPreview() {
    const textarea = document.getElementById('import-playlist-text');
    const preview = document.getElementById('import-preview');
    const run = document.getElementById('run-import-playlist');
    if (!textarea || !preview || !run) return;

    importTracks = parseImportTracks(textarea.value);
    run.disabled = importTracks.length === 0;

    if (!importTracks.length) {
        preview.hidden = true;
        preview.innerHTML = '';
        return;
    }

    preview.hidden = false;
    preview.innerHTML = `
        <strong>${escapeHtml(t('playlist.importPreview', { count: importTracks.length }))}</strong>
        <ul>${importTracks.slice(0, 5).map(track =>
            `<li>${escapeHtml(track.title)}${track.artist ? ` — ${escapeHtml(track.artist)}` : ''}</li>`
        ).join('')}</ul>
    `;
}

function openImportPlaylistModal() {
    const modal = document.getElementById('import-playlist-modal');
    if (!modal) return;

    const form = document.getElementById('import-playlist-form');
    const result = document.getElementById('import-playlist-result');
    const run = document.getElementById('run-import-playlist');
    if (form) form.hidden = false;
    if (result) { result.hidden = true; result.innerHTML = ''; }
    if (run) {
        run.hidden = false;
        run.disabled = true;
        setText(run, 'playlist.importRun');
    }
    document.getElementById('import-playlist-name').value = '';
    document.getElementById('import-playlist-text').value = '';
    document.getElementById('import-playlist-file').value = '';
    document.getElementById('import-preview').hidden = true;
    modal.classList.add('active');
    setTimeout(() => document.getElementById('import-playlist-name')?.focus(), 50);
}

function closeImportPlaylistModal() {
    document.getElementById('import-playlist-modal')?.classList.remove('active');
}

function showImportResult(result) {
    const form = document.getElementById('import-playlist-form');
    const box = document.getElementById('import-playlist-result');
    const run = document.getElementById('run-import-playlist');
    if (!box) return;

    if (form) form.hidden = true;
    if (run) run.hidden = true;
    box.hidden = false;

    const total = (result.songs?.length || 0) + (result.missing?.length || 0);
    box.innerHTML = `
        <h4>${escapeHtml(t('playlist.importReady'))}</h4>
        <p>${escapeHtml(t('playlist.importResult', {
            matched: result.matched_count || result.songs?.length || 0,
            total,
            missing: result.missing?.length || 0
        }))}</p>
        ${result.missing?.length ? `
            <div class="import-missing">
                <h5>${escapeHtml(t('playlist.importMissing'))}</h5>
                <div class="import-missing-list">
                    ${result.missing.map((track, index) => `
                        <div class="import-missing-item">
                            <span><strong>${escapeHtml(track.title)}</strong>${track.artist ? ` <span>${escapeHtml(track.artist)}</span>` : ''}</span>
                            <button type="button" data-import-missing="${index}" data-i18n="playlist.importMissingUpload">${escapeHtml(t('playlist.importMissingUpload'))}</button>
                        </div>
                    `).join('')}
                </div>
            </div>
        ` : ''}
        <div class="import-result-actions">
            <button type="button" class="modal-btn confirm" id="open-imported-playlist" data-i18n="playlist.importOpen">${escapeHtml(t('playlist.importOpen'))}</button>
        </div>
    `;

    box.querySelector('#open-imported-playlist')?.addEventListener('click', () => {
        closeImportPlaylistModal();
        openPlaylist(result.id);
    });

    box.querySelectorAll('[data-import-missing]').forEach(button => {
        button.addEventListener('click', () => {
            const track = result.missing[Number(button.dataset.importMissing)];
            if (track) openMissingTrackUpload(result.id, track);
        });
    });
}

function openMissingTrackUpload(playlistId, track) {
    window.pendingPlaylistImportUpload = { playlistId, title: track.title, artist: track.artist };
    closeImportPlaylistModal();

    const modal = document.getElementById('add-song-modal');
    if (!modal) return;
    document.getElementById('song-title-input').value = track.title || '';
    document.getElementById('song-artist-input').value = track.artist || '';
    document.getElementById('song-file-input').value = '';
    document.getElementById('song-cover-file-input').value = '';
    document.getElementById('song-lyrics-file-input').value = '';
    document.getElementById('upload-status').hidden = true;
    modal.classList.add('active');
    document.getElementById('song-file-input')?.focus();
}

function setupPlaylistImport() {
    const modal = document.getElementById('import-playlist-modal');
    if (!modal) return;

    document.getElementById('import-playlist-btn')?.addEventListener('click', openImportPlaylistModal);
    document.getElementById('close-import-playlist')?.addEventListener('click', closeImportPlaylistModal);
    document.getElementById('cancel-import-playlist')?.addEventListener('click', closeImportPlaylistModal);

    const textarea = document.getElementById('import-playlist-text');
    let timer = null;
    textarea?.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(renderImportPreview, 120);
    });

    document.getElementById('import-playlist-file')?.addEventListener('change', async event => {
        const file = event.target.files?.[0];
        if (!file) return;
        try {
            textarea.value = await file.text();
            const name = document.getElementById('import-playlist-name');
            if (name && !name.value.trim()) name.value = file.name.replace(/\.[^.]+$/, '').slice(0, 60);
            renderImportPreview();
        } catch {
            showToast(t('playlist.importFailed'));
        }
    });

    document.getElementById('run-import-playlist')?.addEventListener('click', async event => {
        const button = event.currentTarget;
        const tracks = parseImportTracks(textarea?.value || '');
        if (!tracks.length) {
            showToast(t('playlist.importEmpty'));
            return;
        }

        const name = document.getElementById('import-playlist-name').value.trim()
            || t('playlist.importDefaultName');
        button.disabled = true;
        setText(button, 'playlist.importing');

        const result = await api.importPlaylist(name, tracks);
        if (!result) {
            button.disabled = false;
            setText(button, 'playlist.importRun');
            showToast(t('playlist.importFailed'));
            return;
        }

        loadPlaylistsData();
        showImportResult(result);
        showToast(t('playlist.importCreated', { name: result.name }));
    });
}

document.addEventListener('DOMContentLoaded', setupPlaylistImport);
