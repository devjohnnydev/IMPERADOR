// ============================================================================
// IMPERADOR - CHAT DE PEDIDOS DO CLIENTE
// O cliente informa nome e mesa, escreve o pedido do jeito dele
// ("mais um balde de cerveja") e o atendente leva e faz a cobrança.
// ============================================================================

const ImperadorChat = (() => {
  const KEY = 'IMPERADOR_CHAT_V1';
  const A = () => ImperadorApp._internal;
  const esc = (v) => A().escapeHtml(v == null ? '' : v);
  const jsq = (v) => esc(JSON.stringify(String(v == null ? '' : v)));
  const brl = (v) => A().formatBRL(Number(v) || 0);
  const I = (n, s = 18) => ImperadorIcons.svg(n, s);

  let conv = load();          // {chatId, token, name, table, seq, messages: [], done: {}}
  let open = false;
  let unread = 0;
  let busy = false;
  let pollTimer = null;
  let localSeq = 0;
  let mode = 'chat';          // 'chat' = pedido pelo chat · 'call' = chamar atendente
  const CALL_KEY = 'IMPERADOR_CALL_NAME';
  const CALL_TRACK = 'IMPERADOR_CALL_V2';
  let callSent = loadCall();  // {name, table, type, at, ref, secret, stage, who, rated}
  let preType = 'garcom';
  let callTimer = null;
  let nota = 0;
  let startMode = '';         // '' = escolher · 'mesa' · 'entrega'
  let pay = { payment: '', noChange: false };
  const PAGAMENTOS = [['PIX', 'PIX', 'pix'], ['Cartão na entrega', 'Cartão', 'card'], ['Dinheiro', 'Dinheiro', 'money']];
  const MOTIVOS = [
    ['garcom', 'Atendimento na mesa', 'bell'],
    ['pedido', 'Fazer um pedido', 'utensils'],
    ['conta', 'Fechar a conta', 'receipt'],
    ['carvao', 'Trocar carvão', 'flame']
  ];

  function load() {
    try {
      const c = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (c && c.chatId && c.token) return c;
    } catch (e) { /* ignora */ }
    return null;
  }
  function loadCall() {
    try {
      const c = JSON.parse(localStorage.getItem(CALL_TRACK) || 'null');
      if (c && c.at && Date.now() - c.at < 3 * 3600 * 1000) return c;
    } catch (e) { /* ignora */ }
    return null;
  }
  function saveCall() {
    try { callSent ? localStorage.setItem(CALL_TRACK, JSON.stringify(callSent)) : localStorage.removeItem(CALL_TRACK); } catch (e) { /* ignora */ }
  }
  function segredo() {
    const b = new Uint8Array(18);
    (window.crypto || window.msCrypto).getRandomValues(b);
    return Array.from(b, x => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[x & 63]).join('');
  }
  function persist() {
    try { conv ? localStorage.setItem(KEY, JSON.stringify(conv)) : localStorage.removeItem(KEY); } catch (e) { /* ignora */ }
  }

  async function call(path, body) {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error || 'Não foi possível falar com o bar agora.');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function merge(chat) {
    if (!chat || !conv) return;
    conv.status = chat.status;
    (chat.messages || []).forEach(m => {
      if (conv.messages.some(x => x.id === m.id)) return;
      conv.messages.push(m);
      conv.seq = Math.max(conv.seq || 0, m.id);
      if (!open && m.from === 'atendente') unread++;
    });
    conv.messages = conv.messages.slice(-120);
    persist();
  }

  // --------------------------------------------------------------------------
  // Interface
  // --------------------------------------------------------------------------
  function mount() {
    if (document.getElementById('chWidget')) return;
    const box = document.createElement('div');
    box.id = 'chWidget';
    box.className = 'ch-widget';
    document.body.appendChild(box);
    paint();
    schedulePoll();
  }

  function paint() {
    const box = document.getElementById('chWidget');
    if (!box) return;
    box.innerHTML = `
      <div class="ch-fabs ${open ? 'hidden' : ''}">
        <button class="ch-fab ch-fab-call" onclick="ImperadorChat.openCall()" aria-label="Chamar atendente na mesa">
          ${I('bell', 20)}<span>${callSent && callSent.ref && callSent.stage === 'visto' ? 'A caminho da sua mesa' : callSent && callSent.ref && callSent.stage === 'atendido' && !callSent.rated ? 'Avaliar atendimento' : 'Chamar atendente'}</span>
        </button>
        ${window.ImperadorMusica && ImperadorMusica.enabled() ? `<button class="ch-fab ch-fab-call ch-fab-music" onclick="ImperadorMusica.open()" aria-label="Pedir música na TV">
          ${I('sparkles', 20)}<span>Pedir música</span>
        </button>` : ''}
        <button class="ch-fab" onclick="ImperadorChat.openChat()" aria-label="Fazer pedido pelo chat">
          ${I('chat', 20)}<span>Pedir pelo chat</span>${unread ? `<b>${unread}</b>` : ''}
        </button>
      </div>
      <section class="ch-panel ${open ? 'open' : ''}" role="dialog" aria-label="Chat de pedidos">
        <header class="ch-head">
          <span class="ch-head-icon">${I('crown', 18)}</span>
          ${mode === 'call' ? `<div><strong>Chamar atendente</strong><small>Um atendente vai até a sua mesa</small></div>` : `
          <div><strong>${conv && conv.delivery ? 'Pedido para entrega' : 'Pedido pelo chat'}</strong><small>${conv ? `${esc(conv.name)} · ${esc(conv.table)}` : 'Na mesa ou para entrega'}</small></div>
          ${conv ? `<button class="ch-icon" title="Nova conversa" onclick="ImperadorChat.reset()">${I('refresh', 16)}</button>` : ''}`}
          <button class="ch-icon" title="Fechar" onclick="ImperadorChat.toggle(false)">${I('x', 18)}</button>
        </header>
        ${mode === 'call' ? callView() : conv ? conversation() : startForm()}
      </section>`;
    if (open && conv) {
      const list = box.querySelector('.ch-msgs');
      if (list) list.scrollTop = list.scrollHeight;
    }
  }

  function tableField(id) {
    const st = A().getState();
    const ui = A().getUi();
    const tables = st.tables || [];
    const fixed = ui.viewMode === 'tablet' || new URLSearchParams(location.search).get('mesa');
    const pre = (fixed && ui.selectedTable) || (callSent && callSent.table) || (conv && conv.table) || '';
    return tables.length ? `<select id="${id}" required>
        <option value="">Selecione a mesa</option>
        ${tables.map(t => `<option value="${esc(t.id)}" ${t.id === pre ? 'selected' : ''}>${esc(t.id)}${t.area ? ' — ' + esc(t.area) : ''}</option>`).join('')}
      </select>` : `<input id="${id}" required inputmode="numeric" placeholder="Ex.: 12" value="${esc(pre)}" />`;
  }

  function savedName() {
    try { return localStorage.getItem(CALL_KEY) || (conv && conv.name) || ''; } catch (e) { return ''; }
  }

  function callView() {
    if (callSent) {
      const wait = Math.max(0, 30 - Math.floor((Date.now() - callSent.at) / 1000));
      const motivo = (MOTIVOS.find(m => m[0] === callSent.type) || MOTIVOS[0])[1];
      const st = callSent.stage || 'enviado';
      const passo = (id, txt, n) => `<li class="${['enviado', 'visto', 'atendido'].indexOf(st) >= n ? 'on' : ''}">${txt}</li>`;
      const texto = st === 'atendido' ? `Seu chamado foi atendido${callSent.who ? ` por <strong>${esc(callSent.who)}</strong>` : ''}.`
        : st === 'visto' ? `Já vimos o seu chamado! <strong>${esc(callSent.who || 'Um atendente')}</strong> está indo até a mesa <strong>${esc(callSent.table)}</strong>.`
        : `Chamado enviado: <strong>${esc(motivo)}</strong> na mesa <strong>${esc(callSent.table)}</strong>. Assim que a equipe ver, você recebe o aviso aqui.`;
      const avaliar = st === 'atendido' && callSent.ref && !callSent.rated ? `
          <div class="ch-rate">
            <strong>Como foi o atendimento?</strong>
            <div class="ch-stars" role="radiogroup" aria-label="Nota">${[1, 2, 3, 4, 5].map(n => `<button type="button" class="${n <= nota ? 'on' : ''}" aria-label="${n} estrela(s)" onclick="ImperadorChat.rate(${n})">★</button>`).join('')}</div>
            <input id="clFeed" maxlength="300" placeholder="Quer deixar um comentário? (opcional)" />
            <div class="ch-error" id="clFeedErr"></div>
            <button class="ch-btn" ${nota ? '' : 'disabled'} onclick="ImperadorChat.sendFeedback()">${I('check', 16)} Enviar avaliação</button>
          </div>` : st === 'atendido' && callSent.rated ? `<p class="ch-rate-ok">${I('check-circle', 16)} Obrigado pela avaliação!</p>` : '';
      return `
        <div class="ch-call-done">
          <span class="ch-call-ok ${st}">${I(st === 'enviado' ? 'bell' : 'check', 30)}</span>
          <h3>${st === 'enviado' ? `Pronto, ${esc(callSent.name)}!` : st === 'visto' ? 'Estamos providenciando!' : 'Atendido!'}</h3>
          ${callSent.ref ? `<ol class="ch-steps">${passo('enviado', 'Enviado', 0)}${passo('visto', 'Visto', 1)}${passo('atendido', 'Atendido', 2)}</ol>` : ''}
          <p>${texto}</p>
          ${avaliar}
          ${st !== 'atendido' ? `<button class="ch-btn ghost" ${wait ? 'disabled' : ''} onclick="ImperadorChat.callAgain()">${I('bell', 16)} ${wait ? `Chamar de novo em ${wait}s` : 'Chamar de novo'}</button>`
            : `<button class="ch-btn ghost" onclick="ImperadorChat.callAgain()">${I('bell', 16)} Fazer outro chamado</button>`}
          <button class="ch-link" onclick="ImperadorChat.toggle(false)">Fechar</button>
        </div>`;
    }
    return `
      <form class="ch-start" onsubmit="event.preventDefault(); ImperadorChat.sendCall()">
        <p>Informe seu nome e a mesa. O atendente vai até você e te chama pelo nome.</p>
        <label><span>Seu nome</span><input id="clName" maxlength="40" required autocomplete="given-name" placeholder="Como podemos te chamar?" value="${esc(savedName())}" /></label>
        <label><span>Número da mesa</span>${tableField('clTable')}</label>
        <div class="ch-motivos" role="radiogroup" aria-label="Motivo">
          ${MOTIVOS.map(([id, label, icon], k) => `<label class="ch-motivo"><input type="radio" name="clType" value="${id}" ${id === preType ? 'checked' : ''} /><span>${I(icon, 16)} ${label}</span></label>`).join('')}
        </div>
        <label><span>Observação (opcional)</span><input id="clNote" maxlength="120" placeholder="Ex.: mais gelo, cardápio, troco para 100" /></label>
        <div class="ch-error" id="clErr"></div>
        <button class="ch-btn" type="submit" id="clBtn">${I('bell', 16)} Chamar atendente</button>
      </form>`;
  }

  function openCall(type) {
    mode = 'call';
    preType = MOTIVOS.some(m => m[0] === type) ? type : 'garcom';
    if (callSent && Date.now() - callSent.at > 5 * 60 * 1000 && (callSent.stage === 'atendido' || !callSent.ref) && (callSent.rated || !callSent.ref)) { callSent = null; saveCall(); }
    toggle(true);
    setTimeout(() => document.getElementById(savedName() ? 'clTable' : 'clName')?.focus(), 80);
  }

  function callAgain() { callSent = null; nota = 0; saveCall(); paint(); }

  // acompanha o chamado: o cliente vê quando a equipe viu, quem está indo e quando foi atendido
  async function checkCall() {
    if (!callSent || !callSent.ref || document.hidden) return;
    try {
      const d = await call('/api/public/call', { ref: callSent.ref, secret: callSent.secret });
      const c = d.call || {}, antes = callSent.stage;
      Object.assign(callSent, { stage: c.stage, who: c.who, rated: c.rated });
      saveCall();
      if (c.stage !== antes) {
        if (!(open && mode === 'call')) {
          if (c.stage === 'visto') A().showToast(`${I('check', 15)} Já vimos o seu chamado! <strong>${esc(c.who || 'Um atendente')}</strong> está indo até a sua mesa.`, 'emerald');
          if (c.stage === 'atendido') A().showToast(`${I('check', 15)} Chamado atendido. Toque em <strong>Chamar atendente</strong> para avaliar.`, 'emerald');
        }
        paint();
      }
      if (c.stage === 'atendido' && (c.rated || Date.now() - callSent.at > 3 * 3600 * 1000)) clearInterval(callTimer);
    } catch (e) {
      if (e.status === 400) { clearInterval(callTimer); callSent.ref = ''; saveCall(); }
    }
  }
  function trackCall() {
    clearInterval(callTimer);
    if (callSent && callSent.ref && !(callSent.stage === 'atendido' && callSent.rated)) callTimer = setInterval(checkCall, 5000);
  }
  function rate(n) { nota = n; const t = (document.getElementById('clFeed') || {}).value; paint(); const f = document.getElementById('clFeed'); if (f && t) f.value = t; }
  async function sendFeedback() {
    if (!callSent || !nota) return;
    const err = document.getElementById('clFeedErr');
    try {
      const d = await call('/api/public/call-feedback', { ref: callSent.ref, secret: callSent.secret, rating: nota, comment: (document.getElementById('clFeed') || {}).value || '' });
      Object.assign(callSent, { rated: true, stage: (d.call || {}).stage || callSent.stage });
      saveCall(); clearInterval(callTimer); paint();
    } catch (e) { if (err) err.textContent = e.message; }
  }

  async function sendCall() {
    const name = (document.getElementById('clName')?.value || '').trim();
    const table = (document.getElementById('clTable')?.value || '').trim();
    const type = (document.querySelector('input[name="clType"]:checked') || {}).value || 'garcom';
    const note = (document.getElementById('clNote')?.value || '').trim();
    const err = document.getElementById('clErr');
    if (!name || !table) { if (err) err.textContent = 'Informe seu nome e a mesa.'; return; }
    const btn = document.getElementById('clBtn');
    if (btn) btn.disabled = true;
    const ref = 'call-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), secret = segredo();
    try {
      const res = await fetch('/api/public/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ waiterCalls: [{ id: ref, secret, tableId: table, customerName: name, type, note }] })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) throw new Error(data.error || 'Não foi possível chamar agora.');
      try { localStorage.setItem(CALL_KEY, name); } catch (e) { /* ignora */ }
      callSent = { name, table, type, at: Date.now(), ref, secret, stage: 'enviado' };
      nota = 0; saveCall(); trackCall();
      paint();
      const tick = setInterval(() => { if (mode !== 'call' || !open || !callSent) return clearInterval(tick); paint(); if (Date.now() - callSent.at > 31000) clearInterval(tick); }, 1000);
    } catch (e) {
      if (err) err.textContent = e.message;
      if (btn) btn.disabled = false;
    }
  }

  function waDireto() {
    const n = String((A().getState().settings || {}).whatsapp || '').replace(/\D/g, '');
    return n ? `https://wa.me/${n}?text=${encodeURIComponent('Olá! Vim pelo site.')}` : '';
  }
  function naMesa() {
    const ui = A().getUi();
    return ui.viewMode === 'tablet' || !!new URLSearchParams(location.search).get('mesa');
  }
  function startForm() {
    const st = A().getState();
    const ui = A().getUi();
    const tables = st.tables || [];
    const pre = ui.selectedTable || '';
    const modo = naMesa() ? 'mesa' : startMode;
    const escolha = naMesa() ? '' : `<div class="ch-modo" role="radiogroup" aria-label="Onde">
        <button type="button" class="${modo === 'mesa' ? 'on' : ''}" onclick="ImperadorChat.setMode('mesa')">${I('utensils', 18)}<span><strong>Estou no bar</strong><small>consumir no local</small></span></button>
        <button type="button" class="${modo === 'entrega' ? 'on' : ''}" onclick="ImperadorChat.setMode('entrega')">${I('truck', 18)}<span><strong>Entrega</strong><small>levamos até você</small></span></button>
      </div>`;
    const wa = waDireto();
    if (!modo) {
      return `<div class="ch-start"><p>Como você quer o seu pedido?</p>${escolha}
        <button class="ch-link" onclick="ImperadorChat.toggle(false); location.hash='#precos'">${I('utensils', 14)} Ver cardápio</button>
        ${wa ? `<a class="ch-link" href="${esc(wa)}" target="_blank" rel="noopener">Prefiro falar direto no WhatsApp</a>` : ''}</div>`;
    }
    if (modo === 'entrega') {
      return `
      <form class="ch-start" onsubmit="event.preventDefault(); ImperadorChat.start()">
        ${escolha}
        <p>Escreva o pedido do seu jeito. Depois calculamos a taxa de entrega e avisamos aqui o valor total.</p>
        <label><span>Seu nome</span><input id="chName" maxlength="40" required autocomplete="given-name" placeholder="Como podemos te chamar?" value="${esc(savedName())}" /></label>
        <label><span>WhatsApp (com DDD)</span><input id="chPhone" maxlength="20" required inputmode="tel" autocomplete="tel" placeholder="(11) 99999-9999" /></label>
        <label><span>Endereço de entrega</span><input id="chAddr" maxlength="200" required autocomplete="street-address" placeholder="Rua, número e bairro" /></label>
        <label><span>Complemento / referência (opcional)</span><input id="chRef" maxlength="120" placeholder="Apto, bloco, ponto de referência" /></label>
        <div class="ch-error" id="chErr"></div>
        <button class="ch-btn" type="submit">${I('arrow-right', 16)} Começar pedido</button>
        <button type="button" class="ch-link" onclick="ImperadorChat.toggle(false); location.hash='#precos'">${I('utensils', 14)} Ver cardápio</button>
        ${wa ? `<a class="ch-link" href="${esc(wa)}" target="_blank" rel="noopener">Prefiro falar direto no WhatsApp</a>` : ''}
      </form>`;
    }
    return `
      <form class="ch-start" onsubmit="event.preventDefault(); ImperadorChat.start()">
        ${escolha}
        <p>Faça seu pedido escrevendo do seu jeito. O atendente leva até a mesa e faz a cobrança.</p>
        <label><span>Seu nome</span><input id="chName" maxlength="40" required autocomplete="given-name" placeholder="Como podemos te chamar?" /></label>
        <label><span>Número da mesa</span>
          ${tables.length ? `<select id="chTable" required>
              <option value="">Selecione a mesa</option>
              ${tables.map(t => `<option value="${esc(t.id)}" ${t.id === pre && (ui.viewMode === 'tablet' || new URLSearchParams(location.search).get('mesa')) ? 'selected' : ''}>${esc(t.id)}${t.area ? ' — ' + esc(t.area) : ''}</option>`).join('')}
            </select>` : `<input id="chTable" required inputmode="numeric" placeholder="Ex.: 12" />`}
        </label>
        <div class="ch-error" id="chErr"></div>
        <button class="ch-btn" type="submit">${I('arrow-right', 16)} Começar pedido</button>
      </form>`;
  }

  function conversation() {
    const closed = conv.status === 'encerrado';
    return `
      <div class="ch-msgs" id="chMsgs">${conv.messages.map(renderMsg).join('')}${busy ? '<div class="ch-typing"><i></i><i></i><i></i></div>' : ''}</div>
      ${closed ? `<div class="ch-closed">Atendimento encerrado. <button onclick="ImperadorChat.reset()">Começar outro pedido</button></div>` : `
      <div class="ch-quick">
        ${conv.delivery ? `<button onclick="ImperadorChat.toggle(false); location.hash='#precos'">${I('utensils', 14)} Ver cardápio</button>
        ${waDireto() ? `<a href="${esc(waDireto())}" target="_blank" rel="noopener">${I('whatsapp', 14)} Falar no WhatsApp</a>` : ''}` : `
        <button onclick="ImperadorChat.quick('Chama o garçom, por favor')">${I('bell', 14)} Chamar garçom</button>
        <button onclick="ImperadorChat.quick('Pode trazer a conta')">${I('receipt', 14)} Pedir a conta</button>
        <button onclick="ImperadorChat.toggle(false); location.hash='#precos'">${I('utensils', 14)} Ver cardápio</button>`}
      </div>
      <form class="ch-input" onsubmit="event.preventDefault(); ImperadorChat.send()">
        <input id="chText" maxlength="300" autocomplete="off" placeholder="Ex.: mais um balde de cerveja" ${busy ? 'disabled' : ''} />
        <button type="submit" aria-label="Enviar" ${busy ? 'disabled' : ''}>${I('send', 18)}</button>
      </form>`}`;
  }

  function renderMsg(m) {
    const who = m.from === 'cliente' ? 'me' : m.from === 'atendente' ? 'staff' : 'bot';
    let extra = '';
    if (m.proposal && m.proposal.length) {
      const done = conv.done && conv.done[m.id];
      const total = m.proposal.reduce((s, i) => s + (Number(i.price) || 0) * i.qty, 0);
      extra = `
        <div class="ch-card ${done ? 'done' : ''}">
          ${m.proposal.map((it, idx) => `
            <div class="ch-line">
              <div><strong>${esc(it.name)}</strong><small>${brl(it.price)}${it.notes ? ' · ' + esc(it.notes) : ''}</small></div>
              ${done ? `<span class="ch-qty-fixed">${it.qty}×</span>` : `<div class="ch-qty">
                <button onclick="ImperadorChat.qty(${JSON.stringify(m.id).replace(/"/g, '&quot;')},${idx},-1)" aria-label="Menos">${I('minus', 13)}</button>
                <span>${it.qty}</span>
                <button onclick="ImperadorChat.qty(${JSON.stringify(m.id).replace(/"/g, '&quot;')},${idx},1)" aria-label="Mais">${I('plus', 13)}</button></div>`}
            </div>`).join('')}
          <div class="ch-total"><span>${conv.delivery ? 'Itens' : 'Total'}</span><strong>${brl(total)}</strong></div>
          ${conv.delivery && !done ? `<div class="ch-pay">
            <small>Forma de pagamento na entrega</small>
            <div class="ch-pay-opts">${PAGAMENTOS.map(([v, t, ic]) => `<button type="button" class="${pay.payment === v ? 'on' : ''}" onclick="ImperadorChat.setPay(${jsq(v)})">${I(ic, 15)} ${t}</button>`).join('')}</div>
            ${pay.payment === 'Dinheiro' ? `<label class="ch-troco"><span>Troco para quanto?</span><input id="chTroco" inputmode="decimal" placeholder="Ex.: 100" value="${esc(pay.noChange ? '' : pay.troco || '')}" oninput="ImperadorChat.setTroco(this.value)" ${pay.noChange ? 'disabled' : ''} /></label>
              <label class="ch-semtroco"><input type="checkbox" id="chNoChange" ${pay.noChange ? 'checked' : ''} onchange="ImperadorChat.setNoChange(this.checked)" /> Não preciso de troco</label>` : ''}
            <small class="ch-pay-nota">+ taxa de entrega, que avisamos aqui depois que você enviar.</small>
          </div>` : ''}
          ${done ? `<div class="ch-done">${I('check-circle', 15)} ${done === 'sent' ? 'Pedido enviado' : 'Cancelado'}</div>` : `
          <div class="ch-actions">
            <button class="ch-btn ghost" onclick="ImperadorChat.discard(${JSON.stringify(m.id).replace(/"/g, '&quot;')})">Corrigir</button>
            <button class="ch-btn" onclick="ImperadorChat.confirm(${JSON.stringify(m.id).replace(/"/g, '&quot;')})">${I('check', 15)} Enviar pedido</button>
          </div>`}
        </div>`;
    }
    if (m.options && m.options.length) {
      extra += m.options.map(group => `
        <div class="ch-options">
          <small>${esc(group.text)}</small>
          ${group.options.map(o => `<button onclick="ImperadorChat.pick(${jsq(o.itemId)}, ${Number(group.qty) || 1})"><span>${esc(o.name)}</span><strong>${brl(o.price)}</strong></button>`).join('')}
        </div>`).join('');
    }
    return `
      <div class="ch-msg ${who}">
        ${who === 'staff' ? `<span class="ch-who">${esc(m.userName || 'Atendente')}</span>` : ''}
        <div class="ch-bubble">${esc(m.text)}${m.orderId ? `<span class="ch-order">${I('check-circle', 14)} ${esc(m.orderId)}</span>` : ''}</div>
        ${extra}
        <time>${String(m.at || '').slice(11, 16)}</time>
      </div>`;
  }

  // --------------------------------------------------------------------------
  // Ações
  // --------------------------------------------------------------------------
  function openChat() { mode = 'chat'; toggle(true); }

  function toggle(v) {
    open = v;
    // ao fechar, o próximo "abrir" volta para o chat de pedidos
    if (!v) setTimeout(() => { if (!open && mode !== 'chat') { mode = 'chat'; paint(); } }, 260);
    if (open) unread = 0;
    paint();
    if (open) setTimeout(() => document.getElementById(conv ? 'chText' : 'chName')?.focus(), 80);
    schedulePoll();
  }

  function setMode(m) { startMode = m; paint(); }
  function openDelivery() { mode = 'chat'; if (!conv && !naMesa()) startMode = ''; toggle(true); }   // pergunta: no local ou entrega
  function setPay(v) { const t = (document.getElementById('chTroco') || {}).value; pay.payment = v; paint(); const i = document.getElementById('chTroco'); if (i && t) i.value = t; }
  function setTroco(v) { pay.troco = v; }
  function setNoChange(on) { pay.noChange = !!on; const i = document.getElementById('chTroco'); if (i) { i.disabled = pay.noChange; if (on) i.value = ''; } }

  async function start() {
    const name = (document.getElementById('chName')?.value || '').trim();
    const table = (document.getElementById('chTable')?.value || '').trim();
    const err = document.getElementById('chErr');
    const entrega = !naMesa() && startMode === 'entrega';
    const body = entrega ? { mode: 'entrega', name, phone: document.getElementById('chPhone')?.value || '', address: (document.getElementById('chAddr')?.value || '').trim(), reference: (document.getElementById('chRef')?.value || '').trim() } : { name, table };
    try {
      const d = await call('/api/chat/start', body);
      try { localStorage.setItem(CALL_KEY, name); } catch (e) { /* ignora */ }
      conv = { chatId: d.chatId, token: d.token, name: d.chat.name, table: d.chat.table, seq: 0, messages: [], done: {}, status: 'aberto', delivery: entrega };
      pay = { payment: '', noChange: false };
      merge(d.chat);
      paint();
      schedulePoll();
      setTimeout(() => document.getElementById('chText')?.focus(), 60);
    } catch (e) {
      if (err) err.textContent = e.message;
    }
  }

  async function send(textOverride) {
    const input = document.getElementById('chText');
    const text = (textOverride || (input ? input.value : '')).trim();
    if (!text || busy || !conv) return;
    conv.messages.push({ id: 'tmp', from: 'cliente', text, at: new Date().toISOString().replace('Z', '') });
    busy = true;
    paint();
    try {
      const d = await call('/api/chat/send', { chatId: conv.chatId, token: conv.token, text, since: conv.seq });
      conv.messages = conv.messages.filter(m => m.id !== 'tmp');
      merge(d.chat);
    } catch (e) {
      conv.messages = conv.messages.filter(m => m.id !== 'tmp');
      handleError(e);
    }
    busy = false;
    paint();
    setTimeout(() => document.getElementById('chText')?.focus(), 30);
  }

  function quick(text) { send(text); }

  function findMsg(id) { return conv && conv.messages.find(m => m.id === id); }

  function qty(id, idx, d) {
    const m = findMsg(id);
    if (!m || (conv.done || {})[id]) return;
    m.proposal[idx].qty += d;
    if (m.proposal[idx].qty < 1) m.proposal.splice(idx, 1);
    if (!m.proposal.length) { conv.done[id] = 'cancel'; }
    persist();
    paint();
  }

  function discard(id) {
    conv.done = conv.done || {};
    conv.done[id] = 'cancel';
    persist();
    paint();
    const input = document.getElementById('chText');
    if (input) { input.placeholder = 'Escreva o pedido corrigido'; input.focus(); }
  }

  function pick(itemId, quantity) {
    const it = (A().getState().menuItems || []).find(i => i.id === itemId);
    if (!it || !conv) return;
    localSeq++;
    conv.messages.push({ id: `local-${localSeq}`, from: 'bot', text: 'Confirma este item?', at: new Date().toISOString(),
      proposal: [{ itemId, name: it.name, price: it.price, qty: quantity || 1, notes: '' }] });
    persist();
    paint();
  }

  async function confirm(id) {
    const m = findMsg(id);
    if (!m || busy) return;
    const extra = {};
    if (conv.delivery) {         // lê pagamento e troco antes de redesenhar a tela
      if (!pay.payment) { A().showToast('Escolha a forma de pagamento.', 'danger'); return; }
      const campo = (document.getElementById('chTroco') || {}).value || '';
      pay.troco = campo;
      const troco = Number(String(campo).replace(/[^\d,.]/g, '').replace(',', '.')) || 0;
      Object.assign(extra, { payment: pay.payment, noChange: pay.payment === 'Dinheiro' && pay.noChange, changeFor: troco });
    }
    busy = true;
    paint();
    try {
      const d = await call('/api/chat/confirm', Object.assign({ chatId: conv.chatId, token: conv.token, items: m.proposal, since: conv.seq }, extra));
      conv.done = conv.done || {};
      conv.done[id] = 'sent';
      merge(d.chat);
    } catch (e) { handleError(e); }
    busy = false;
    paint();
  }

  function handleError(e) {
    if (/Conversa não encontrada|encerrada/.test(e.message)) {
      conv.status = 'encerrado';
      persist();
    }
    A().showToast(esc(e.message), 'danger');
  }

  function reset() {
    conv = null;
    startMode = '';
    persist();
    paint();
  }

  async function poll() {
    if (!conv || conv.status === 'encerrado' || document.hidden) return;
    try {
      const d = await call('/api/chat/poll', { chatId: conv.chatId, token: conv.token, since: conv.seq });
      const before = conv.messages.length;
      merge(d.chat);
      if (conv.messages.length !== before || d.chat.status === 'encerrado') paint();
    } catch (e) {
      if (e.status === 400) { conv.status = 'encerrado'; persist(); paint(); }
    }
  }

  function schedulePoll() {
    clearInterval(pollTimer);
    if (!conv) return;
    pollTimer = setInterval(poll, open ? 4000 : 15000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
  trackCall();

  return { toggle, openChat, start, send, quick, qty, discard, pick, confirm, reset, openCall, sendCall, callAgain, rate, sendFeedback, setMode, openDelivery, setPay, setNoChange, setTroco };
})();
window.ImperadorChat = ImperadorChat;
