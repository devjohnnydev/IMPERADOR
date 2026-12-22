/* ==========================================================================
   IMPERADOR — TV DO SALÃO   /?view=tv&chave=...   (fonte; o navegador recebe public/salao/tv.js)
   Várias TVs podem abrir o mesmo link: todas tocam o mesmo clipe, no mesmo ponto
   (pelo horário de início salvo no servidor), e a fila anda junto.
   O Babel resolve a SINTAXE. APIs ausentes não: aqui não use fetch, Promise, URLSearchParams,
   Array.from, includes, padStart, NodeList.forEach, nem pointer events sem alternativa.
   ========================================================================== */
(() => {
  const ICONES = __ICONES__;
  const Boot = window.TVBoot;
  let CHAVE = Boot.chave;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const I = (n, t) => (ICONES[n] || '').replace(/__T__/g, t);

  // Modo pelo que o navegador realmente suporta, nunca pelo nome da TV
  const sup = (p, v) => !!(window.CSS && CSS.supports && CSS.supports(p, v));
  const MODERNO = sup('inset', '0px') && sup('width', 'clamp(1px, 2px, 3px)') && typeof window.PointerEvent === 'function';
  document.documentElement.className = MODERNO ? 'moderno' : 'legado';

  // ------------------------------------------------------------------ Servidor
  function pedir(metodo, url, corpo, ok, falhou) {
    const x = new XMLHttpRequest();
    let fim = false;
    const erro = () => { if (!fim) { fim = true; falhou(); } };
    x.open(metodo, url, true);
    x.timeout = 12000;
    if (corpo) x.setRequestHeader('Content-Type', 'application/json');
    x.onload = () => {
      if (fim) return;
      let d = null;
      try { d = JSON.parse(x.responseText); } catch (e) { /* resposta que não é do sistema */ }
      if (!d || x.status >= 500 || x.status === 429) { erro(); return; }
      fim = true;
      ok(d);
    };
    x.onerror = erro; x.ontimeout = erro; x.onabort = erro;
    x.send(corpo ? JSON.stringify(corpo) : null);
  }

  let salon = null, music = null;
  let clockSkew = 0;          // diferença entre o relógio do servidor e o da TV (ms)
  let falhas = 0;
  const VERSAO = (/tv\.js\?v=([a-z0-9]+)/.exec((document.querySelector('script[src*="tv.js?v="]') || {}).src || '') || [])[1] || '';
  // O sistema foi atualizado: a TV recarrega sozinha (uma vez só por versão, para nunca ficar em laço)
  function atualizar(nova) {
    if (!nova || !VERSAO || nova === VERSAO) return false;
    try {
      if (sessionStorage.getItem('IMPERADOR_TV_V') === nova) return false;
      sessionStorage.setItem('IMPERADOR_TV_V', nova);
    } catch (e) { return false; }
    location.reload();
    return true;
  }
  let guardada = false;       // a chave que funcionou fica guardada nesta TV: da próxima vez basta abrir /tv
  let advancing = false;

  function aplicar(d, t0) {
    salon = d;
    music = d.music;
    if (music && music.serverMs) {
      const skew = music.serverMs - (t0 + Date.now()) / 2;
      clockSkew = clockSkew ? clockSkew * 0.7 + skew * 0.3 : skew;
    }
  }
  // Em que segundo do clipe as TVs devem estar agora
  function elapsed(now) {
    if (!now || !now.startedMs) return 0;
    return Math.max(0, (Date.now() + clockSkew - now.startedMs) / 1000);
  }

  // Um pedido por vez; sem conexão, espera cada vez mais (até 20 s)
  let tickTimer = null, buscando = false;
  function agendar() {
    clearTimeout(tickTimer);
    tickTimer = setTimeout(tick, falhas ? Math.min(20000, 4000 * falhas) : 4000);
  }
  function tick() {
    if (buscando) return;
    if (!CHAVE) { conectar(); return; }
    buscando = true;
    const t0 = Date.now();
    pedir('GET', '/api/tv/salao?chave=' + encodeURIComponent(CHAVE) + '&v=' + VERSAO + '&_=' + t0, null, (d) => {
      buscando = false;
      falhas = 0; avisoConexao();
      if (!d.ok) {
        // Link trocado no painel: esquece a chave antiga e mostra os 4 números para conectar de novo
        CHAVE = ''; Boot.usar('');
        pararVideo();
        conectar();
        return;
      }
      if (!guardada) { guardada = true; Boot.usar(CHAVE); }
      if (atualizar(d.versao)) return;
      agendar();
      aplicar(d, t0);
      seguir();
    }, () => {
      // sem conexão: continua tocando o que está na tela
      buscando = false;
      falhas++; avisoConexao(); agendar();
      if (falhas > 1) Boot.falha('Sem resposta do sistema. Confira a internet da TV. Tentando de novo…');
    });
  }
  function soPropaganda() { return !!(salon.ads && salon.ads.mode === 'sempre'); }
  function temMusica() { return !!(music.queue.length || (music.autoplay && music.libraryCount) || music.playlistCount || music.ritmo); }
  function seguir() {
    if (!music) return;
    if (!player && !carregandoYT) iniciarPlayer();
    const now = music.now;
    if (soPropaganda()) { syncPlayer(); pintar(); return; }
    if (!now && temMusica()) { pintar(); advance(''); return; }
    // Clipe que já deveria ter acabado (ex.: TVs desligadas): segue a fila
    if (now && now.seconds && elapsed(now) > now.seconds + (tocandoAgora(now) ? 90 : 8)) { pintar(); advance(now.id); return; }
    // Sem vídeo nesta TV e sem duração conhecida: vale o limite do painel
    if (now && semVideo && !now.seconds && elapsed(now) > (music.maxMinutes || 8) * 60) { advance(now.id); return; }
    if (semVideo && playerReady && now && now.id !== idFalho) { semVideo = false; playingId = ''; }
    syncPlayer();
    pintar();
  }
  function advance(currentId) {
    if (advancing) return;
    advancing = true;
    const t0 = Date.now();
    pedir('POST', '/api/tv/salao/proxima', { chave: CHAVE, currentId: currentId }, (d) => {
      advancing = false;
      if (!d.ok) return;
      aplicar(d, t0); syncPlayer(); pintar();
    }, () => { advancing = false; /* tenta de novo no próximo ciclo */ });
  }

  // ------------------------------------------------------------------ Tela
  const tv = document.createElement('div');
  tv.id = 'tvMusic';
  tv.className = 'tvs';
  tv.innerHTML = `
    <div class="tvs-main">
      <div class="tvm-screen"><div class="tvm-player" id="tvmCaixa"></div>
        <div class="tvs-hit"></div>
        <div class="tvs-capa" id="tvsCapa" hidden></div>
        <img class="tvs-mark" src="/img/logo-imperador-sm.webp" alt="">
        <div class="tvm-idle" id="tvmIdle">
          <img class="tvs-idle-logo" src="/img/logo-imperador.webp" alt="">
          <strong>Peça sua música</strong>
          <small>No cardápio da mesa, toque em <b>Pedir música</b>. A sua aparece aqui com o seu nome.</small>
        </div>
        <div class="tvs-lower" id="tvsLower"></div>
        <button class="tvm-sound" id="tvmSound" hidden>${I('bell', 22)} <span>Aperte OK para ligar o som</span></button>
      </div>
      <div class="tvs-side">
        <div class="tvs-brand"><img src="/img/logo-imperador-sm.webp" alt=""><div><strong id="tvsName"></strong><small id="tvsIg"></small></div></div>
        <div class="tvm-info" id="tvmInfo"></div>
      </div>
      <div class="tvs-ads" id="tvsAds" hidden></div>
      <div class="tvs-bar" id="tvsBar">
        <button id="btFull">${I('monitor', 24)} <span id="btFullTxt">Tela cheia</span></button>
        <button id="btSom">${I('bell', 24)} <span>Ligar o som</span></button>
        <button id="btLista">${I('layers', 24)} <span>Lista</span></button>
        <button id="btRec">${I('refresh', 24)} <span>Recarregar</span></button>
      </div>
      <div class="tvs-off" id="tvsOff" hidden>Sem conexão. Tentando de novo…</div>
    </div>
    <div class="tvs-ticker" id="tvsTicker" hidden></div>
    <div id="tvsCall"></div>
    <div id="tvsBday"></div>
    <div class="tvs-par" id="tvsPar" hidden><img src="/img/logo-imperador-sm.webp" alt="">
      <p>Para conectar esta TV, abra o <b>painel</b> no celular ou computador,<br>entre em <b>TV do salão</b> e digite:</p>
      <strong id="tvsParCod">· · · ·</strong>
      <p class="tvs-par-msg" id="tvsParMsg">Gerando o código…</p>
      <p class="tvs-par-site">Endereço do sistema: <span id="tvsParSite"></span></p></div>`;
  document.body.appendChild(tv);

  // Conectar sem digitar link: a TV mostra 4 números e a equipe confirma no painel
  let conectando = false, parTimer = null;
  function conectar() {
    if (conectando) return;
    conectando = true;
    // Sai do link antigo: ao recarregar, vale a chave que esta TV guardar
    if (location.search) { try { history.replaceState(null, '', '/tv'); } catch (e) { /* ignora */ } }
    clearTimeout(tickTimer);
    $('tvsPar').hidden = false;
    $('tvsParSite').textContent = location.host;
    novoCodigo();
  }
  function novoCodigo() {
    clearTimeout(parTimer);
    pedir('POST', '/api/tv/parear', {}, (d) => {
      Boot.pronta();
      if (!d.ok) { $('tvsParMsg').textContent = d.error; parTimer = setTimeout(novoCodigo, 30000); return; }
      $('tvsParCod').textContent = d.codigo;
      $('tvsParMsg').textContent = 'Esperando a confirmação no painel…';
      esperarCodigo(d.token);
    }, () => {
      Boot.pronta();
      $('tvsParMsg').textContent = 'Sem resposta do sistema. Confira a internet da TV. Tentando de novo…';
      parTimer = setTimeout(novoCodigo, 8000);
    });
  }
  function esperarCodigo(token) {
    parTimer = setTimeout(() => {
      pedir('GET', '/api/tv/parear?token=' + encodeURIComponent(token) + '&_=' + Date.now(), null, (d) => {
        if (d.status === 'ok' && d.chave) {
          CHAVE = d.chave; Boot.usar(CHAVE); guardada = true;
          conectando = false; $('tvsPar').hidden = true;
          tick();
        } else if (d.status === 'expirou') novoCodigo();
        else esperarCodigo(token);
      }, () => esperarCodigo(token));
    }, 3000);
  }

  function avisoConexao() { $('tvsOff').hidden = falhas < 3; }
  function pararVideo() {
    if (playerReady && playingId) { try { player.stopVideo(); } catch (e) { /* ignora */ } playingId = ''; }
  }

  // ------------------------------------------------------------------ Player do YouTube
  let player = null, playerReady = false, carregandoYT = false;
  let idFalho = '';           // item em que o clipe falhou (no próximo, tenta de novo)
  let semVideo = false;       // esta TV não consegue tocar o clipe: mostra a capa
  let jaTocou = false, errosSeguidos = 0;
  let playingId = '';         // id do item da fila que está no player
  let needsSound = false;
  let tentouSom = false;
  let ultimoId = '';
  let repetidas = 0;          // novas tentativas do mesmo clipe depois de uma falha passageira
  let doInicio = '';          // clipe que não abriu no meio: toca do começo, sem acompanhar o ponto da fila
  let carga = 0;              // conta as cargas, para um temporizador antigo não mexer na nova
  let retoma = null;          // erro do player no meio do clipe: volta do ponto onde parou {id, t}
  let errosClipe = 0, idErros = '', pontoErro = -99;
  let livre = '';             // clipe que voltou de um erro: esta TV segue o próprio tempo, sem pular para alcançar a fila
  let lento = 0;              // quando o clipe carregou devagar pela última vez (internet)
  let ytTimer = null;

  function falhouVideo(motivo) {
    if (semVideo) return;
    semVideo = true;
    idFalho = playingId;
    Boot.registrar('video', motivo);
    if (music) pintar();
    setTimeout(() => {        // tenta de novo mais tarde, sem recarregar a página
      if (!semVideo) return;
      semVideo = false; errosSeguidos = 0; playingId = '';
      if (!playerReady) { try { if (player) player.destroy(); } catch (e) { /* ignora */ } player = null; carregandoYT = false; }
      seguir();
    }, 5 * 60 * 1000);
  }
  function iniciarPlayer() {
    carregandoYT = true;
    clearTimeout(ytTimer);
    ytTimer = setTimeout(() => { if (!playerReady) falhouVideo('o player do YouTube não abriu em 30 s'); }, 30000);
    if (window.YT && window.YT.Player) { criarPlayer(); return; }
    window.onYouTubeIframeAPIReady = criarPlayer;
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => falhouVideo('o YouTube não carregou');
    document.getElementsByTagName('head')[0].appendChild(s);
  }
  function criarPlayer() {
    $('tvmCaixa').innerHTML = '<div id="tvmPlayer"></div>';
    player = new YT.Player('tvmPlayer', {
      width: '100%', height: '100%',
      playerVars: { autoplay: 1, controls: 0, rel: 0, modestbranding: 1, iv_load_policy: 3, playsinline: 1, fs: 0, disablekb: 1, origin: location.protocol + '//' + location.host },
      events: {
        onReady: () => { playerReady = true; clearTimeout(ytTimer); syncPlayer(); },
        onStateChange: (ev) => {
          if (ev.data === YT.PlayerState.PLAYING) { jaTocou = true; errosSeguidos = 0; repetidas = 0; religarSom(); if (semVideo) { semVideo = false; pintar(); } }
          if (ev.data === YT.PlayerState.BUFFERING) lento = Date.now();
          if (ev.data === YT.PlayerState.ENDED) advance(playingId);
        },
        onError: (ev) => {
          // 5 = falha do player, muitas vezes passageira (internet): volta do ponto onde parou, nunca do começo.
          // Erro de novo no mesmo ponto: pula alguns segundos. Insistiu: passa para a próxima música.
          if (ev.data === 5 && playingId) {
            let t = 0;
            try { t = player.getCurrentTime() || 0; } catch (e) { /* ignora */ }
            if (idErros !== playingId) { idErros = playingId; errosClipe = 0; pontoErro = -99; }
            const mesmoPonto = Math.abs(t - pontoErro) < 8;
            errosClipe++;
            pontoErro = t;
            if (errosClipe <= 6) {
              const c = carga, id = playingId;
              retoma = { id: id, t: t > 1 ? t + (mesmoPonto ? 3 * errosClipe : 0) : 0 };
              setTimeout(() => { if (carga === c && playingId === id && estado() !== 1) { playingId = ''; syncPlayer(); } }, 1200);
              return;
            }
            if (jaTocou) { advance(playingId); return; }
          }
          errosSeguidos++;
          // 2/100/101/150 = problema do clipe: passa para o próximo, como sempre.
          // Outros códigos, ou vários seguidos, = problema desta TV: não pula a fila dos clientes.
          const doClipe = ev.data === 2 || ev.data === 100 || ev.data === 101 || ev.data === 150;
          if (doClipe && errosSeguidos <= 5) advance(playingId);
          else falhouVideo('erro ' + ev.data + ' do player');
        },
      },
    });
  }
  function estado() { try { return player.getPlayerState(); } catch (e) { return -9; } }
  // Este clipe está tocando (ou carregando) nesta TV agora
  function tocandoAgora(now) { return playerReady && !semVideo && playingId === now.id && (estado() === 1 || estado() === 3); }
  // Às vezes o YouTube não abre o clipe no meio (TV ligada com a música já andando).
  // Melhor tocar do começo do que ficar sem vídeo.
  function tocarDoInicio() {
    doInicio = playingId;
    playingId = '';
    syncPlayer();
  }
  function syncPlayer() {
    if (!playerReady || !music || semVideo) return;
    const now = music.now;
    if (!now) {
      if (playingId) { try { player.stopVideo(); } catch (e) { /* ignora */ } playingId = ''; }
      return;
    }
    const pos = elapsed(now);
    if (now.id !== playingId) {
      const id = playingId = now.id;
      if (id !== ultimoId) { ultimoId = id; repetidas = 0; retoma = null; livre = ''; }
      let inicio = pos > 2 && doInicio !== id ? pos : 0;
      if (retoma && retoma.id === id) { inicio = retoma.t; livre = id; retoma = null; }
      player.loadVideoById({ videoId: now.videoId, startSeconds: inicio });
      const c = ++carga;
      setTimeout(checarSom, MODERNO ? 2500 : 6000);
      setTimeout(() => {      // parado sem avisar erro
        const st = estado();
        if (carga !== c || doInicio === id || (st !== -1 && st !== 3) || player.getCurrentTime() > inicio + 1) return;
        // voltando de um erro: tenta de novo um pouco à frente do mesmo ponto, não do começo
        if (livre === id && errosClipe < 6) { errosClipe++; retoma = { id: id, t: inicio + 2 }; playingId = ''; syncPlayer(); }
        else if (livre === id) advance(id);     // não voltou de jeito nenhum: segue para a próxima, sem recomeçar esta
        else tocarDoInicio();
      }, MODERNO ? 12000 : 25000);
      setTimeout(() => { if (!jaTocou && playingId === id && carga === c) falhouVideo('o clipe não começou em 40 s (estado ' + estado() + ')'); }, 40000);
      return;
    }
    try {
      // Mantém as TVs juntas: se esta se adiantou ou ficou muito para trás, pula para o ponto certo.
      // Atraso pequeno (a internet segurou o clipe) não pula: pular obriga a carregar de novo e trava outra vez.
      const st = estado(), dif = player.getCurrentTime() - pos;
      const tolera = dif < 0 ? (MODERNO ? 25 : 35) : (MODERNO ? 4 : 12);
      if (st === 1 && doInicio !== now.id && livre !== now.id && now.startedMs && Date.now() - lento > 20000 && Math.abs(dif) > tolera) player.seekTo(pos, true);
      if (st === 2) player.playVideo();
      // Limite de duração definido no painel
      if (player.getCurrentTime() > (music.maxMinutes || 8) * 60) advance(playingId);
    } catch (e) { /* ignora */ }
  }
  function checarSom() {
    if (!playerReady || semVideo || !playingId) return;
    if (livre === playingId) return;    // voltando de um erro de internet: o som já estava liberado, não põe no mudo
    const st = estado();
    if (st !== 1 && st !== 3) {
      // O navegador bloqueou o som: toca sem som e pede um OK
      player.mute(); player.playVideo();
      needsSound = true;
    }
    $('tvmSound').hidden = !needsSound && !(player.isMuted && player.isMuted());
  }
  // O clipe começou mudo (navegador bloqueou ou a internet demorou): tenta voltar o som sozinho, uma vez.
  // Se o navegador não deixar, ele pausa o vídeo; aí continua mudo, com o aviso para apertar OK.
  function religarSom() {
    if (!needsSound || tentouSom) return;
    tentouSom = true;
    setTimeout(() => {
      if (!needsSound || estado() !== 1) { tentouSom = false; return; }
      player.unMute(); player.setVolume(100);
      setTimeout(() => {
        if (!needsSound) return;
        if (estado() === 1 || estado() === 3) { needsSound = false; $('tvmSound').hidden = true; }
        else { player.mute(); player.playVideo(); }
      }, 1500);
    }, 1000);
  }
  function ligarSom() {
    if (!playerReady) return;
    try { player.unMute(); player.setVolume(100); if (estado() !== 1) player.playVideo(); } catch (e) { /* ignora */ }
    needsSound = false;
    $('tvmSound').hidden = true;
  }

  // ------------------------------------------------------------------ Pintura
  const pintado = {};
  // Só mexe na tela quando o conteúdo muda (a TV não redesenha tudo a cada 4 s)
  function html(id, h) { if (pintado[id] !== h) { pintado[id] = h; $(id).innerHTML = h; } }
  let lastLikes = {};
  function pintar() {
    if (!music) return;
    Boot.pronta();
    const now = music.now;
    const novos = {};
    const pop = (x) => { const was = lastLikes[x.id]; novos[x.id] = x.likes; return was != null && x.likes > was ? 'pop' : ''; };
    $('tvmIdle').hidden = !!now;
    $('tvsName').textContent = salon.brandName || '';
    $('tvsIg').textContent = salon.instagram || '';
    html('tvsLower', now ? `
      <span class="tvm-kicker">${now.curtida ? 'Mais curtidas da noite' : now.ritmo ? `Continuando no ritmo${now.ritmo === 'mesmo estilo' ? '' : ': ' + esc(now.ritmo)}` : now.house ? 'Seleção da casa' : 'Tocando agora'}</span>
      <strong>${esc(now.title)}</strong>
      <span class="tvs-by"><span>${now.house ? 'Peça a sua pelo cardápio da mesa' : `pedida por <b>${esc(now.name)}</b>${now.table ? ` · ${esc(now.table)}` : ''}`}</span>
        <span class="tvm-likes ${pop(now)}">${I('heart', 18)} ${now.likes || 0}</span></span>` : '');
    $('tvsCapa').hidden = !(semVideo && now);
    if (semVideo && now) html('tvsCapa', `<img src="https://i.ytimg.com/vi/${encodeURIComponent(now.videoId)}/hqdefault.jpg" alt=""><p>O clipe não abriu nesta TV. A fila continua normalmente.</p>`);
    const promos = salon.promos || [];
    const bdays = salon.birthdays || [], reis = salon.kings || [];
    html('tvmInfo', `
      ${bdays.length ? `<div class="tvs-bday">${I('cake', 30)}<div><span class="tvm-kicker">${bdays.length > 1 ? 'Aniversariantes' : 'Aniversariante'} de hoje</span>
        <strong>${bdays.map(b => esc(b.name)).join(' · ')}</strong><small>Parabéns! O Imperador celebra com você.</small></div></div>` : ''}
      ${reis.length ? `<div class="tvs-bday tvs-rei"><img class="tvs-coroa" src="/img/coroa-rei.png" alt=""><div><span class="tvm-kicker">${reis.length > 1 ? 'Camarote Real' : titulo(reis[0].title)}</span>
        <strong>${reis.map(b => esc(b.name)).join(' · ')}</strong><small>${reis.length > 1 ? 'O Imperador brinda com vocês.' : esc(reis[0].drink)}</small></div></div>` : ''}
      <div class="tvm-next">
        <h3>A seguir ${music.queue.length ? `<small>${music.queue.length}</small>` : ''}</h3>
        ${music.queue.length ? `<ol>${music.queue.slice(0, 7).map((x, i) => `<li>
          <span class="tvm-pos">${i + 1}</span>
          <div><strong>${esc(x.title)}</strong><small>${esc(x.name)}${x.table ? ` · ${esc(x.table)}` : ''}</small></div>
          <span class="tvm-likes ${pop(x)}">${I('heart', 16)} ${x.likes || 0}</span></li>`).join('')}</ol>`
          : `<p class="tvm-empty">${music.enabled ? (music.ritmo && music.ritmo !== 'mesmo estilo' ? `Sem pedidos na fila: seguimos no ritmo ${esc(music.ritmo)}. A próxima pode ser a sua.` : 'A fila está vazia. A próxima pode ser a sua.') : 'Pedidos de música pausados no momento.'}</p>`}
      </div>
      <div class="tvs-pe">
      ${promos.length ? `<div class="tvs-promo"><span class="tvm-kicker">Hoje no Imperador</span><p>${esc(promos[Math.floor(Date.now() / 12000) % promos.length])}</p></div>` : ''}
      <p class="tvm-cta">${I('sparkles', 18)} <span>Peça e curta músicas pelo cardápio da mesa</span></p></div>`);
    lastLikes = novos;
    const call = salon.call;
    html('tvsCall', call ? `<div class="tvs-over tv-call"><div class="tvs-centro"><div class="tv-call-box"><span class="tv-call-icon">${I('megaphone', 64)}</span>
      <h2>${esc(call.name)}</h2><p>por favor, compareça: <strong>${esc(call.place)}</strong></p>${call.message ? `<small>${esc(call.message)}</small>` : ''}</div></div></div>` : '');
    pintarPropaganda();
    pintarPrecos();
    pintarFesta();
  }

  // Homenagens em tela cheia (aniversário e rei do camarote), pelos minutos escolhidos no painel
  const TITULO = { rei: 'Rei do Camarote', rainha: 'Rainha do Camarote', grupo: 'Camarote Real' };
  const titulo = (t) => TITULO[t] || (t ? esc(t) : TITULO.rei);    // ou o título escrito no painel (ex.: "O Bigode")
  const rnd = (a, b) => (a + Math.random() * (b - a)).toFixed(1);
  // leve = a música continua: confete parado (só enfeite). Animação contínua por cima do clipe trava o vídeo em TV fraca.
  function confetes(cores, leve) {
    let h = '';
    for (let i = 0; i < (leve ? 36 : MODERNO ? 90 : 26); i++) {
      h += leve ? `<i style="left:${rnd(0, 100)}%;top:${rnd(0, 96)}%;background:${cores[i % cores.length]};width:${rnd(6, 13)}px;height:${rnd(10, 22)}px;-webkit-transform:rotate(${rnd(0, 180)}deg);transform:rotate(${rnd(0, 180)}deg)"></i>`
        : `<i style="left:${rnd(0, 100)}%;background:${cores[i % cores.length]};width:${rnd(6, 13)}px;height:${rnd(10, 22)}px;animation-duration:${rnd(4.5, 9)}s;animation-delay:-${rnd(0, 9)}s"></i>`;
    }
    return `<div class="tvb-confetti">${h}</div>`;
  }
  let bdayKey = '';
  function pintarFesta() {
    // Se houver duas ao mesmo tempo, vale a enviada por último; quando ela acaba, a outra volta
    const party = (salon.birthdays || []).concat(salon.kings || []).filter(b => b.party).sort((a, b) => (a.at < b.at ? -1 : 1)).pop();
    const key = party ? party.id + '|' + party.at : '';
    if (key === bdayKey) return;            // não reinicia a animação a cada atualização
    bdayKey = key;
    silenciar(!!(party && party.pause));
    if (!party) { $('tvsBday').innerHTML = ''; return; }
    if (party.drink) { festaRei(party); return; }
    const cores = ['#c9a24e', '#f3d27a', '#e8486b', '#4fc3f7', '#9be15d', '#b388ff', '#ffffff', '#ff9f43'];
    const nb = MODERNO ? 9 : 5;
    let baloes = '';
    const leve = !party.pause;
    for (let i = 0; i < nb; i++) baloes += `<b style="left:${(i * 100 / nb + Math.random() * 6).toFixed(1)}%;background-color:${cores[(i * 3) % 8]};${leve ? `bottom:auto;top:${rnd(2, 70)}%` : `animation-duration:${rnd(9, 15)}s;animation-delay:-${rnd(0, 12)}s`}"></b>`;
    $('tvsBday').innerHTML = `<div class="tvs-over tvb-party${leve ? ' leve' : ''}">
      <div class="tvb-balloons">${baloes}</div>
      ${confetes(cores, leve)}
      <div class="tvs-centro"><div class="tvb-box">
        <span class="tvb-cake">${I('cake', 110)}</span>
        <span class="tvb-kicker">Hoje é dia de festa no Imperador</span>
        <h2>Feliz aniversário</h2>
        <strong class="tvb-name${party.name.length > 14 ? ' longo' : ''}">${esc(party.name)}</strong>
        ${party.table ? `<p class="tvb-table">${esc(party.table)}</p>` : ''}
        <p class="tvb-msg">${party.message ? esc(party.message) : 'Muitas felicidades! Hoje a casa brinda com você.'}</p>
      </div></div></div>`;
    // primeira frase do "Parabéns a você" em sininhos (melodia de domínio público), só com a música parada
    if (party.pause) sininho([[392, 0, .3], [392, .35, .15], [440, .5, .5], [392, 1, .5], [523, 1.5, .5], [494, 2, .9]]);
  }
  function festaRei(r) {
    const grupo = r.title === 'grupo';
    $('tvsBday').innerHTML = `<div class="tvs-over tvb-party tvr${r.pause ? '' : ' leve'}">
      <div class="tvr-raios"></div>
      ${confetes(['#c9a24e', '#f3d27a', '#fff3c4', '#a87f2f'], !r.pause)}
      <div class="tvs-centro"><div class="tvr-box${r.image ? '' : ' sem-foto'}">
        ${r.image ? `<div class="tvr-foto${r.image.indexOf('/img/') === 0 ? ' recorte' : ''}"><img id="tvrFoto" src="${esc(r.image)}" alt=""></div>` : ''}
        <div class="tvr-texto">
          <img class="tvr-coroa" src="/img/coroa-rei.png" alt="">
          <h2>${titulo(r.title)}</h2>
          <strong class="tvb-name${r.name.length > 10 ? ' longo' : ''}">${esc(r.name)}</strong>
          ${r.table ? `<p class="tvr-mesa">${esc(r.table)}</p>` : ''}
          <p class="tvr-bebida"><small>${grupo ? 'escolheram' : 'escolheu'}</small>${esc(r.drink)}</p>
          <p class="tvb-msg">${r.message ? esc(r.message) : `Bom gosto é para poucos. O Imperador brinda com ${grupo ? 'vocês' : 'você'}!`}</p>
        </div>
      </div></div></div>`;
    const foto = $('tvrFoto');
    if (foto) foto.onerror = () => { const c = foto.parentNode; c.parentNode.className += ' sem-foto'; c.parentNode.removeChild(c); };
    if (r.pause) sininho([[392, 0, .18], [392, .2, .18], [392, .4, .18], [523, .6, .7], [392, 1.3, .3], [523, 1.6, .3], [659, 1.9, .3], [784, 2.2, 1.2]]);   // fanfarra
  }
  // "Parar a música" na homenagem: tira o som do clipe (a fila segue no tempo certo) e devolve no fim.
  // Com a música continuando, a TV não toca a fanfarra: em muitas TVs um segundo som cala o YouTube.
  let mudoFesta = false;
  function silenciar(sim) {
    if (sim === mudoFesta || !playerReady) return;
    mudoFesta = sim;
    try {
      if (sim) player.mute();
      else if (!needsSound) { player.unMute(); player.setVolume(100); if (player.getPlayerState() === 2) player.playVideo(); }
    } catch (e) { /* ignora */ }
  }
  let audio = null;
  function sininho(notas) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = audio || (audio = new AC());
      if (ctx.state === 'suspended') ctx.resume();
      const t0 = ctx.currentTime + 0.05;
      notas.forEach(n => {
        const o = ctx.createOscillator(), g = ctx.createGain(), t = t0 + n[1];
        o.type = 'triangle'; o.frequency.value = n[0] * 2;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + n[2] + 0.6);
        o.connect(g); g.connect(ctx.destination);
        o.start(t); o.stop(t + n[2] + 0.7);
      });
    } catch (e) { /* sem som */ }
  }

  // Faixa com os preços do cardápio (só o que está disponível hoje)
  let tickerSig = '', paginaTimer = null;
  const brl = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  // ------------------------------------------------------------------ Propaganda: imagens, textos e o cardápio
  let propaganda = false, adsSig = '', adsUlt = '', adsTimer = null, adsPag = [], adsI = 0;
  // "Por cima da música": aparece por alguns segundos a cada tantos minutos, contando de quando foi ligada (igual em todas as TVs)
  function janelaJunto(ads) {
    if (ads.mode !== 'junto' || !ads.sinceMs) return false;
    const s = (Date.now() + clockSkew - ads.sinceMs) / 1000, ciclo = Math.max(2, ads.everyMinutes || 10) * 60;
    return s >= -5 && ((s % ciclo) + ciclo) % ciclo < Math.max(10, ads.showSeconds || 30);
  }
  function paginasPropaganda(ads) {
    const pags = (ads.slides || []).map(x => ({ tipo: 'arte', image: x.image, text: x.text }));
    // Cardápio: até 7 itens por quadro, dois quadros por tela, sem deixar quadro quase vazio
    const cats = [], quadros = [];
    (ads.menu || []).forEach(x => {
      const c = cats[cats.length - 1];
      if (c && c.nome === x.cat) c.itens.push(x); else cats.push({ nome: x.cat, itens: [x] });
    });
    cats.forEach(c => {
      const n = Math.ceil(c.itens.length / Math.ceil(c.itens.length / 7));
      for (let i = 0; i < c.itens.length; i += n) quadros.push({ nome: c.nome, itens: c.itens.slice(i, i + n) });
    });
    for (let i = 0; i < quadros.length; i += 2) pags.push({ tipo: 'menu', quadros: quadros.slice(i, i + 2) });
    return pags;
  }
  function mostrarPagina() {
    const p = adsPag[adsI % adsPag.length], el = $('tvsAds');
    if (p.tipo === 'menu') {
      el.innerHTML = `<div class="tvs-ad-menu"><img class="tvs-ad-logo" src="/img/logo-imperador-sm.webp" alt="">
        <div class="tvs-ad-quadros">${p.quadros.map(q => `<div class="tvs-ad-quadro"><h2>${esc(q.nome || 'Cardápio')}</h2>
          ${q.itens.map(x => `<div class="tvs-ad-item"><span>${esc(x.name)}</span><i></i><b>${brl(x.price)}</b></div>${x.desc ? `<p class="tvs-ad-desc">${esc(x.desc)}</p>` : ''}`).join('')}</div>`).join('')}</div>
        <p class="tvs-ad-pe">${soPropaganda() ? esc(salon.instagram || '') : 'Peça sua música pelo cardápio da mesa'}</p></div>`;
    } else if (p.image) {
      el.innerHTML = `<img class="tvs-ad-img" alt="">${p.text ? `<p class="tvs-ad-leg">${esc(p.text)}</p>` : ''}`;
      const im = el.firstChild;
      im.onerror = () => { im.onerror = null; im.src = '/img/logo-imperador.webp'; };
      im.src = p.image;
    } else {
      el.innerHTML = `<div class="tvs-ad-texto"><img src="/img/logo-imperador-sm.webp" alt=""><strong>${esc(p.text)}</strong></div>`;
    }
    const prox = adsPag[(adsI + 1) % adsPag.length];
    if (prox.image) new Image().src = prox.image;     // já deixa a próxima imagem carregada
  }
  function pintarPropaganda() {
    const ads = salon.ads || {};
    const quer = soPropaganda() || janelaJunto(ads) || (!music.now && !temMusica());
    const sig = quer ? JSON.stringify([ads.slides, ads.menu, ads.seconds, soPropaganda()]) : '';
    if (sig === adsSig) return;
    adsSig = sig;
    clearInterval(adsTimer);
    adsPag = quer ? paginasPropaganda(ads) : [];
    propaganda = adsPag.length > 0;
    $('tvsAds').hidden = !propaganda;
    if (!propaganda) { $('tvsAds').innerHTML = ''; return; }
    if (sig !== adsUlt) { adsUlt = sig; adsI = 0; } else adsI++;     // mesma propaganda: continua de onde parou
    mostrarPagina();
    if (adsPag.length > 1) adsTimer = setInterval(() => { adsI++; mostrarPagina(); }, Math.max(5, ads.seconds || 12) * 1000);
  }

  // a janela da propaganda abre e fecha no segundo certo, sem esperar a próxima atualização
  setInterval(() => { if (salon && music && salon.ads && salon.ads.mode === 'junto') { pintarPropaganda(); pintarPrecos(); } }, 1000);

  function pintarPrecos() {
    const el = $('tvsTicker');
    const itens = propaganda ? [] : salon.prices || [];   // a propaganda usa a tela toda
    const sig = JSON.stringify(itens);
    if (sig === tickerSig) return;      // não reinicia a animação à toa
    tickerSig = sig;
    clearInterval(paginaTimer);
    el.hidden = !itens.length;
    if (!itens.length) { el.innerHTML = ''; return; }
    const item = (x, curto) => `<span class="tvs-tk-item">${esc(x.name)} <b>${brl(x.price)}</b>${x.desc && !curto ? `<small>${esc(x.desc)}</small>` : ''}</span>`;
    const letras = itens.reduce((n, x) => n + x.name.length + x.desc.length * .8 + 14, 0);
    const cat = (x) => (x.cat ? `<span class="tvs-tk-cat">${esc(x.cat)}</span>` : '');
    if (MODERNO) {
      let atual = '';
      const parts = itens.map(x => { const h = x.cat !== atual ? cat(x) : ''; atual = x.cat; return h + item(x); }).join('');
      el.innerHTML = `<span class="tvs-tk-label">Cardápio</span><div class="tvs-tk-track"><div class="tvs-tk-run" style="animation-duration:${Math.max(30, Math.round(letras * .17))}s">${parts}${parts}</div></div>`;
      return;
    }
    // TV antiga: em vez de uma faixa enorme correndo sem parar (pesa na memória), troca de página
    el.innerHTML = '<span class="tvs-tk-label">Cardápio</span><div class="tvs-tk-track"><div class="tvs-tk-page" id="tvsPagina"></div></div>';
    let i = 0;
    const pagina = () => {
      const p = $('tvsPagina'), largura = p.parentNode.clientWidth;
      if (i >= itens.length) i = 0;
      const c = itens[i].cat;
      let h = cat(itens[i]), n = 0;
      while (i < itens.length && itens[i].cat === c) {
        p.innerHTML = h + item(itens[i]);
        if (p.offsetWidth > largura) {
          if (n) break;
          p.innerHTML = h + item(itens[i], true);      // sozinho já não cabe: mostra só o nome e o preço
          h = p.innerHTML; i++; break;
        }
        h += item(itens[i]); i++; n++;
      }
      p.innerHTML = h;
    };
    pagina();
    paginaTimer = setInterval(pagina, 7000);
  }

  // ------------------------------------------------------------------ Tela cheia, lista e controle remoto
  function isFull() { return !!(document.fullscreenElement || document.webkitFullscreenElement || document.webkitIsFullScreen); }
  function fullscreen(sair) {
    const el = document.documentElement;
    if (isFull()) {
      const f = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen;
      if (sair && f) f.call(document);
      return;
    }
    const req = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen;
    if (!req) return;
    try { const r = req.call(el); if (r && r['catch']) r['catch'](() => {}); } catch (e) { /* sem suporte */ }
  }
  const cls = (n, v) => { if (v) tv.classList.add(n); else tv.classList.remove(n); };
  // Tela cheia: a lista se esconde e volta ao mexer o ponteiro; o botão Lista fixa ou esconde
  let peekTimer = null, listaFixa = false;
  function aoMudarTela() {
    listaFixa = false;
    cls('is-full', isFull()); cls('peek', false); cls('sem-lista', false);
    $('btFullTxt').textContent = isFull() ? 'Sair da tela cheia' : 'Tela cheia';
  }
  function espiarLista() {
    if (!isFull() || listaFixa) return;
    cls('peek', true);
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => { if (!listaFixa) cls('peek', false); }, 5000);
  }
  function alternarLista() {
    clearTimeout(peekTimer);
    if (isFull()) { listaFixa = !listaFixa; cls('peek', listaFixa); }
    else cls('sem-lista', !tv.classList.contains('sem-lista'));
  }

  const botoes = [$('btFull'), $('btSom'), $('btLista'), $('btRec')];
  let barTimer = null;
  const barAberta = () => tv.classList.contains('com-barra');
  function fecharBarra() {
    clearTimeout(barTimer);
    cls('com-barra', false);
    if (botoes.indexOf(document.activeElement) >= 0) document.activeElement.blur();
  }
  function abrirBarra(ms) {
    cls('com-barra', true);
    clearTimeout(barTimer);
    barTimer = setTimeout(fecharBarra, ms);
  }
  botoes[0].onclick = () => fullscreen(true);
  botoes[1].onclick = ligarSom;
  botoes[2].onclick = alternarLista;
  botoes[3].onclick = () => location.reload();
  $('tvmSound').onclick = ligarSom;

  const VOLTAR = { 27: 1, 8: 1, 461: 1, 10009: 1 };   // Esc, Backspace, LG webOS, Samsung Tizen
  document.addEventListener('keydown', (e) => {
    const k = e.keyCode || e.which;
    const foco = botoes.indexOf(document.activeElement);
    if (k >= 37 && k <= 40) {
      const passo = k === 37 || k === 38 ? -1 : 1;
      abrirBarra(8000);
      botoes[foco < 0 ? 0 : (foco + passo + botoes.length) % botoes.length].focus();
      e.preventDefault();
    } else if (k === 13) {
      if (foco >= 0) { abrirBarra(8000); return; }   // o botão focado recebe o clique
      ligarSom(); fullscreen(); abrirBarra(4000);
    } else if (VOLTAR[k]) {
      if (barAberta()) { fecharBarra(); e.preventDefault(); }
      else if (listaFixa) { alternarLista(); e.preventDefault(); }
      // senão, deixa a TV fazer o normal dela (sair da tela cheia / voltar)
    } else if (k === 70) fullscreen(true);
  });
  // Primeiro toque/clique na tela: liga o som e entra em tela cheia ("click" existe em todo navegador)
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (t && t.closest && t.closest('button')) return;
    ligarSom(); fullscreen(); abrirBarra(4000); espiarLista();
  });
  document.addEventListener('mousemove', () => { abrirBarra(4000); espiarLista(); });
  document.addEventListener('fullscreenchange', aoMudarTela);
  document.addEventListener('webkitfullscreenchange', aoMudarTela);

  // Não deixa a tela apagar (onde houver suporte)
  let wake = null;
  function acordada() {
    if (!navigator.wakeLock || wake || document.hidden) return;
    try {
      navigator.wakeLock.request('screen').then(w => { wake = w; w.addEventListener('release', () => { wake = null; }); }, () => {});
    } catch (e) { /* sem suporte */ }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { acordada(); tick(); } });

  // Fontes do logo: carregam depois, sem segurar a tela se a internet estiver lenta
  const f = document.createElement('link');
  f.rel = 'stylesheet';
  f.href = 'https://fonts.googleapis.com/css?family=Cinzel:500,600,700|Cormorant+Garamond:500,500i|Jost:400,500';
  document.getElementsByTagName('head')[0].appendChild(f);

  Boot.rodou = true;
  acordada();
  $('tvBootMsg').textContent = 'Conectando ao Imperador…';
  tick();
})();
