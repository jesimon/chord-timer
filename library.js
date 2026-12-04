// Song library: sign-in, saving every song's progress to the server, history and search.
// Without the server (for example inside Claude), the app just runs on this device.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS = 'ct.';
  const SONG_KEY = 'ct-song-id', DIRTY_KEY = 'ct-dirty';
  const api = async (path, opts = {}) => {
    const r = await fetch('/api' + path, { credentials: 'same-origin', ...opts, headers: { ...(opts.body && !(opts.body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) } });
    let data = null; try { data = await r.json(); } catch (e) {}
    if (!r.ok) { const err = new Error((data && data.error) || 'Request failed'); err.status = r.status; err.data = data; throw err; }
    return data;
  };
  const lsKeys = () => { const k = []; for (let i = 0; i < localStorage.length; i++) { const x = localStorage.key(i); if (x && x.startsWith(LS)) k.push(x); } return k; };
  const snapshot = () => { const s = {}; lsKeys().forEach((k) => { s[k.slice(LS.length)] = localStorage.getItem(k); }); return s; };
  const restore = (state) => { lsKeys().forEach((k) => localStorage.removeItem(k)); Object.entries(state || {}).forEach(([k, v]) => { if (typeof v === 'string') localStorage.setItem(LS + k, v); }); };
  // IndexedDB holds this device's copy of the recording (same store the app uses)
  const idb = (() => {
    let dbp; const open = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('chordtimer', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
    const tx = async (mode, fn) => { try { const db = await open(); return await new Promise((res) => { const t = db.transaction('kv', mode); const q = fn(t.objectStore('kv')); t.oncomplete = () => res(q && q.result); t.onerror = () => res(null); }); } catch (e) { return null; } };
    return { get: (k) => tx('readonly', (s) => s.get(k)), set: (k, v) => tx('readwrite', (s) => s.put(v, k)), del: (k) => tx('readwrite', (s) => s.delete(k)) };
  })();

  let songId = null, title = '', timer = null, saving = false;
  const status = (t) => { const el = $('saveState'); if (el) el.textContent = t; };

  async function boot() {
    let server = false;
    try { const r = await fetch('/api/health', { cache: 'no-store' }); server = r.ok && (await r.json()).ok; } catch (e) {}
    if (!server) { window.startApp(); return; }
    try { const me = await api('/me'); start(me); }
    catch (e) { if (e.status === 401) gate(); else { window.startApp(); } }
  }

  // ---- sign in / create account ----
  function gate() {
    document.querySelectorAll('.wrap, .player').forEach((el) => (el.style.display = 'none'));
    const g = document.createElement('form'); g.className = 'gate';
    g.innerHTML = `<h1>Chord Timer</h1>
      <p class="muted" style="margin:0">Line up a chord chart with the lyrics the way the artist plays the song. Free to use. Sign in to keep your songs and pick up where you left off on any device.</p>
      <label class="small">Name<br><input id="gName" autocomplete="username" required></label>
      <label class="small">Password<br><input id="gPass" type="password" autocomplete="current-password" required></label>
      <button class="primary" id="gGo" type="submit">Sign in</button>
      <button type="button" id="gSwap">New here? Create an account</button>
      <div class="small" id="gMsg" role="alert"></div>`;
    document.body.prepend(g);
    let mode = 'login';
    $('gSwap').onclick = () => { mode = mode === 'login' ? 'signup' : 'login'; $('gGo').textContent = mode === 'login' ? 'Sign in' : 'Create account'; $('gSwap').textContent = mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'; $('gPass').autocomplete = mode === 'login' ? 'current-password' : 'new-password'; $('gMsg').textContent = ''; };
    g.onsubmit = async (e) => {
      e.preventDefault(); $('gMsg').textContent = '';
      try { const me = await api(mode === 'login' ? '/login' : '/signup', { method: 'POST', body: JSON.stringify({ name: $('gName').value, password: $('gPass').value }) }); g.remove(); document.querySelectorAll('.wrap, .player').forEach((el) => (el.style.display = '')); start(me); }
      catch (err) { $('gMsg').textContent = err.message; }
    };
  }

  // ---- open the right song, then start the app ----
  async function start(me) {
    $('libbar').hidden = false; $('userName').textContent = me.name;
    window.ctLib = lib;
    songId = +localStorage.getItem(SONG_KEY) || null;
    let song = null;
    if (songId) { try { song = (await api('/songs/' + songId)).song; } catch (e) { songId = null; } }
    if (!song) { // most recent song, or a brand-new one
      try { const list = await api('/songs'); if (list.songs[0]) { songId = list.songs[0].id; song = (await api('/songs/' + songId)).song; } } catch (e) {}
    }
    if (!song) { try { song = (await api('/songs', { method: 'POST', body: JSON.stringify({ title: 'Untitled song', state: snapshot() }) })).song; song.state = snapshot(); songId = song.id; } catch (e) { status(e.message); } }
    localStorage.setItem(SONG_KEY, songId || '');
    if (song) {
      title = song.title;
      if (localStorage.getItem(DIRTY_KEY) === String(songId)) await flush(); // this device has changes the server hasn't seen
      else {
        restore(song.state);
        if (song.has_audio) {
          const cur = await idb.get('audio');
          if (!cur || cur.name !== song.audio_name || (cur.blob && cur.blob.size !== song.audio_size)) {
            status('Loading the recording…');
            try { const r = await fetch('/api/songs/' + songId + '/audio', { credentials: 'same-origin' }); if (r.ok) { const b = await r.blob(); await idb.set('audio', { blob: b, name: song.audio_name, type: song.audio_type }); } } catch (e) {}
          }
        } else { await idb.del('audio'); }
      }
    }
    $('songTitle').value = title;
    status('Saved');
    window.startApp();
    wire();
  }

  // ---- saving ----
  function changed() {
    if (!songId) return;
    localStorage.setItem(DIRTY_KEY, String(songId)); status('Saving…');
    clearTimeout(timer); timer = setTimeout(flush, 1200);
  }
  async function flush() {
    if (!songId || saving) { if (saving) { clearTimeout(timer); timer = setTimeout(flush, 800); } return; }
    clearTimeout(timer); saving = true;
    try { await api('/songs/' + songId, { method: 'PUT', body: JSON.stringify({ state: snapshot(), title: $('songTitle') ? $('songTitle').value : title }) }); if (localStorage.getItem(DIRTY_KEY) === String(songId)) localStorage.removeItem(DIRTY_KEY); status('Saved'); }
    catch (e) { status(e.status === 401 ? 'Signed out: sign in again to save' : 'Not saved yet (offline?) · will retry'); clearTimeout(timer); timer = setTimeout(flush, 15000); }
    saving = false;
  }
  async function audioChosen(f) {
    if (!songId) return;
    const t = $('songTitle');
    if (t && (!t.value || t.value === 'Untitled song')) { t.value = f.name.replace(/\.[a-z0-9]+$/i, '').replace(/^\d+\s*[-.]\s*/, '').replace(/[_]+/g, ' ').trim(); changed(); }
    status('Saving the recording…');
    try { await fetch('/api/songs/' + songId + '/audio', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': f.type || 'audio/mpeg', 'X-File-Name': encodeURIComponent(f.name) }, body: f }); status('Saved'); }
    catch (e) { status('The recording did not save. Check your connection.'); }
  }

  // ---- switching songs ----
  async function openSong(id) {
    await flush();
    localStorage.setItem(SONG_KEY, id); localStorage.removeItem(DIRTY_KEY);
    lsKeys().forEach((k) => localStorage.removeItem(k)); await idb.del('audio'); await idb.del('analysis');
    location.reload();
  }
  async function newSong() {
    await flush();
    try {
      const r = await api('/songs', { method: 'POST', body: JSON.stringify({ title: 'Untitled song', state: {} }) });
      await openSong(r.song.id);
    } catch (e) { status(e.message); alertBox(e.message); }
  }
  function alertBox(msg) { $('libpanel').hidden = false; list($('libSearch').value).then(() => { $('libUsage').textContent = msg; }); }

  async function list(q) {
    try {
      const r = await api('/songs?q=' + encodeURIComponent(q || ''));
      $('libUsage').textContent = `${r.songsToday} of ${r.dailyLimit} new songs started today.`;
      $('libList').innerHTML = r.songs.length ? r.songs.map((s) => `<li class="${s.id === songId ? 'cur' : ''}"><button class="open" data-id="${s.id}">${esc(s.title)}<small>${esc(s.audio_name || 'No recording yet')} · edited ${esc(new Date(s.updated_at).toLocaleString())}</small></button><button class="del" data-del="${s.id}" aria-label="Delete ${esc(s.title)}">Delete</button></li>`).join('') : `<li class="small muted">${q ? 'No songs match that search.' : 'No songs yet.'}</li>`;
    } catch (e) { $('libList').innerHTML = `<li class="small">${esc(e.message)}</li>`; }
  }

  function wire() {
    $('songTitle').addEventListener('input', changed);
    $('libOpen').onclick = () => { $('libpanel').hidden = false; list($('libSearch').value); $('libSearch').focus(); };
    $('libClose').onclick = () => { $('libpanel').hidden = true; };
    $('libNew').onclick = newSong;
    let st; $('libSearch').addEventListener('input', () => { clearTimeout(st); st = setTimeout(() => list($('libSearch').value), 250); });
    $('libList').addEventListener('click', async (e) => {
      const o = e.target.closest('[data-id]'); if (o) { const id = +o.dataset.id; if (id !== songId) openSong(id); else $('libpanel').hidden = true; return; }
      const d = e.target.closest('[data-del]'); if (!d) return;
      if (d.dataset.armed !== '1') { d.dataset.armed = '1'; d.textContent = 'Delete for good?'; setTimeout(() => { d.dataset.armed = ''; d.textContent = 'Delete'; }, 4000); return; }
      const id = +d.dataset.del;
      try { await api('/songs/' + id, { method: 'DELETE' }); } catch (err) { return; }
      if (id === songId) { localStorage.removeItem(SONG_KEY); lsKeys().forEach((k) => localStorage.removeItem(k)); await idb.del('audio'); location.reload(); }
      else list($('libSearch').value);
    });
    $('logout').onclick = async () => { await flush(); try { await api('/logout', { method: 'POST' }); } catch (e) {} localStorage.removeItem(SONG_KEY); lsKeys().forEach((k) => localStorage.removeItem(k)); await idb.del('audio'); location.reload(); };
    window.addEventListener('pagehide', () => { if (localStorage.getItem(DIRTY_KEY)) { try { navigator.sendBeacon && fetch('/api/songs/' + songId, { method: 'PUT', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state: snapshot(), title: $('songTitle').value }) }); } catch (e) {} } });
  }

  const lib = { changed, audioChosen, newSong, flush };
  boot();
})();
