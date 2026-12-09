(() => {
  const $ = (s) => document.querySelector(s);
  const state = { token: null, tier: null, label: '', games: [], filter: 'all', query: '' };

  const ART_TITLES = [
    { id: 'starfall-drifters', title: 'Starfall Drifters' },
    { id: 'ironvale-tactics', title: 'Ironvale Tactics' },
    { id: 'hollow-pines', title: 'Hollow Pines' },
    { id: 'tidebreaker', title: 'Tidebreaker' },
    { id: 'ember-court', title: 'Ember Court' },
    { id: 'paper-kingdoms', title: 'Paper Kingdoms' },
    { id: 'quiet-orbit', title: 'Quiet Orbit' },
    { id: 'rustline-racers', title: 'Rustline Racers' },
  ];

  const COVERS = {
    'starfall-drifters': { bg: '#2B2A4C', fg: '#FFFFFF', shapes: '<circle cx="430" cy="230" r="120" fill="#F2C14E"/><circle cx="470" cy="200" r="120" fill="#2B2A4C"/><polygon points="90,560 300,430 510,560 300,520" fill="#9270C5"/>' },
    'ironvale-tactics': { bg: '#3A4A3F', fg: '#FFFFFF', shapes: '<polygon points="0,560 160,300 300,480 440,260 600,560" fill="#52665A"/><polygon points="0,640 200,420 360,560 600,380 600,800 0,800" fill="#2A352D"/><polygon points="300,170 340,190 340,230 300,250 260,230 260,190" fill="#E8D8A0"/>' },
    'hollow-pines': { bg: '#DDE6EE', fg: '#25232A', shapes: '<polygon points="150,640 230,380 310,640" fill="#2F4A44"/><polygon points="270,660 370,300 470,660" fill="#264038"/><polygon points="400,640 470,420 540,640" fill="#2F4A44"/><rect x="0" y="640" width="600" height="160" fill="#fff"/>' },
    'tidebreaker': { bg: '#1F5F7A', fg: '#FFFFFF', shapes: '<rect x="0" y="470" width="600" height="330" fill="#174A5F"/><path d="M0 470 Q75 430 150 470 T300 470 T450 470 T600 470" fill="none" stroke="#7FC8DC" stroke-width="10"/><rect x="250" y="250" width="30" height="230" fill="#F4F1EA"/><polygon points="250,250 280,250 265,200" fill="#E4572E"/>' },
    'ember-court': { bg: '#6E2A2A', fg: '#FFFFFF', shapes: '<rect x="150" y="250" width="170" height="250" rx="12" fill="#F4E9D8" transform="rotate(-12 235 375)"/><rect x="270" y="240" width="170" height="250" rx="12" fill="#E7B65B" transform="rotate(10 355 365)"/>' },
    'paper-kingdoms': { bg: '#F1EAF8', fg: '#25232A', shapes: '<polygon points="100,600 300,360 500,600" fill="#9270C5"/><polygon points="300,360 500,600 330,640" fill="#7541B8"/><polygon points="220,300 300,200 380,300" fill="#fff"/>' },
    'quiet-orbit': { bg: '#14172B', fg: '#FFFFFF', shapes: '<circle cx="300" cy="360" r="170" fill="none" stroke="#3C4170" stroke-width="3"/><circle cx="300" cy="360" r="95" fill="#E8E6F2"/><circle cx="300" cy="190" r="16" fill="#F2C14E"/>' },
    'rustline-racers': { bg: '#C9733A', fg: '#FFFFFF', shapes: '<circle cx="430" cy="210" r="90" fill="#F6D58E"/><polygon points="0,520 600,440 600,800 0,800" fill="#9C4F22"/><rect x="170" y="400" width="260" height="52" rx="10" fill="#25232A"/>' },
  };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  const fmtSize = (bytes) => {
    if (!bytes && bytes !== 0) return '';
    return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
  };

  function coverUrl(g) {
    const c = COVERS[g.id] || { bg: '#7541B8', fg: '#FFFFFF', shapes: '' };
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800"><rect width="600" height="800" fill="${c.bg}"/>${c.shapes}<text x="40" y="720" fill="${c.fg}" font-family="Segoe UI,Arial,sans-serif" font-size="42" font-weight="700">${esc(g.title)}</text></svg>`;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  const store = {
    get() { try { return sessionStorage.getItem('pg_session_token'); } catch { return null; } },
    set(v) { try { v ? sessionStorage.setItem('pg_session_token', v) : sessionStorage.removeItem('pg_session_token'); } catch {} },
  };

  async function api(url, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    const res = await fetch(url, { ...opts, headers });
    let data = {};
    try { data = await res.json(); } catch {}
    return { res, data };
  }

  function renderArtGrid() {
    const art = $('#art-grid');
    if (!art) return;
    art.innerHTML = ART_TITLES.map((g) => `<img src="${coverUrl(g)}" alt="${esc(g.title)}">`).join('');

    const panel = $('.login-art');
    if (panel && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      panel.addEventListener('pointermove', (e) => {
        const rect = panel.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width - 0.5;
        const y = (e.clientY - rect.top) / rect.height - 0.5;
        art.style.transform = `rotateX(${(-y * 5).toFixed(2)}deg) rotateY(${(x * 6).toFixed(2)}deg) translate3d(${(x * 10).toFixed(1)}px, ${(y * 10).toFixed(1)}px, 0)`;
      });
      panel.addEventListener('pointerleave', () => {
        art.style.transform = '';
      });
    }
  }

  function showLogin() {
    $('#app-view').hidden = true;
    $('#login-view').hidden = false;
    $('#key').focus();
  }

  function showApp() {
    $('#login-view').hidden = true;
    $('#app-view').hidden = false;
    $('#account-label').textContent = state.label;
  }

  function signOut() {
    state.token = null;
    state.tier = null;
    state.label = '';
    state.games = [];
    store.set(null);
    showLogin();
  }

  async function loadLibrary() {
    const { res, data } = await api('/api/games');
    if (res.status === 401) {
      signOut();
      return false;
    }
    if (!res.ok) {
      throw new Error(data.error || 'Failed to load library.');
    }
    state.tier = data.tier;
    state.label = data.label;
    state.games = data.games || [];
    showApp();
    closeDetails();
    renderGrid();
    return true;
  }

  function renderGrid() {
    const list = state.games.filter((g) =>
      (state.filter === 'all' || g.tier === state.filter) &&
      (!state.query || (g.title + ' ' + g.genre).toLowerCase().includes(state.query))
    );
    $('#empty').hidden = list.length > 0;
    const grid = $('#grid');
    grid.innerHTML = list.map((g, i) => `
      <button class="card" data-id="${esc(g.id)}" type="button" style="animation-delay:${Math.min(i * 40, 280)}ms">
        <img class="card-cover" src="${coverUrl(g)}" alt="${esc(g.title)}">
        <div class="card-body">
          <div class="card-title">${esc(g.title)}</div>
          <div class="card-meta">
            <span>${esc(g.genre)}</span>
            <span class="badge ${g.locked ? 'badge-locked' : g.tier === 'plus' ? 'badge-plus' : 'badge-free'}">
              ${g.locked ? 'Locked' : esc(g.tier)}
            </span>
          </div>
        </div>
      </button>
    `).join('');

    grid.querySelectorAll('.card').forEach((card) => {
      card.addEventListener('click', () => {
        const game = state.games.find((x) => x.id === card.dataset.id);
        if (game) openDetails(game);
      });
    });
  }

  function openDetails(g) {
    $('#library').hidden = true;
    const details = $('#details');
    details.hidden = false;
    const sizeText = g.size ? ` • ${fmtSize(g.size)}` : '';
    details.innerHTML = `
      <div class="details-wrap">
        <img class="details-cover" src="${coverUrl(g)}" alt="${esc(g.title)}">
        <div class="details-info">
          <button id="back-btn" class="btn btn-ghost" type="button" style="align-self:flex-start;">← Back to library</button>
          <h2>${esc(g.title)}</h2>
          <p class="muted" style="margin:0;">${esc(g.tagline)}</p>
          <div class="details-meta">
            <span class="badge ${g.tier === 'plus' ? 'badge-plus' : 'badge-free'}">${esc(g.tier)}</span>
            <span>${esc(g.genre)}</span>
            <span>• v${esc(g.version)}</span>
            <span>• ${fmtDate(g.released)}${esc(sizeText)}</span>
          </div>
          <p style="margin:0;">${esc(g.description)}</p>
          <div class="details-box">
            <strong>Requirements:</strong><br>
            <span class="muted">${esc(g.requirements)}</span>
            ${g.sha256 ? `<br><br><strong>SHA-256:</strong><br><span class="muted sha">${esc(g.sha256)}</span>` : ''}
          </div>
          <div class="details-actions">
            ${g.locked
              ? `<button class="btn btn-primary" type="button" disabled>Requires Plus Key</button>`
              : `<button id="dl-btn" class="btn btn-primary" type="button">Download (${esc(g.file || (g.id + '.zip'))})</button>`
            }
            <span id="dl-status" class="status-ok" hidden></span>
          </div>
        </div>
      </div>
    `;
    $('#back-btn').addEventListener('click', closeDetails);
    const dl = $('#dl-btn');
    if (dl) {
      dl.addEventListener('click', async () => {
        const st = $('#dl-status');
        dl.disabled = true;
        st.className = 'muted small';
        st.textContent = 'Requesting download ticket...';
        st.hidden = false;

        try {
          const { res, data } = await api(`/api/games/${encodeURIComponent(g.id)}/ticket`, { method: 'POST' });
          if (res.status === 401) {
            signOut();
            return;
          }
          if (!res.ok) {
            st.className = 'status-err';
            st.textContent = data.error || 'Download failed.';
            return;
          }
          const a = document.createElement('a');
          a.href = data.url;
          if (g.file) a.download = g.file;
          document.body.appendChild(a);
          a.click();
          a.remove();
          st.className = 'status-ok';
          st.textContent = `Download started (single-use link, valid ${data.expiresIn}s).`;
        } catch {
          st.className = 'status-err';
          st.textContent = 'Network error while requesting download.';
        } finally {
          dl.disabled = false;
        }
      });
    }
  }

  function closeDetails() {
    $('#details').hidden = true;
    $('#library').hidden = false;
  }

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#login-error');
    err.hidden = true;
    const raw = $('#key').value.trim().toUpperCase();
    const btn = $('#login-form button[type="submit"]');
    btn.disabled = true;

    try {
      const { res, data } = await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({ key: raw }),
      });
      if (!res.ok) {
        err.textContent = data.error || 'That activation key is not valid.';
        err.hidden = false;
        return;
      }
      state.token = data.token;
      state.tier = data.tier;
      state.label = data.label;
      store.set(data.token);
      await loadLibrary();
    } catch {
      err.textContent = 'Unable to reach server. Make sure server.js is running.';
      err.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  $('#logout').addEventListener('click', signOut);
  $('#search').addEventListener('input', (e) => { state.query = e.target.value.toLowerCase(); renderGrid(); });
  document.querySelectorAll('.nav-item').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    state.filter = b.dataset.filter;
    $('#page-title').textContent = { all: 'Library', free: 'Included games', plus: 'Plus games' }[state.filter];
    closeDetails();
    renderGrid();
  }));

  renderArtGrid();
  const saved = store.get();
  if (saved) {
    state.token = saved;
    loadLibrary().catch(() => signOut());
  } else {
    showLogin();
  }
})();
