/* Gerado por tv-src/build.js: não edite aqui. */
(function () {
  var E = window.Element && Element.prototype;
  if (E && !E.matches) E.matches = E.webkitMatchesSelector || E.msMatchesSelector || function () {
    return false;
  };
  if (E && !E.closest) E.closest = function (s) {
    var n = this;
    while (n && n.nodeType === 1) {
      if (n.matches(s)) return n;
      n = n.parentNode;
    }
    return null;
  };
  if (!Date.now) Date.now = function () {
    return new Date().getTime();
  };
  if (!window.console) window.console = {
    log: function log() {},
    warn: function warn() {},
    error: function error() {}
  };
})();
(function () {
  var ICONES = {
    "bell": "<svg class=\"ico ico-bell \" width=\"__T__\" height=\"__T__\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9\"/><path d=\"M10.3 21a1.9 1.9 0 0 0 3.4 0\"/></svg>",
    "monitor": "<svg class=\"ico ico-monitor \" width=\"__T__\" height=\"__T__\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><rect x=\"2\" y=\"4\" width=\"20\" height=\"13\" rx=\"2\"/><path d=\"M8 21h8M12 17v4\"/></svg>",
    "layers": "<svg class=\"ico ico-layers \" width=\"__T__\" height=\"__T__\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M12 3 2 8l10 5 10-5z\"/><path d=\"m2 13 10 5 10-5\"/></svg>",
    "refresh": "<svg class=\"ico ico-refresh \" width=\"__T__\" height=\"__T__\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M20 11a8 8 0 0 0-14.8-4M4 4v4h4\"/><path d=\"M4 13a8 8 0 0 0 14.8 4M20 20v-4h-4\"/></svg>",
    "heart": "<svg class=\"ico ico-heart \" width=\"__T__\" height=\"__T__\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M12 20s-8-4.7-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.3 12 20 12 20z\"/></svg>",
    "cake": "<svg class=\"ico ico-cake \" width=\"__T__\" height=\"__T__\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8\"/><path d=\"M4 16s1.5-1 4-1 2.5 2 4 2 2.5-2 4-2 4 1 4 1\"/><path d=\"M2 21h20M7 8v3M12 8v3M17 8v3\"/><path d=\"M7 4h.01M12 4h.01M17 4h.01\"/></svg>",
    "sparkles": "<svg class=\"ico ico-sparkles \" width=\"__T__\" height=\"__T__\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"m12 3 1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z\"/><path d=\"m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z\"/></svg>",
    "megaphone": "<svg class=\"ico ico-megaphone \" width=\"__T__\" height=\"__T__\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M3 11v3a1 1 0 0 0 1 1h3l8 5V5l-8 5H4a1 1 0 0 0-1 1z\"/><path d=\"M19 9a4 4 0 0 1 0 6\"/><path d=\"m7 15 1.5 5h3L10 16\"/></svg>"
  };
  var Boot = window.TVBoot;
  var CHAVE = Boot.chave;
  var $ = function $(id) {
    return document.getElementById(id);
  };
  var esc = function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[c];
    });
  };
  var I = function I(n, t) {
    return (ICONES[n] || '').replace(/__T__/g, t);
  };
  var sup = function sup(p, v) {
    return !!(window.CSS && CSS.supports && CSS.supports(p, v));
  };
  var MODERNO = sup('inset', '0px') && sup('width', 'clamp(1px, 2px, 3px)') && typeof window.PointerEvent === 'function';
  document.documentElement.className = MODERNO ? 'moderno' : 'legado';
  function pedir(metodo, url, corpo, ok, falhou) {
    var x = new XMLHttpRequest();
    var fim = false;
    var erro = function erro() {
      if (!fim) {
        fim = true;
        falhou();
      }
    };
    x.open(metodo, url, true);
    x.timeout = 12000;
    if (corpo) x.setRequestHeader('Content-Type', 'application/json');
    x.onload = function () {
      if (fim) return;
      var d = null;
      try {
        d = JSON.parse(x.responseText);
      } catch (e) {}
      if (!d || x.status >= 500 || x.status === 429) {
        erro();
        return;
      }
      fim = true;
      ok(d);
    };
    x.onerror = erro;
    x.ontimeout = erro;
    x.onabort = erro;
    x.send(corpo ? JSON.stringify(corpo) : null);
  }
  var salon = null,
    music = null;
  var clockSkew = 0;
  var falhas = 0;
  var VERSAO = (/tv\.js\?v=([a-z0-9]+)/.exec((document.querySelector('script[src*="tv.js?v="]') || {}).src || '') || [])[1] || '';
  function atualizar(nova) {
    if (!nova || !VERSAO || nova === VERSAO) return false;
    try {
      if (sessionStorage.getItem('IMPERADOR_TV_V') === nova) return false;
      sessionStorage.setItem('IMPERADOR_TV_V', nova);
    } catch (e) {
      return false;
    }
    location.reload();
    return true;
  }
  var guardada = false;
  var advancing = false;
  function aplicar(d, t0) {
    salon = d;
    music = d.music;
    if (music && music.serverMs) {
      var skew = music.serverMs - (t0 + Date.now()) / 2;
      clockSkew = clockSkew ? clockSkew * 0.7 + skew * 0.3 : skew;
    }
  }
  function elapsed(now) {
    if (!now || !now.startedMs) return 0;
    return Math.max(0, (Date.now() + clockSkew - now.startedMs) / 1000);
  }
  var tickTimer = null,
    buscando = false;
  function agendar() {
    clearTimeout(tickTimer);
    tickTimer = setTimeout(tick, falhas ? Math.min(20000, 4000 * falhas) : 4000);
  }
  function tick() {
    if (buscando) return;
    if (!CHAVE) {
      conectar();
      return;
    }
    buscando = true;
    var t0 = Date.now();
    pedir('GET', '/api/tv/salao?chave=' + encodeURIComponent(CHAVE) + '&v=' + VERSAO + '&_=' + t0, null, function (d) {
      buscando = false;
      falhas = 0;
      avisoConexao();
      if (!d.ok) {
        CHAVE = '';
        Boot.usar('');
        pararVideo();
        conectar();
        return;
      }
      if (!guardada) {
        guardada = true;
        Boot.usar(CHAVE);
      }
      if (atualizar(d.versao)) return;
      agendar();
      aplicar(d, t0);
      seguir();
    }, function () {
      buscando = false;
      falhas++;
      avisoConexao();
      agendar();
      if (falhas > 1) Boot.falha('Sem resposta do sistema. Confira a internet da TV. Tentando de novo…');
    });
  }
  function soPropaganda() {
    return !!(salon.ads && salon.ads.mode === 'sempre');
  }
  function temMusica() {
    return !!(music.queue.length || music.autoplay && music.libraryCount || music.playlistCount || music.ritmo);
  }
  function seguir() {
    if (!music) return;
    if (!player && !carregandoYT) iniciarPlayer();
    var now = music.now;
    if (soPropaganda()) {
      syncPlayer();
      pintar();
      return;
    }
    if (!now && temMusica()) {
      pintar();
      advance('');
      return;
    }
    if (now && now.seconds && elapsed(now) > now.seconds + (tocandoAgora(now) ? 90 : 8)) {
      pintar();
      advance(now.id);
      return;
    }
    if (now && semVideo && !now.seconds && elapsed(now) > (music.maxMinutes || 8) * 60) {
      advance(now.id);
      return;
    }
    if (semVideo && playerReady && now && now.id !== idFalho) {
      semVideo = false;
      playingId = '';
    }
    syncPlayer();
    pintar();
  }
  function advance(currentId) {
    if (advancing) return;
    advancing = true;
    var t0 = Date.now();
    pedir('POST', '/api/tv/salao/proxima', {
      chave: CHAVE,
      currentId: currentId
    }, function (d) {
      advancing = false;
      if (!d.ok) return;
      aplicar(d, t0);
      syncPlayer();
      pintar();
    }, function () {
      advancing = false;
    });
  }
  var tv = document.createElement('div');
  tv.id = 'tvMusic';
  tv.className = 'tvs';
  tv.innerHTML = "\n    <div class=\"tvs-main\">\n      <div class=\"tvm-screen\"><div class=\"tvm-player\" id=\"tvmCaixa\"></div>\n        <div class=\"tvs-hit\"></div>\n        <div class=\"tvs-capa\" id=\"tvsCapa\" hidden></div>\n        <img class=\"tvs-mark\" src=\"/img/logo-imperador-sm.webp\" alt=\"\">\n        <div class=\"tvm-idle\" id=\"tvmIdle\">\n          <img class=\"tvs-idle-logo\" src=\"/img/logo-imperador.webp\" alt=\"\">\n          <strong>Pe\xE7a sua m\xFAsica</strong>\n          <small>No card\xE1pio da mesa, toque em <b>Pedir m\xFAsica</b>. A sua aparece aqui com o seu nome.</small>\n        </div>\n        <div class=\"tvs-lower\" id=\"tvsLower\"></div>\n        <button class=\"tvm-sound\" id=\"tvmSound\" hidden>".concat(I('bell', 22), " <span>Aperte OK para ligar o som</span></button>\n      </div>\n      <div class=\"tvs-side\">\n        <div class=\"tvs-brand\"><img src=\"/img/logo-imperador-sm.webp\" alt=\"\"><div><strong id=\"tvsName\"></strong><small id=\"tvsIg\"></small></div></div>\n        <div class=\"tvm-info\" id=\"tvmInfo\"></div>\n      </div>\n      <div class=\"tvs-ads\" id=\"tvsAds\" hidden></div>\n      <div class=\"tvs-bar\" id=\"tvsBar\">\n        <button id=\"btFull\">").concat(I('monitor', 24), " <span id=\"btFullTxt\">Tela cheia</span></button>\n        <button id=\"btSom\">").concat(I('bell', 24), " <span>Ligar o som</span></button>\n        <button id=\"btLista\">").concat(I('layers', 24), " <span>Lista</span></button>\n        <button id=\"btRec\">").concat(I('refresh', 24), " <span>Recarregar</span></button>\n      </div>\n      <div class=\"tvs-off\" id=\"tvsOff\" hidden>Sem conex\xE3o. Tentando de novo\u2026</div>\n    </div>\n    <div class=\"tvs-ticker\" id=\"tvsTicker\" hidden></div>\n    <div id=\"tvsCall\"></div>\n    <div id=\"tvsBday\"></div>\n    <div class=\"tvs-par\" id=\"tvsPar\" hidden><img src=\"/img/logo-imperador-sm.webp\" alt=\"\">\n      <p>Para conectar esta TV, abra o <b>painel</b> no celular ou computador,<br>entre em <b>TV do sal\xE3o</b> e digite:</p>\n      <strong id=\"tvsParCod\">\xB7 \xB7 \xB7 \xB7</strong>\n      <p class=\"tvs-par-msg\" id=\"tvsParMsg\">Gerando o c\xF3digo\u2026</p>\n      <p class=\"tvs-par-site\">Endere\xE7o do sistema: <span id=\"tvsParSite\"></span></p></div>");
  document.body.appendChild(tv);
  var conectando = false,
    parTimer = null;
  function conectar() {
    if (conectando) return;
    conectando = true;
    if (location.search) {
      try {
        history.replaceState(null, '', '/tv');
      } catch (e) {}
    }
    clearTimeout(tickTimer);
    $('tvsPar').hidden = false;
    $('tvsParSite').textContent = location.host;
    novoCodigo();
  }
  function novoCodigo() {
    clearTimeout(parTimer);
    pedir('POST', '/api/tv/parear', {}, function (d) {
      Boot.pronta();
      if (!d.ok) {
        $('tvsParMsg').textContent = d.error;
        parTimer = setTimeout(novoCodigo, 30000);
        return;
      }
      $('tvsParCod').textContent = d.codigo;
      $('tvsParMsg').textContent = 'Esperando a confirmação no painel…';
      esperarCodigo(d.token);
    }, function () {
      Boot.pronta();
      $('tvsParMsg').textContent = 'Sem resposta do sistema. Confira a internet da TV. Tentando de novo…';
      parTimer = setTimeout(novoCodigo, 8000);
    });
  }
  function esperarCodigo(token) {
    parTimer = setTimeout(function () {
      pedir('GET', '/api/tv/parear?token=' + encodeURIComponent(token) + '&_=' + Date.now(), null, function (d) {
        if (d.status === 'ok' && d.chave) {
          CHAVE = d.chave;
          Boot.usar(CHAVE);
          guardada = true;
          conectando = false;
          $('tvsPar').hidden = true;
          tick();
        } else if (d.status === 'expirou') novoCodigo();else esperarCodigo(token);
      }, function () {
        return esperarCodigo(token);
      });
    }, 3000);
  }
  function avisoConexao() {
    $('tvsOff').hidden = falhas < 3;
  }
  function pararVideo() {
    if (playerReady && playingId) {
      try {
        player.stopVideo();
      } catch (e) {}
      playingId = '';
    }
  }
  var player = null,
    playerReady = false,
    carregandoYT = false;
  var idFalho = '';
  var semVideo = false;
  var jaTocou = false,
    errosSeguidos = 0;
  var playingId = '';
  var needsSound = false;
  var tentouSom = false;
  var ultimoId = '';
  var repetidas = 0;
  var doInicio = '';
  var carga = 0;
  var retoma = null;
  var errosClipe = 0,
    idErros = '',
    pontoErro = -99;
  var livre = '';
  var lento = 0;
  var ytTimer = null;
  function falhouVideo(motivo) {
    if (semVideo) return;
    semVideo = true;
    idFalho = playingId;
    Boot.registrar('video', motivo);
    if (music) pintar();
    setTimeout(function () {
      if (!semVideo) return;
      semVideo = false;
      errosSeguidos = 0;
      playingId = '';
      if (!playerReady) {
        try {
          if (player) player.destroy();
        } catch (e) {}
        player = null;
        carregandoYT = false;
      }
      seguir();
    }, 5 * 60 * 1000);
  }
  function iniciarPlayer() {
    carregandoYT = true;
    clearTimeout(ytTimer);
    ytTimer = setTimeout(function () {
      if (!playerReady) falhouVideo('o player do YouTube não abriu em 30 s');
    }, 30000);
    if (window.YT && window.YT.Player) {
      criarPlayer();
      return;
    }
    window.onYouTubeIframeAPIReady = criarPlayer;
    var s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = function () {
      return falhouVideo('o YouTube não carregou');
    };
    document.getElementsByTagName('head')[0].appendChild(s);
  }
  function criarPlayer() {
    $('tvmCaixa').innerHTML = '<div id="tvmPlayer"></div>';
    player = new YT.Player('tvmPlayer', {
      width: '100%',
      height: '100%',
      playerVars: {
        autoplay: 1,
        controls: 0,
        rel: 0,
        modestbranding: 1,
        iv_load_policy: 3,
        playsinline: 1,
        fs: 0,
        disablekb: 1,
        origin: location.protocol + '//' + location.host
      },
      events: {
        onReady: function onReady() {
          playerReady = true;
          clearTimeout(ytTimer);
          syncPlayer();
        },
        onStateChange: function onStateChange(ev) {
          if (ev.data === YT.PlayerState.PLAYING) {
            jaTocou = true;
            errosSeguidos = 0;
            repetidas = 0;
            religarSom();
            if (semVideo) {
              semVideo = false;
              pintar();
            }
          }
          if (ev.data === YT.PlayerState.BUFFERING) lento = Date.now();
          if (ev.data === YT.PlayerState.ENDED) advance(playingId);
        },
        onError: function onError(ev) {
          if (ev.data === 5 && playingId) {
            var t = 0;
            try {
              t = player.getCurrentTime() || 0;
            } catch (e) {}
            if (idErros !== playingId) {
              idErros = playingId;
              errosClipe = 0;
              pontoErro = -99;
            }
            var mesmoPonto = Math.abs(t - pontoErro) < 8;
            errosClipe++;
            pontoErro = t;
            if (errosClipe <= 6) {
              var c = carga,
                id = playingId;
              retoma = {
                id: id,
                t: t > 1 ? t + (mesmoPonto ? 3 * errosClipe : 0) : 0
              };
              setTimeout(function () {
                if (carga === c && playingId === id && estado() !== 1) {
                  playingId = '';
                  syncPlayer();
                }
              }, 1200);
              return;
            }
            if (jaTocou) {
              advance(playingId);
              return;
            }
          }
          errosSeguidos++;
          var doClipe = ev.data === 2 || ev.data === 100 || ev.data === 101 || ev.data === 150;
          if (doClipe && errosSeguidos <= 5) advance(playingId);else falhouVideo('erro ' + ev.data + ' do player');
        }
      }
    });
  }
  function estado() {
    try {
      return player.getPlayerState();
    } catch (e) {
      return -9;
    }
  }
  function tocandoAgora(now) {
    return playerReady && !semVideo && playingId === now.id && (estado() === 1 || estado() === 3);
  }
  function tocarDoInicio() {
    doInicio = playingId;
    playingId = '';
    syncPlayer();
  }
  function syncPlayer() {
    if (!playerReady || !music || semVideo) return;
    var now = music.now;
    if (!now) {
      if (playingId) {
        try {
          player.stopVideo();
        } catch (e) {}
        playingId = '';
      }
      return;
    }
    var pos = elapsed(now);
    if (now.id !== playingId) {
      var id = playingId = now.id;
      if (id !== ultimoId) {
        ultimoId = id;
        repetidas = 0;
        retoma = null;
        livre = '';
      }
      var inicio = pos > 2 && doInicio !== id ? pos : 0;
      if (retoma && retoma.id === id) {
        inicio = retoma.t;
        livre = id;
        retoma = null;
      }
      player.loadVideoById({
        videoId: now.videoId,
        startSeconds: inicio
      });
      var c = ++carga;
      setTimeout(checarSom, MODERNO ? 2500 : 6000);
      setTimeout(function () {
        var st = estado();
        if (carga !== c || doInicio === id || st !== -1 && st !== 3 || player.getCurrentTime() > inicio + 1) return;
        if (livre === id && errosClipe < 6) {
          errosClipe++;
          retoma = {
            id: id,
            t: inicio + 2
          };
          playingId = '';
          syncPlayer();
        } else if (livre === id) advance(id);else tocarDoInicio();
      }, MODERNO ? 12000 : 25000);
      setTimeout(function () {
        if (!jaTocou && playingId === id && carga === c) falhouVideo('o clipe não começou em 40 s (estado ' + estado() + ')');
      }, 40000);
      return;
    }
    try {
      var st = estado(),
        dif = player.getCurrentTime() - pos;
      var tolera = dif < 0 ? MODERNO ? 25 : 35 : MODERNO ? 4 : 12;
      if (st === 1 && doInicio !== now.id && livre !== now.id && now.startedMs && Date.now() - lento > 20000 && Math.abs(dif) > tolera) player.seekTo(pos, true);
      if (st === 2) player.playVideo();
      if (player.getCurrentTime() > (music.maxMinutes || 8) * 60) advance(playingId);
    } catch (e) {}
  }
  function checarSom() {
    if (!playerReady || semVideo || !playingId) return;
    if (livre === playingId) return;
    var st = estado();
    if (st !== 1 && st !== 3) {
      player.mute();
      player.playVideo();
      needsSound = true;
    }
    $('tvmSound').hidden = !needsSound && !(player.isMuted && player.isMuted());
  }
  function religarSom() {
    if (!needsSound || tentouSom) return;
    tentouSom = true;
    setTimeout(function () {
      if (!needsSound || estado() !== 1) {
        tentouSom = false;
        return;
      }
      player.unMute();
      player.setVolume(100);
      setTimeout(function () {
        if (!needsSound) return;
        if (estado() === 1 || estado() === 3) {
          needsSound = false;
          $('tvmSound').hidden = true;
        } else {
          player.mute();
          player.playVideo();
        }
      }, 1500);
    }, 1000);
  }
  function ligarSom() {
    if (!playerReady) return;
    try {
      player.unMute();
      player.setVolume(100);
      if (estado() !== 1) player.playVideo();
    } catch (e) {}
    needsSound = false;
    $('tvmSound').hidden = true;
  }
  var pintado = {};
  function html(id, h) {
    if (pintado[id] !== h) {
      pintado[id] = h;
      $(id).innerHTML = h;
    }
  }
  var lastLikes = {};
  function pintar() {
    if (!music) return;
    Boot.pronta();
    var now = music.now;
    var novos = {};
    var pop = function pop(x) {
      var was = lastLikes[x.id];
      novos[x.id] = x.likes;
      return was != null && x.likes > was ? 'pop' : '';
    };
    $('tvmIdle').hidden = !!now;
    $('tvsName').textContent = salon.brandName || '';
    $('tvsIg').textContent = salon.instagram || '';
    html('tvsLower', now ? "\n      <span class=\"tvm-kicker\">".concat(now.curtida ? 'Mais curtidas da noite' : now.ritmo ? "Continuando no ritmo".concat(now.ritmo === 'mesmo estilo' ? '' : ': ' + esc(now.ritmo)) : now.house ? 'Seleção da casa' : 'Tocando agora', "</span>\n      <strong>").concat(esc(now.title), "</strong>\n      <span class=\"tvs-by\"><span>").concat(now.house ? 'Peça a sua pelo cardápio da mesa' : "pedida por <b>".concat(esc(now.name), "</b>").concat(now.table ? " \xB7 ".concat(esc(now.table)) : ''), "</span>\n        <span class=\"tvm-likes ").concat(pop(now), "\">").concat(I('heart', 18), " ").concat(now.likes || 0, "</span></span>") : '');
    $('tvsCapa').hidden = !(semVideo && now);
    if (semVideo && now) html('tvsCapa', "<img src=\"https://i.ytimg.com/vi/".concat(encodeURIComponent(now.videoId), "/hqdefault.jpg\" alt=\"\"><p>O clipe n\xE3o abriu nesta TV. A fila continua normalmente.</p>"));
    var promos = salon.promos || [];
    var bdays = salon.birthdays || [],
      reis = salon.kings || [];
    html('tvmInfo', "\n      ".concat(bdays.length ? "<div class=\"tvs-bday\">".concat(I('cake', 30), "<div><span class=\"tvm-kicker\">").concat(bdays.length > 1 ? 'Aniversariantes' : 'Aniversariante', " de hoje</span>\n        <strong>").concat(bdays.map(function (b) {
      return esc(b.name);
    }).join(' · '), "</strong><small>Parab\xE9ns! O Imperador celebra com voc\xEA.</small></div></div>") : '', "\n      ").concat(reis.length ? "<div class=\"tvs-bday tvs-rei\"><img class=\"tvs-coroa\" src=\"/img/coroa-rei.png\" alt=\"\"><div><span class=\"tvm-kicker\">".concat(reis.length > 1 ? 'Camarote Real' : titulo(reis[0].title), "</span>\n        <strong>").concat(reis.map(function (b) {
      return esc(b.name);
    }).join(' · '), "</strong><small>").concat(reis.length > 1 ? 'O Imperador brinda com vocês.' : esc(reis[0].drink), "</small></div></div>") : '', "\n      <div class=\"tvm-next\">\n        <h3>A seguir ").concat(music.queue.length ? "<small>".concat(music.queue.length, "</small>") : '', "</h3>\n        ").concat(music.queue.length ? "<ol>".concat(music.queue.slice(0, 7).map(function (x, i) {
      return "<li>\n          <span class=\"tvm-pos\">".concat(i + 1, "</span>\n          <div><strong>").concat(esc(x.title), "</strong><small>").concat(esc(x.name)).concat(x.table ? " \xB7 ".concat(esc(x.table)) : '', "</small></div>\n          <span class=\"tvm-likes ").concat(pop(x), "\">").concat(I('heart', 16), " ").concat(x.likes || 0, "</span></li>");
    }).join(''), "</ol>") : "<p class=\"tvm-empty\">".concat(music.enabled ? music.ritmo && music.ritmo !== 'mesmo estilo' ? "Sem pedidos na fila: seguimos no ritmo ".concat(esc(music.ritmo), ". A pr\xF3xima pode ser a sua.") : 'A fila está vazia. A próxima pode ser a sua.' : 'Pedidos de música pausados no momento.', "</p>"), "\n      </div>\n      <div class=\"tvs-pe\">\n      ").concat(promos.length ? "<div class=\"tvs-promo\"><span class=\"tvm-kicker\">Hoje no Imperador</span><p>".concat(esc(promos[Math.floor(Date.now() / 12000) % promos.length]), "</p></div>") : '', "\n      <p class=\"tvm-cta\">").concat(I('sparkles', 18), " <span>Pe\xE7a e curta m\xFAsicas pelo card\xE1pio da mesa</span></p></div>"));
    lastLikes = novos;
    var call = salon.call;
    html('tvsCall', call ? "<div class=\"tvs-over tv-call\"><div class=\"tvs-centro\"><div class=\"tv-call-box\"><span class=\"tv-call-icon\">".concat(I('megaphone', 64), "</span>\n      <h2>").concat(esc(call.name), "</h2><p>por favor, compare\xE7a: <strong>").concat(esc(call.place), "</strong></p>").concat(call.message ? "<small>".concat(esc(call.message), "</small>") : '', "</div></div></div>") : '');
    pintarPropaganda();
    pintarPrecos();
    pintarFesta();
  }
  var TITULO = {
    rei: 'Rei do Camarote',
    rainha: 'Rainha do Camarote',
    grupo: 'Camarote Real'
  };
  var titulo = function titulo(t) {
    return TITULO[t] || (t ? esc(t) : TITULO.rei);
  };
  var rnd = function rnd(a, b) {
    return (a + Math.random() * (b - a)).toFixed(1);
  };
  function confetes(cores, leve) {
    var h = '';
    for (var i = 0; i < (leve ? 36 : MODERNO ? 90 : 26); i++) {
      h += leve ? "<i style=\"left:".concat(rnd(0, 100), "%;top:").concat(rnd(0, 96), "%;background:").concat(cores[i % cores.length], ";width:").concat(rnd(6, 13), "px;height:").concat(rnd(10, 22), "px;-webkit-transform:rotate(").concat(rnd(0, 180), "deg);transform:rotate(").concat(rnd(0, 180), "deg)\"></i>") : "<i style=\"left:".concat(rnd(0, 100), "%;background:").concat(cores[i % cores.length], ";width:").concat(rnd(6, 13), "px;height:").concat(rnd(10, 22), "px;animation-duration:").concat(rnd(4.5, 9), "s;animation-delay:-").concat(rnd(0, 9), "s\"></i>");
    }
    return "<div class=\"tvb-confetti\">".concat(h, "</div>");
  }
  var bdayKey = '';
  function pintarFesta() {
    var party = (salon.birthdays || []).concat(salon.kings || []).filter(function (b) {
      return b.party;
    }).sort(function (a, b) {
      return a.at < b.at ? -1 : 1;
    }).pop();
    var key = party ? party.id + '|' + party.at : '';
    if (key === bdayKey) return;
    bdayKey = key;
    silenciar(!!(party && party.pause));
    if (!party) {
      $('tvsBday').innerHTML = '';
      return;
    }
    if (party.drink) {
      festaRei(party);
      return;
    }
    var cores = ['#c9a24e', '#f3d27a', '#e8486b', '#4fc3f7', '#9be15d', '#b388ff', '#ffffff', '#ff9f43'];
    var nb = MODERNO ? 9 : 5;
    var baloes = '';
    var leve = !party.pause;
    for (var i = 0; i < nb; i++) baloes += "<b style=\"left:".concat((i * 100 / nb + Math.random() * 6).toFixed(1), "%;background-color:").concat(cores[i * 3 % 8], ";").concat(leve ? "bottom:auto;top:".concat(rnd(2, 70), "%") : "animation-duration:".concat(rnd(9, 15), "s;animation-delay:-").concat(rnd(0, 12), "s"), "\"></b>");
    $('tvsBday').innerHTML = "<div class=\"tvs-over tvb-party".concat(leve ? ' leve' : '', "\">\n      <div class=\"tvb-balloons\">").concat(baloes, "</div>\n      ").concat(confetes(cores, leve), "\n      <div class=\"tvs-centro\"><div class=\"tvb-box\">\n        <span class=\"tvb-cake\">").concat(I('cake', 110), "</span>\n        <span class=\"tvb-kicker\">Hoje \xE9 dia de festa no Imperador</span>\n        <h2>Feliz anivers\xE1rio</h2>\n        <strong class=\"tvb-name").concat(party.name.length > 14 ? ' longo' : '', "\">").concat(esc(party.name), "</strong>\n        ").concat(party.table ? "<p class=\"tvb-table\">".concat(esc(party.table), "</p>") : '', "\n        <p class=\"tvb-msg\">").concat(party.message ? esc(party.message) : 'Muitas felicidades! Hoje a casa brinda com você.', "</p>\n      </div></div></div>");
    if (party.pause) sininho([[392, 0, .3], [392, .35, .15], [440, .5, .5], [392, 1, .5], [523, 1.5, .5], [494, 2, .9]]);
  }
  function festaRei(r) {
    var grupo = r.title === 'grupo';
    $('tvsBday').innerHTML = "<div class=\"tvs-over tvb-party tvr".concat(r.pause ? '' : ' leve', "\">\n      <div class=\"tvr-raios\"></div>\n      ").concat(confetes(['#c9a24e', '#f3d27a', '#fff3c4', '#a87f2f'], !r.pause), "\n      <div class=\"tvs-centro\"><div class=\"tvr-box").concat(r.image ? '' : ' sem-foto', "\">\n        ").concat(r.image ? "<div class=\"tvr-foto".concat(r.image.indexOf('/img/') === 0 ? ' recorte' : '', "\"><img id=\"tvrFoto\" src=\"").concat(esc(r.image), "\" alt=\"\"></div>") : '', "\n        <div class=\"tvr-texto\">\n          <img class=\"tvr-coroa\" src=\"/img/coroa-rei.png\" alt=\"\">\n          <h2>").concat(titulo(r.title), "</h2>\n          <strong class=\"tvb-name").concat(r.name.length > 10 ? ' longo' : '', "\">").concat(esc(r.name), "</strong>\n          ").concat(r.table ? "<p class=\"tvr-mesa\">".concat(esc(r.table), "</p>") : '', "\n          <p class=\"tvr-bebida\"><small>").concat(grupo ? 'escolheram' : 'escolheu', "</small>").concat(esc(r.drink), "</p>\n          <p class=\"tvb-msg\">").concat(r.message ? esc(r.message) : "Bom gosto \xE9 para poucos. O Imperador brinda com ".concat(grupo ? 'vocês' : 'você', "!"), "</p>\n        </div>\n      </div></div></div>");
    var foto = $('tvrFoto');
    if (foto) foto.onerror = function () {
      var c = foto.parentNode;
      c.parentNode.className += ' sem-foto';
      c.parentNode.removeChild(c);
    };
    if (r.pause) sininho([[392, 0, .18], [392, .2, .18], [392, .4, .18], [523, .6, .7], [392, 1.3, .3], [523, 1.6, .3], [659, 1.9, .3], [784, 2.2, 1.2]]);
  }
  var mudoFesta = false;
  function silenciar(sim) {
    if (sim === mudoFesta || !playerReady) return;
    mudoFesta = sim;
    try {
      if (sim) player.mute();else if (!needsSound) {
        player.unMute();
        player.setVolume(100);
        if (player.getPlayerState() === 2) player.playVideo();
      }
    } catch (e) {}
  }
  var audio = null;
  function sininho(notas) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      var ctx = audio || (audio = new AC());
      if (ctx.state === 'suspended') ctx.resume();
      var t0 = ctx.currentTime + 0.05;
      notas.forEach(function (n) {
        var o = ctx.createOscillator(),
          g = ctx.createGain(),
          t = t0 + n[1];
        o.type = 'triangle';
        o.frequency.value = n[0] * 2;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + n[2] + 0.6);
        o.connect(g);
        g.connect(ctx.destination);
        o.start(t);
        o.stop(t + n[2] + 0.7);
      });
    } catch (e) {}
  }
  var tickerSig = '',
    paginaTimer = null;
  var brl = function brl(v) {
    return 'R$ ' + Number(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  };
  var propaganda = false,
    adsSig = '',
    adsUlt = '',
    adsTimer = null,
    adsPag = [],
    adsI = 0;
  function janelaJunto(ads) {
    if (ads.mode !== 'junto' || !ads.sinceMs) return false;
    var s = (Date.now() + clockSkew - ads.sinceMs) / 1000,
      ciclo = Math.max(2, ads.everyMinutes || 10) * 60;
    return s >= -5 && (s % ciclo + ciclo) % ciclo < Math.max(10, ads.showSeconds || 30);
  }
  function paginasPropaganda(ads) {
    var pags = (ads.slides || []).map(function (x) {
      return {
        tipo: 'arte',
        image: x.image,
        text: x.text
      };
    });
    var cats = [],
      quadros = [];
    (ads.menu || []).forEach(function (x) {
      var c = cats[cats.length - 1];
      if (c && c.nome === x.cat) c.itens.push(x);else cats.push({
        nome: x.cat,
        itens: [x]
      });
    });
    cats.forEach(function (c) {
      var n = Math.ceil(c.itens.length / Math.ceil(c.itens.length / 7));
      for (var i = 0; i < c.itens.length; i += n) quadros.push({
        nome: c.nome,
        itens: c.itens.slice(i, i + n)
      });
    });
    for (var i = 0; i < quadros.length; i += 2) pags.push({
      tipo: 'menu',
      quadros: quadros.slice(i, i + 2)
    });
    return pags;
  }
  function mostrarPagina() {
    var p = adsPag[adsI % adsPag.length],
      el = $('tvsAds');
    if (p.tipo === 'menu') {
      el.innerHTML = "<div class=\"tvs-ad-menu\"><img class=\"tvs-ad-logo\" src=\"/img/logo-imperador-sm.webp\" alt=\"\">\n        <div class=\"tvs-ad-quadros\">".concat(p.quadros.map(function (q) {
        return "<div class=\"tvs-ad-quadro\"><h2>".concat(esc(q.nome || 'Cardápio'), "</h2>\n          ").concat(q.itens.map(function (x) {
          return "<div class=\"tvs-ad-item\"><span>".concat(esc(x.name), "</span><i></i><b>").concat(brl(x.price), "</b></div>").concat(x.desc ? "<p class=\"tvs-ad-desc\">".concat(esc(x.desc), "</p>") : '');
        }).join(''), "</div>");
      }).join(''), "</div>\n        <p class=\"tvs-ad-pe\">").concat(soPropaganda() ? esc(salon.instagram || '') : 'Peça sua música pelo cardápio da mesa', "</p></div>");
    } else if (p.image) {
      el.innerHTML = "<img class=\"tvs-ad-img\" alt=\"\">".concat(p.text ? "<p class=\"tvs-ad-leg\">".concat(esc(p.text), "</p>") : '');
      var im = el.firstChild;
      im.onerror = function () {
        im.onerror = null;
        im.src = '/img/logo-imperador.webp';
      };
      im.src = p.image;
    } else {
      el.innerHTML = "<div class=\"tvs-ad-texto\"><img src=\"/img/logo-imperador-sm.webp\" alt=\"\"><strong>".concat(esc(p.text), "</strong></div>");
    }
    var prox = adsPag[(adsI + 1) % adsPag.length];
    if (prox.image) new Image().src = prox.image;
  }
  function pintarPropaganda() {
    var ads = salon.ads || {};
    var quer = soPropaganda() || janelaJunto(ads) || !music.now && !temMusica();
    var sig = quer ? JSON.stringify([ads.slides, ads.menu, ads.seconds, soPropaganda()]) : '';
    if (sig === adsSig) return;
    adsSig = sig;
    clearInterval(adsTimer);
    adsPag = quer ? paginasPropaganda(ads) : [];
    propaganda = adsPag.length > 0;
    $('tvsAds').hidden = !propaganda;
    if (!propaganda) {
      $('tvsAds').innerHTML = '';
      return;
    }
    if (sig !== adsUlt) {
      adsUlt = sig;
      adsI = 0;
    } else adsI++;
    mostrarPagina();
    if (adsPag.length > 1) adsTimer = setInterval(function () {
      adsI++;
      mostrarPagina();
    }, Math.max(5, ads.seconds || 12) * 1000);
  }
  setInterval(function () {
    if (salon && music && salon.ads && salon.ads.mode === 'junto') {
      pintarPropaganda();
      pintarPrecos();
    }
  }, 1000);
  function pintarPrecos() {
    var el = $('tvsTicker');
    var itens = propaganda ? [] : salon.prices || [];
    var sig = JSON.stringify(itens);
    if (sig === tickerSig) return;
    tickerSig = sig;
    clearInterval(paginaTimer);
    el.hidden = !itens.length;
    if (!itens.length) {
      el.innerHTML = '';
      return;
    }
    var item = function item(x, curto) {
      return "<span class=\"tvs-tk-item\">".concat(esc(x.name), " <b>").concat(brl(x.price), "</b>").concat(x.desc && !curto ? "<small>".concat(esc(x.desc), "</small>") : '', "</span>");
    };
    var letras = itens.reduce(function (n, x) {
      return n + x.name.length + x.desc.length * .8 + 14;
    }, 0);
    var cat = function cat(x) {
      return x.cat ? "<span class=\"tvs-tk-cat\">".concat(esc(x.cat), "</span>") : '';
    };
    if (MODERNO) {
      var atual = '';
      var parts = itens.map(function (x) {
        var h = x.cat !== atual ? cat(x) : '';
        atual = x.cat;
        return h + item(x);
      }).join('');
      el.innerHTML = "<span class=\"tvs-tk-label\">Card\xE1pio</span><div class=\"tvs-tk-track\"><div class=\"tvs-tk-run\" style=\"animation-duration:".concat(Math.max(30, Math.round(letras * .17)), "s\">").concat(parts).concat(parts, "</div></div>");
      return;
    }
    el.innerHTML = '<span class="tvs-tk-label">Cardápio</span><div class="tvs-tk-track"><div class="tvs-tk-page" id="tvsPagina"></div></div>';
    var i = 0;
    var pagina = function pagina() {
      var p = $('tvsPagina'),
        largura = p.parentNode.clientWidth;
      if (i >= itens.length) i = 0;
      var c = itens[i].cat;
      var h = cat(itens[i]),
        n = 0;
      while (i < itens.length && itens[i].cat === c) {
        p.innerHTML = h + item(itens[i]);
        if (p.offsetWidth > largura) {
          if (n) break;
          p.innerHTML = h + item(itens[i], true);
          h = p.innerHTML;
          i++;
          break;
        }
        h += item(itens[i]);
        i++;
        n++;
      }
      p.innerHTML = h;
    };
    pagina();
    paginaTimer = setInterval(pagina, 7000);
  }
  function isFull() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement || document.webkitIsFullScreen);
  }
  function fullscreen(sair) {
    var el = document.documentElement;
    if (isFull()) {
      var _f = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen;
      if (sair && _f) _f.call(document);
      return;
    }
    var req = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen;
    if (!req) return;
    try {
      var r = req.call(el);
      if (r && r['catch']) r['catch'](function () {});
    } catch (e) {}
  }
  var cls = function cls(n, v) {
    if (v) tv.classList.add(n);else tv.classList.remove(n);
  };
  var peekTimer = null,
    listaFixa = false;
  function aoMudarTela() {
    listaFixa = false;
    cls('is-full', isFull());
    cls('peek', false);
    cls('sem-lista', false);
    $('btFullTxt').textContent = isFull() ? 'Sair da tela cheia' : 'Tela cheia';
  }
  function espiarLista() {
    if (!isFull() || listaFixa) return;
    cls('peek', true);
    clearTimeout(peekTimer);
    peekTimer = setTimeout(function () {
      if (!listaFixa) cls('peek', false);
    }, 5000);
  }
  function alternarLista() {
    clearTimeout(peekTimer);
    if (isFull()) {
      listaFixa = !listaFixa;
      cls('peek', listaFixa);
    } else cls('sem-lista', !tv.classList.contains('sem-lista'));
  }
  var botoes = [$('btFull'), $('btSom'), $('btLista'), $('btRec')];
  var barTimer = null;
  var barAberta = function barAberta() {
    return tv.classList.contains('com-barra');
  };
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
  botoes[0].onclick = function () {
    return fullscreen(true);
  };
  botoes[1].onclick = ligarSom;
  botoes[2].onclick = alternarLista;
  botoes[3].onclick = function () {
    return location.reload();
  };
  $('tvmSound').onclick = ligarSom;
  var VOLTAR = {
    27: 1,
    8: 1,
    461: 1,
    10009: 1
  };
  document.addEventListener('keydown', function (e) {
    var k = e.keyCode || e.which;
    var foco = botoes.indexOf(document.activeElement);
    if (k >= 37 && k <= 40) {
      var passo = k === 37 || k === 38 ? -1 : 1;
      abrirBarra(8000);
      botoes[foco < 0 ? 0 : (foco + passo + botoes.length) % botoes.length].focus();
      e.preventDefault();
    } else if (k === 13) {
      if (foco >= 0) {
        abrirBarra(8000);
        return;
      }
      ligarSom();
      fullscreen();
      abrirBarra(4000);
    } else if (VOLTAR[k]) {
      if (barAberta()) {
        fecharBarra();
        e.preventDefault();
      } else if (listaFixa) {
        alternarLista();
        e.preventDefault();
      }
    } else if (k === 70) fullscreen(true);
  });
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('button')) return;
    ligarSom();
    fullscreen();
    abrirBarra(4000);
    espiarLista();
  });
  document.addEventListener('mousemove', function () {
    abrirBarra(4000);
    espiarLista();
  });
  document.addEventListener('fullscreenchange', aoMudarTela);
  document.addEventListener('webkitfullscreenchange', aoMudarTela);
  var wake = null;
  function acordada() {
    if (!navigator.wakeLock || wake || document.hidden) return;
    try {
      navigator.wakeLock.request('screen').then(function (w) {
        wake = w;
        w.addEventListener('release', function () {
          wake = null;
        });
      }, function () {});
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) {
      acordada();
      tick();
    }
  });
  var f = document.createElement('link');
  f.rel = 'stylesheet';
  f.href = 'https://fonts.googleapis.com/css?family=Cinzel:500,600,700|Cormorant+Garamond:500,500i|Jost:400,500';
  document.getElementsByTagName('head')[0].appendChild(f);
  Boot.rodou = true;
  acordada();
  $('tvBootMsg').textContent = 'Conectando ao Imperador…';
  tick();
})();
