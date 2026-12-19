/* ==========================================================================
   IMPERADOR — Fila de músicas da TV (clipes do YouTube)
   - Cliente: busca a música, pede com o nome e a mesa, curte as da fila.
   A TV do salão (/?view=tv) tem página própria: fonte em tv-src/, build em public/salao/.
   ========================================================================== */
const ImperadorMusica = (() => {
  const CID_KEY = 'IMPERADOR_MUSIC_CID';
  const LIKES_KEY = 'IMPERADOR_MUSIC_LIKES';
  const MINE_KEY = 'IMPERADOR_MUSIC_MINE';
  const NAME_KEY = 'IMPERADOR_CALL_NAME';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const I = (n, s = 18) => (window.ImperadorIcons ? ImperadorIcons.svg(n, s) : '');
  const thumb = (id) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
  const dur = (s) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignora */ } };

  function clientId() {
    let id = '';
    try { id = localStorage.getItem(CID_KEY) || ''; } catch (e) { /* ignora */ }
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) {
      id = 'c' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      try { localStorage.setItem(CID_KEY, id); } catch (e) { /* ignora */ }
    }
    return id;
  }
  function savedName() { try { return localStorage.getItem(NAME_KEY) || ''; } catch (e) { return ''; } }
  function currentTable() {
    try { return (typeof ImperadorApp !== 'undefined' && ImperadorApp._internal.getUi().selectedTable) || ''; } catch (e) { return ''; }
  }

  let music = null;           // último estado público da fila
  async function fetchMusic() {
    try {
      const r = await fetch('/api/music', { cache: 'no-store' });
      const d = await r.json();
      if (d.ok) music = d.music;
    } catch (e) { /* sem conexão */ }
    return music;
  }
  function enabled() {
    if (music) return !!music.enabled;
    try { const m = ImperadorApp._internal.getState().music; return !m || m.enabled !== false; } catch (e) { return true; }
  }

  // ==========================================================================
  // CLIENTE — janela "Pedir música"
  // ==========================================================================
  let isOpen = false;
  let results = [];
  let searching = false;
  let lastQuery = '';
  let msg = null;             // { text, kind }
  let poll = null;

  function host() {
    let el = document.getElementById('musicSheet');
    if (!el) {
      el = document.createElement('div');
      el.id = 'musicSheet';
      document.body.appendChild(el);
    }
    return el;
  }

  async function open() {
    isOpen = true;
    msg = null;
    render();
    await fetchMusic();
    render();
    clearInterval(poll);
    poll = setInterval(async () => { if (isOpen && !document.hidden) { await fetchMusic(); renderQueue(); } }, 6000);
    setTimeout(() => { const q = document.getElementById('musQ'); if (q && window.innerWidth > 700) q.focus(); }, 60);
  }
  function close() {
    isOpen = false;
    clearInterval(poll);
    host().innerHTML = '';
    document.body.classList.remove('mus-open');
  }

  function render() {
    if (!isOpen) return;
    document.body.classList.add('mus-open');
    const name = savedName();
    const table = currentTable();
    host().innerHTML = `
      <div class="mus-backdrop" onclick="ImperadorMusica.close()"></div>
      <section class="mus-sheet" role="dialog" aria-label="Pedir música">
        <header class="mus-head">
          <div><span class="mus-kicker">Na TV do salão</span><h2>Pedir música</h2></div>
          <button class="mus-x" onclick="ImperadorMusica.close()" aria-label="Fechar">${I('x', 20)}</button>
        </header>
        ${music && !music.enabled ? `<p class="mus-paused">Os pedidos de música estão pausados agora. Volte daqui a pouco.</p>` : `
        <div class="mus-who">
          <label><span>Seu nome</span><input id="musName" maxlength="30" value="${esc(name)}" placeholder="Como aparece na TV" autocomplete="given-name" /></label>
          <label><span>Mesa</span><input id="musTable" maxlength="30" value="${esc(table)}" placeholder="Ex.: Mesa 05" /></label>
        </div>
        <form class="mus-search" onsubmit="event.preventDefault();ImperadorMusica.search()">
          ${I('search', 18)}
          <input id="musQ" type="search" value="${esc(lastQuery)}" placeholder="Música, artista ou link" autocomplete="off" />
          <button type="submit">Buscar</button>
        </form>
        ${music && music.cooldownMinutes ? `<p class="mus-hint mus-rule">Cada pessoa pode pedir 1 música a cada ${music.cooldownMinutes} min.</p>` : ''}
        ${music && music.geoRequired && !tabletDoBar() ? `<p class="mus-hint mus-rule mus-geo">${I('map-pin', 14)} Pedidos só para quem está no Imperador: ao pedir, o celular vai perguntar a sua localização. Toque em <b>Permitir</b>.</p>` : ''}
        <div id="musMsg">${msgHtml()}</div>
        <div id="musResults">${resultsHtml()}</div>`}
        <div id="musQueue">${queueHtml()}</div>
      </section>`;
  }
  function msgHtml() { return msg ? `<p class="mus-msg ${msg.kind || ''}">${esc(msg.text)}</p>` : ''; }
  // ---- Localização: só quem está no bar pede música -------------------------
  function tabletDoBar() {
    try { const d = JSON.parse(localStorage.getItem('IMPERADOR_DEVICE_V1') || 'null'); return d && d.deviceId && d.key ? d : null; } catch (e) { return null; }
  }
  let lastFix = null;
  function localizacao() {
    if (lastFix && Date.now() - lastFix.t < 120000) return Promise.resolve(lastFix.geo);
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) { reject(new Error('Este navegador não informa a localização. Peça a música pelo tablet da mesa.')); return; }
      if (!window.isSecureContext) { reject(new Error('A localização só funciona no endereço seguro (https) do site.')); return; }
      navigator.geolocation.getCurrentPosition((pos) => {
        const geo = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy || 0) };
        lastFix = { geo, t: Date.now() };
        resolve(geo);
      }, (err) => {
        reject(new Error(err && err.code === 1
          ? 'Você não permitiu a localização. Para pedir música, libere a localização deste site no navegador (ícone de cadeado na barra de endereço) e tente de novo.'
          : 'Não consegui pegar a sua localização. Ligue a localização do celular e tente de novo.'));
      }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
    });
  }
  async function provaDeLocal() {
    const extra = {};
    const dev = tabletDoBar();
    if (dev) { extra.deviceId = dev.deviceId; extra.deviceKey = dev.key; }
    if (music && music.geoRequired && !dev) extra.geo = await localizacao();
    return extra;
  }
  function erroMusica(d) {
    const t = String((d && d.error) || 'Não foi possível pedir agora.');
    if (t.startsWith('GEO:')) { lastFix = null; return t.slice(4).trim(); }
    if (/Você está a /.test(t)) lastFix = null;
    return t;
  }

  function setMsg(text, kind) { msg = text ? { text, kind } : null; const el = document.getElementById('musMsg'); if (el) el.innerHTML = msgHtml(); }

  function resultsHtml() {
    if (searching) return `<p class="mus-hint">Buscando no YouTube…</p>`;
    if (!results.length) return lastQuery ? `<p class="mus-hint">Nada encontrado. Tente outro nome ou cole o link do YouTube.</p>` : '';
    return `<ul class="mus-results">${results.map((r, i) => `
      <li>
        <img src="${thumb(r.videoId)}" alt="" loading="lazy" />
        <div><strong>${esc(r.title)}</strong><small>${esc(r.author)}${r.seconds ? ` · ${dur(r.seconds)}` : ''}</small></div>
        <button onclick="ImperadorMusica.request(${i})">Pedir</button>
      </li>`).join('')}</ul>`;
  }

  function queueHtml() {
    const m = music;
    if (!m) return `<p class="mus-hint">Carregando a fila…</p>`;
    const liked = new Set(load(LIKES_KEY, []));
    const mine = new Set(load(MINE_KEY, []));
    const row = (x, pos) => `
      <li class="${mine.has(x.id) ? 'mine' : ''}">
        <span class="mus-pos">${pos}</span>
        <div><strong>${esc(x.title)}</strong><small>pedida por ${esc(x.name)}${x.table ? ` · ${esc(x.table)}` : ''}${mine.has(x.id) ? ' · <b>sua</b>' : ''}</small></div>
        <button class="mus-like ${liked.has(x.id) ? 'on' : ''}" onclick="ImperadorMusica.like('${esc(x.id)}')" aria-label="Curtir">${I('heart', 16)}<span>${x.likes || 0}</span></button>
      </li>`;
    return `
      ${m.now ? `<div class="mus-now">
        <img src="${thumb(m.now.videoId)}" alt="" />
        <div><span class="mus-kicker">Tocando agora</span><strong>${esc(m.now.title)}</strong><small>pedida por ${esc(m.now.name)}${m.now.table ? ` · ${esc(m.now.table)}` : ''}</small></div>
        <button class="mus-like ${liked.has(m.now.id) ? 'on' : ''}" onclick="ImperadorMusica.like('${esc(m.now.id)}')" aria-label="Curtir">${I('heart', 16)}<span>${m.now.likes || 0}</span></button>
      </div>` : ''}
      ${(m.pendingIds || []).some(id => mine.has(id)) ? `<p class="mus-msg">Sua música está aguardando a liberação da equipe.</p>` : ''}
      <h3 class="mus-sub">A seguir <small>${m.queue.length ? `${m.queue.length} na fila · as mais curtidas sobem` : ''}</small></h3>
      ${m.queue.length ? `<ol class="mus-queue">${m.queue.map((x, i) => row(x, i + 1)).join('')}</ol>` : `<p class="mus-hint">A fila está vazia. A próxima pode ser a sua.</p>`}`;
  }
  function renderQueue() { const el = document.getElementById('musQueue'); if (el) el.innerHTML = queueHtml(); }

  async function search() {
    const q = (document.getElementById('musQ') || {}).value || '';
    lastQuery = q.trim();
    if (!lastQuery) return;
    // Link do YouTube colado: pede direto
    if (/youtu\.?be/.test(lastQuery)) return send({ url: lastQuery });
    searching = true; results = []; setMsg('');
    document.getElementById('musResults').innerHTML = resultsHtml();
    try {
      const r = await fetch('/api/music/search?q=' + encodeURIComponent(lastQuery));
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Falha na busca.');
      results = d.results || [];
    } catch (e) { setMsg(e.message, 'err'); }
    searching = false;
    const el = document.getElementById('musResults');
    if (el) el.innerHTML = resultsHtml();
  }

  function request(i) { const r = results[i]; if (r) send({ videoId: r.videoId, seconds: r.seconds }); }

  async function send(video) {
    const name = ((document.getElementById('musName') || {}).value || '').trim();
    const table = ((document.getElementById('musTable') || {}).value || '').trim();
    if (name.length < 2) { setMsg('Diga seu nome para aparecer na TV.', 'err'); const n = document.getElementById('musName'); if (n) n.focus(); return; }
    try { localStorage.setItem(NAME_KEY, name); } catch (e) { /* ignora */ }
    try {
      if (music && music.geoRequired && !tabletDoBar()) setMsg('Confirmando que você está no Imperador…');
      const local = await provaDeLocal();
      setMsg('Enviando…');
      const r = await fetch('/api/music/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ clientId: clientId(), name, table }, video, local)),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(erroMusica(d));
      save(MINE_KEY, load(MINE_KEY, []).concat(d.id).slice(-30));
      music = d.music;
      results = []; lastQuery = '';
      const q = document.getElementById('musQ'); if (q) q.value = '';
      document.getElementById('musResults').innerHTML = '';
      setMsg(d.pending ? 'Pedido enviado! A equipe confere e libera a música na fila em instantes.' : d.position === 1 && !music.now ? 'Pedido feito! Já vai começar na TV.' : `Pedido feito! Sua música está em ${d.position}º na fila.`, 'ok');
      renderQueue();
    } catch (e) { setMsg(e.message, 'err'); }
  }

  async function like(id) {
    const liked = load(LIKES_KEY, []);
    if (liked.includes(id)) return;
    let local;
    try { local = await provaDeLocal(); } catch (e) { setMsg(e.message, 'err'); return; }
    save(LIKES_KEY, liked.concat(id).slice(-200));
    renderQueue();
    try {
      const r = await fetch('/api/music/like', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ clientId: clientId(), id }, local)) });
      const d = await r.json();
      if (d.music) music = d.music;
      if (!d.ok) { save(LIKES_KEY, load(LIKES_KEY, []).filter(x => x !== id)); setMsg(erroMusica(d), 'err'); }
    } catch (e) { /* ignora */ }
    renderQueue();
  }

  fetchMusic();

  return { open, close, search, request, like, enabled, fetchMusic };
})();
window.ImperadorMusica = ImperadorMusica;
