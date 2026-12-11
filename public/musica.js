/* ==========================================================================
   IMPERADOR — Fila de músicas da TV (clipes do YouTube)
   - Cliente: busca a música, pede com o nome e a mesa, curte as da fila.
   - Modo TV: toca a fila em sequência, mostrando quem pediu e as curtidas.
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

  // ==========================================================================
  // TV DO SALÃO — /?view=tv&chave=...  (sem login, sem nenhum dado interno)
  // Várias TVs podem abrir o mesmo link: todas tocam o mesmo clipe, no mesmo
  // ponto (pelo horário de início salvo no servidor), e a fila anda junto.
  // ==========================================================================
  let dock = null;
  let player = null;
  let playerReady = false;
  let playingId = '';         // id do item da fila que está no player
  let advancing = false;
  let lastLikes = {};
  let needsSound = false;
  let clockSkew = 0;          // diferença entre o relógio do servidor e o da TV (ms)
  let tickerSig = '';

  function loadYT() {
    if (window.YT && window.YT.Player) return Promise.resolve();
    if (loadYT.p) return loadYT.p;
    loadYT.p = new Promise((res) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) prev(); res(); };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(s);
    });
    return loadYT.p;
  }

  const QS = new URLSearchParams(location.search);
  const IS_SALON = QS.get('view') === 'tv';
  const SALON_KEY = IS_SALON ? (QS.get('chave') || '') : '';
  let salon = null;
  let salonError = '';

  async function fetchSalon() {
    const t0 = Date.now();
    try {
      const r = await fetch('/api/tv/salao?chave=' + encodeURIComponent(SALON_KEY), { cache: 'no-store' });
      const d = await r.json();
      if (!d.ok) { salonError = d.error || 'Link inválido.'; return; }
      salonError = '';
      applySalon(d, t0);
    } catch (e) { /* sem conexão: continua tocando o que está na tela */ }
  }
  function applySalon(d, t0) {
    salon = d;
    music = d.music;
    if (music && music.serverMs) {
      const meio = t0 ? (t0 + Date.now()) / 2 : Date.now();
      const skew = music.serverMs - meio;
      clockSkew = clockSkew ? clockSkew * 0.7 + skew * 0.3 : skew;
    }
  }
  // Em que segundo do clipe as TVs devem estar agora
  function elapsed(now) {
    if (!now || !now.startedMs) return 0;
    return Math.max(0, (Date.now() + clockSkew - now.startedMs) / 1000);
  }

  let ticking = false;
  async function tvTick() {
    if (ticking) return;
    ticking = true;
    try { await tvTickRun(); } finally { ticking = false; }
  }
  async function tvTickRun() {
    await fetchSalon();
    if (!dock) tvStart();
    if (salonError) { salonPaintError(); return; }
    if (!music) return;
    const now = music.now;
    if (!now && (music.queue.length || (music.autoplay && music.libraryCount))) return advance('');
    // Clipe que já deveria ter acabado (ex.: TVs desligadas): segue a fila
    if (now && now.seconds && elapsed(now) > now.seconds + 8) return advance(now.id);
    syncPlayer();
    tvPaint();
  }

  function tvStart() {
    dock = document.createElement('aside');
    dock.id = 'tvMusic';
    document.body.classList.add('salon-mode');
    dock.className = 'tvs';
    dock.innerHTML = `
      <div class="tvm-screen"><div id="tvmPlayer"></div>
        <div class="tvs-hit" aria-hidden="true"></div>
        <img class="tvs-mark" src="/img/logo-imperador-sm.webp" alt="" />
        <div class="tvm-idle" id="tvmIdle">
          <img class="tvs-idle-logo" src="/img/logo-imperador.webp" alt="" />
          <strong>Peça sua música</strong>
          <small>No cardápio da mesa, toque em <b>Pedir música</b>. A sua aparece aqui com o seu nome.</small>
        </div>
        <div class="tvs-lower" id="tvsLower"></div>
        <button class="tvm-sound" id="tvmSound" hidden>${I('bell', 18)} Toque para ligar o som</button>
        <button class="tvs-full" id="tvsFull" onclick="ImperadorMusica.fullscreen()" aria-label="Tela cheia">${I('monitor', 18)} <span>Tela cheia</span></button>
      </div>
      <div class="tvs-side">
        <div class="tvs-brand"><img src="/img/logo-imperador-sm.webp" alt="" /><div><strong id="tvsName"></strong><small id="tvsIg"></small></div></div>
        <div class="tvm-info" id="tvmInfo"></div>
      </div>
      <div class="tvs-ticker" id="tvsTicker" hidden></div>
      <div id="tvsCall"></div>
      <div id="tvsBday"></div>`;
    document.body.appendChild(dock);
    keepAwake();
    setTimeout(() => { showFullBtn(); }, 300);
    if (!SALON_KEY) { salonError = 'Abra o link da TV do salão copiado no painel (TV do salão).'; }
    if (salonError) { salonPaintError(); return; }
    loadYT().then(() => {
      if (!dock) return;
      player = new YT.Player('tvmPlayer', {
        width: '100%', height: '100%',
        playerVars: { autoplay: 1, controls: 0, rel: 0, modestbranding: 1, iv_load_policy: 3, playsinline: 1, fs: 0, disablekb: 1 },
        events: {
          onReady: () => { playerReady = true; syncPlayer(true); },
          onStateChange: (ev) => { if (ev.data === YT.PlayerState.ENDED) advance(playingId); },
          onError: () => { advance(playingId); },
        },
      });
    });
  }

  // Não deixa a tela da TV apagar
  let wake = null;
  async function keepAwake() {
    try { if (navigator.wakeLock && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) { /* sem suporte */ }
  }
  document.addEventListener('visibilitychange', () => { if (IS_SALON && !document.hidden) { keepAwake(); tvTick(); } });

  function syncPlayer(force) {
    if (!playerReady || !music) return;
    const now = music.now;
    const idle = document.getElementById('tvmIdle');
    if (idle) idle.hidden = !!now;
    if (!now) {
      if (playingId) { try { player.stopVideo(); } catch (e) { /* ignora */ } playingId = ''; }
      return;
    }
    if (now.id !== playingId || force && !playingId) {
      playingId = now.id;
      const pos = elapsed(now);
      player.loadVideoById({ videoId: now.videoId, startSeconds: pos > 2 ? pos : 0 });
      setTimeout(checkAutoplay, 2500);
      return;
    }
    try {
      // Mantém as TVs juntas: se esta se atrasou ou adiantou, pula para o ponto certo
      const st = player.getPlayerState();
      const pos = elapsed(now);
      if (st === YT.PlayerState.PLAYING && now.startedMs && Math.abs(player.getCurrentTime() - pos) > 4) player.seekTo(pos, true);
      if (st === YT.PlayerState.PAUSED) player.playVideo();
      // Limite de duração definido no painel
      const max = (music.maxMinutes || 8) * 60;
      if (player.getCurrentTime() > max) advance(playingId);
    } catch (e) { /* ignora */ }
  }

  function checkAutoplay() {
    if (!player || !player.getPlayerState) return;
    const st = player.getPlayerState();
    if (st !== YT.PlayerState.PLAYING && st !== YT.PlayerState.BUFFERING) {
      // O navegador bloqueou o som: toca sem som e pede um toque na tela
      player.mute(); player.playVideo();
      needsSound = true;
    }
    const b = document.getElementById('tvmSound');
    if (b) b.hidden = !needsSound && !(player.isMuted && player.isMuted());
  }

  // ---- Tela cheia: botão (aparece ao mexer o mouse/tocar), tecla F, e o primeiro toque na TV
  function isFull() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function fullscreen(force) {
    const el = document.documentElement;
    if (isFull() && !force) { (document.exitFullscreen || document.webkitExitFullscreen || (() => {})).call(document); return; }
    if (isFull()) return;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) { try { const r = req.call(el, { navigationUI: 'hide' }); if (r && r.catch) r.catch(() => {}); } catch (e) { /* sem suporte */ } }
  }
  let fullTimer = null;
  function showFullBtn() {
    const b = document.getElementById('tvsFull');
    if (!b) return;
    b.querySelector('span').textContent = isFull() ? 'Sair da tela cheia' : 'Tela cheia';
    b.classList.add('show');
    clearTimeout(fullTimer);
    fullTimer = setTimeout(() => b.classList.remove('show'), 4000);
  }
  // Em tela cheia a lista lateral se esconde; ao mexer o mouse (ou tocar) ela volta por alguns segundos
  let peekTimer = null;
  function peekSide() {
    const tv = document.getElementById('tvMusic');
    if (!tv || !tv.classList.contains('is-full')) return;
    tv.classList.add('peek');
    clearTimeout(peekTimer);
    peekTimer = setTimeout(function esconder() {
      const side = tv.querySelector('.tvs-side');
      if (side && side.matches(':hover')) { peekTimer = setTimeout(esconder, 1500); return; }
      tv.classList.remove('peek');
    }, 5000);
  }
  function syncFullClass() {
    const tv = document.getElementById('tvMusic');
    if (!tv) return;
    tv.classList.toggle('is-full', isFull());
    if (!isFull()) tv.classList.remove('peek');
  }
  if (IS_SALON) {
    document.addEventListener('mousemove', showFullBtn);
    document.addEventListener('mousemove', peekSide);
    document.addEventListener('pointerdown', peekSide);
    document.addEventListener('fullscreenchange', syncFullClass);
    document.addEventListener('webkitfullscreenchange', syncFullClass);
    document.addEventListener('keydown', (e) => { if (e.key === 'f' || e.key === 'F') fullscreen(); });
    document.addEventListener('fullscreenchange', showFullBtn);
    // Primeiro toque na TV: liga o som e já entra em tela cheia
    document.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.closest && e.target.closest('#tvsFull')) return;
      fullscreen(true); showFullBtn();
    }, true);
  }

  document.addEventListener('pointerdown', () => {
    if (!player || !player.unMute) return;
    try { player.unMute(); player.setVolume(100); if (player.getPlayerState() !== 1) player.playVideo(); } catch (e) { /* ignora */ }
    needsSound = false;
    const b = document.getElementById('tvmSound'); if (b) b.hidden = true;
  }, true);

  async function advance(currentId) {
    if (advancing) return;
    advancing = true;
    try {
      const t0 = Date.now();
      const r = await fetch('/api/tv/salao/proxima', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chave: SALON_KEY, currentId }) });
      const d = await r.json();
      if (d.ok) applySalon(d, t0);
      syncPlayer();
      tvPaint();
    } catch (e) { /* tenta de novo no próximo ciclo */ }
    advancing = false;
  }

  function tvPaint() {
    if (!document.getElementById('tvmInfo') || !music) return;
    const pop = (x) => {
      const was = lastLikes[x.id];
      lastLikes[x.id] = x.likes;
      return was != null && x.likes > was ? 'pop' : '';
    };
    salonPaint(pop);
    paintTicker();
    paintBirthday();
  }

  function salonPaint(pop) {
    const now = music.now;
    const idle = document.getElementById('tvmIdle'); if (idle) idle.hidden = !!now;
    const n = document.getElementById('tvsName'); if (n) n.textContent = (salon && salon.brandName) || '';
    const ig = document.getElementById('tvsIg'); if (ig) ig.textContent = (salon && salon.instagram) || '';
    const low = document.getElementById('tvsLower');
    if (low) low.innerHTML = now ? `
      <span class="tvm-kicker">${now.house ? 'Seleção da casa' : 'Tocando agora'}</span>
      <strong>${esc(now.title)}</strong>
      <span class="tvs-by"><span>${now.house ? 'Peça a sua pelo cardápio da mesa' : `pedida por <b>${esc(now.name)}</b>${now.table ? ` · ${esc(now.table)}` : ''}`}</span>
        <span class="tvm-likes ${pop(now)}">${I('heart', 16)} ${now.likes || 0}</span></span>` : '';
    const promos = (salon && salon.promos) || [];
    const bdays = (salon && salon.birthdays) || [];
    document.getElementById('tvmInfo').innerHTML = `
      ${bdays.length ? `<div class="tvs-bday">${I('cake', 22)}<div><span class="tvm-kicker">${bdays.length > 1 ? 'Aniversariantes' : 'Aniversariante'} de hoje</span>
        <strong>${bdays.map(b => esc(b.name)).join(' · ')}</strong><small>Parabéns! O Imperador celebra com você.</small></div></div>` : ''}
      <div class="tvm-next">
        <h3>A seguir ${music.queue.length ? `<small>${music.queue.length}</small>` : ''}</h3>
        ${music.queue.length ? `<ol>${music.queue.slice(0, 7).map((x, i) => `<li>
          <span class="tvm-pos">${i + 1}</span>
          <div><strong>${esc(x.title)}</strong><small>${esc(x.name)}${x.table ? ` · ${esc(x.table)}` : ''}</small></div>
          <span class="tvm-likes ${pop(x)}">${I('heart', 15)} ${x.likes || 0}</span></li>`).join('')}</ol>`
          : `<p class="tvm-empty">${music.enabled ? 'A fila está vazia. A próxima pode ser a sua.' : 'Pedidos de música pausados no momento.'}</p>`}
      </div>
      ${promos.length ? `<div class="tvs-promo"><span class="tvm-kicker">Hoje no Imperador</span><p>${esc(promos[Math.floor(Date.now() / 12000) % promos.length])}</p></div>` : ''}
      <p class="tvm-cta">${I('sparkles', 15)} Peça e curta músicas pelo cardápio da mesa</p>`;
    const c = document.getElementById('tvsCall');
    const call = salon && salon.call;
    if (c) c.innerHTML = call ? `<div class="tv-call"><div class="tv-call-box"><span class="tv-call-icon">${I('megaphone', 46)}</span>
      <h2>${esc(call.name)}</h2><p>por favor, compareça: <strong>${esc(call.place)}</strong></p>${call.message ? `<small>${esc(call.message)}</small>` : ''}</div></div>` : '';
  }

  // Aniversário: tela de festa com confete e balões (1 minuto), com um toque de sino
  let bdayKey = '';
  function paintBirthday() {
    const box = document.getElementById('tvsBday');
    if (!box) return;
    const party = ((salon && salon.birthdays) || []).filter(b => b.party).pop();
    const key = party ? party.id + '|' + party.at : '';
    if (key === bdayKey) return;            // não reinicia a animação a cada atualização
    bdayKey = key;
    if (!party) { box.innerHTML = ''; return; }
    const cores = ['#c9a24e', '#f3d27a', '#e8486b', '#4fc3f7', '#9be15d', '#b388ff', '#ffffff', '#ff9f43'];
    const rnd = (a, b) => a + Math.random() * (b - a);
    const confete = Array.from({ length: 90 }, (_, i) => `<i style="left:${rnd(0, 100).toFixed(1)}%;background:${cores[i % cores.length]};width:${rnd(6, 13).toFixed(0)}px;height:${rnd(10, 22).toFixed(0)}px;animation-duration:${rnd(4.5, 9).toFixed(1)}s;animation-delay:-${rnd(0, 9).toFixed(1)}s;--rot:${rnd(-540, 540).toFixed(0)}deg;--sway:${rnd(-80, 80).toFixed(0)}px"></i>`).join('');
    const baloes = Array.from({ length: 9 }, (_, i) => `<b style="left:${(i * 11 + rnd(0, 6)).toFixed(1)}%;--c:${cores[(i * 3) % cores.length]};animation-duration:${rnd(9, 15).toFixed(1)}s;animation-delay:-${rnd(0, 12).toFixed(1)}s"></b>`).join('');
    box.innerHTML = `<div class="tvb-party">
      <div class="tvb-balloons">${baloes}</div>
      <div class="tvb-confetti">${confete}</div>
      <div class="tvb-box">
        <span class="tvb-cake">${I('cake', 64)}</span>
        <span class="tvb-kicker">Hoje é dia de festa no Imperador</span>
        <h2>Feliz aniversário</h2>
        <strong class="tvb-name">${esc(party.name)}</strong>
        ${party.table ? `<p class="tvb-table">${esc(party.table)}</p>` : ''}
        <p class="tvb-msg">${party.message ? esc(party.message) : 'Muitas felicidades! Hoje a casa brinda com você.'}</p>
      </div></div>`;
    chime();
  }
  function chime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = chime.ctx || (chime.ctx = new AC());
      if (ctx.state === 'suspended') ctx.resume();
      // primeira frase do "Parabéns a você" em sininhos (melodia de domínio público)
      const notas = [[392, 0, .3], [392, .35, .15], [440, .5, .5], [392, 1, .5], [523, 1.5, .5], [494, 2, .9]];
      const t0 = ctx.currentTime + 0.05;
      notas.forEach(([f, t, d]) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle'; o.frequency.value = f * 2;
        g.gain.setValueAtTime(0.0001, t0 + t);
        g.gain.exponentialRampToValueAtTime(0.18, t0 + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + t + d + 0.6);
        o.connect(g); g.connect(ctx.destination);
        o.start(t0 + t); o.stop(t0 + t + d + 0.7);
      });
    } catch (e) { /* sem som */ }
  }

  // Faixa com os preços do cardápio (só o que está disponível hoje)
  function paintTicker() {
    const el = document.getElementById('tvsTicker');
    if (!el) return;
    const itens = (salon && salon.prices) || [];
    const sig = JSON.stringify(itens);
    if (sig === tickerSig) return;      // não reinicia a animação à toa
    tickerSig = sig;
    el.hidden = !itens.length;
    if (!itens.length) { el.innerHTML = ''; document.body.classList.remove('tvs-has-ticker'); return; }
    document.body.classList.add('tvs-has-ticker');
    const brl = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    let cat = '';
    const parts = itens.map(x => {
      const head = x.cat && x.cat !== cat ? `<span class="tvs-tk-cat">${esc(x.cat)}</span>` : '';
      cat = x.cat;
      return `${head}<span class="tvs-tk-item">${esc(x.name)} <b>${brl(x.price)}</b></span>`;
    }).join('');
    const secs = Math.max(30, itens.length * 4.5);
    el.innerHTML = `<span class="tvs-tk-label">Cardápio</span><div class="tvs-tk-track"><div class="tvs-tk-run" style="animation-duration:${secs}s">${parts}${parts}</div></div>`;
  }

  function salonPaintError() {
    if (!dock) return;
    dock.innerHTML = `<div class="tvs-error"><img src="/img/logo-imperador.webp" alt="" /><p>${esc(salonError)}</p></div>`;
  }

  if (IS_SALON) {
    setTimeout(tvTick, 50);
    setInterval(tvTick, 4000);
    // Se o link ficou sem resposta (TV hibernou, Wi-Fi caiu), recarrega a página sozinho
    setInterval(() => { if (salonError && SALON_KEY) location.reload(); }, 5 * 60 * 1000);
  } else {
    fetchMusic();
  }

  return { open, close, search, request, like, enabled, fetchMusic, fullscreen: () => fullscreen() };
})();
window.ImperadorMusica = ImperadorMusica;
