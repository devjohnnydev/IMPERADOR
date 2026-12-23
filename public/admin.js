// ============================================================================
// IMPERADOR - PAINEL ADMINISTRATIVO MODULAR
// Login com usuário e senha, perfis com permissões por módulo e janelas
// grandes em vidro (glassmorphism). As regras ficam no servidor (erp.py).
// ============================================================================

const ImperadorAdmin = (() => {
  const SESSION_KEY = 'IMPERADOR_SESSION_V2';
  const LEVEL = { none: 0, view: 1, use: 2, edit: 3 };
  const LEVEL_LABEL = { none: 'Sem acesso', view: 'Ver', use: 'Usar', edit: 'Editar' };

  const MODULES = [
    { id: 'dashboard', label: 'Painel', icon: 'chart', group: 'Visão geral', desc: 'Resumo do dia, alertas e chamados das mesas' },
    { id: 'estrategia', label: 'Estratégia', icon: 'trophy', group: 'Visão geral', perm: 'financeiro', desc: 'Lucro, margens, ponto de equilíbrio, curva ABC e projeção do mês' },
    { id: 'tv', label: 'TV do salão', icon: 'monitor', group: 'Visão geral', desc: 'Músicas dos clientes, promoções, faixa de preços e chamada de atendentes' },
    { id: 'recebimento', label: 'Recebimento', icon: 'truck', group: 'Mercadorias', desc: 'Entrada de notas e conferência das mercadorias' },
    { id: 'aprovacoes', label: 'Aprovações', icon: 'clipboard-check', group: 'Mercadorias', desc: 'Liberação das notas conferidas para o estoque' },
    { id: 'estoque', label: 'Estoque', icon: 'box', group: 'Mercadorias', desc: 'Depósito, bar (venda) e bar (uso/produção)' },
    { id: 'vendas', label: 'Vendas', icon: 'cart', group: 'Vendas', desc: 'PDV, pedidos das mesas e chamados' },
    { id: 'caixa', label: 'Caixa', icon: 'money', group: 'Vendas', desc: 'Abertura, sangria e fechamento do caixa com conferência' },
    { id: 'cardapio', label: 'Cardápio do dia', icon: 'image', group: 'Vendas', perm: 'produtos', desc: 'Ligue o que tem hoje, desligue o que acabou e troque as fotos' },
    { id: 'produtos', label: 'Produtos & preços', icon: 'tag', group: 'Vendas', desc: 'Ficha técnica, custo e margem por produto' },
    { id: 'comissoes', label: 'Vendedores', icon: 'percent', group: 'Vendas', desc: 'Vendas por vendedor, por dia e por mês, e comissões' },
    { id: 'financeiro', label: 'Financeiro', icon: 'wallet', group: 'Gestão', desc: 'Resultado do mês, despesas fixas e folha' },
    { id: 'usuarios', label: 'IAM — Acessos', icon: 'lock', group: 'Gestão', desc: 'Usuários, perfis, tablets e sessões ativas' },
    { id: 'site', label: 'Site & cardápio', icon: 'globe', group: 'Site e salão', desc: 'Página inicial, fotos e itens do cardápio' },
    { id: 'redes', label: 'Redes sociais', icon: 'instagram', group: 'Site e salão', desc: 'Postagens no site, Instagram e Facebook' },
    { id: 'mesas', label: 'Mesas & QR', icon: 'qr', group: 'Site e salão', desc: 'Mesas do salão e QR Codes para impressão' },
    { id: 'config', label: 'Configurações', icon: 'settings', group: 'Site e salão', desc: 'Dados do bar, PIX e taxa de serviço' }
  ];
  const LEGACY_TABS = { orders: 'vendas', purchases: 'recebimento', employees: 'financeiro', expenses: 'financeiro', instagram: 'redes', catalog: 'site', tables: 'mesas', settings: 'config' };

  // --------------------------------------------------------------------------
  // Utilidades
  // --------------------------------------------------------------------------
  const A = () => ImperadorApp._internal;
  const S = () => A().getState();
  const esc = (v) => A().escapeHtml(v == null ? '' : v);
  // Valor seguro para usar como argumento dentro de onclick="..." (string JSON + HTML escapado)
  const jsq = (v) => esc(JSON.stringify(String(v == null ? '' : v)));
  const brl = (v) => A().formatBRL(Number(v) || 0);
  const I = (name, size = 18, cls = '') => ImperadorIcons.svg(name, size, cls);
  const num = (v, d = 0) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const qtyFmt = (v) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const pct = (v) => `${(Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
  const pad = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const thisMonth = () => today().slice(0, 7);
  const fmtDate = (iso) => { if (!iso) return '—'; const [d, t] = String(iso).split('T'); const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}${t ? ' ' + t.slice(0, 5) : ''}`; };
  const fmtDay = (iso) => { if (!iso) return '—'; const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
  const monthLabel = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); };

  let session = loadSession();
  let meta = { users: [], roles: {}, sessions: [], devicesOnline: {}, staffNames: [] };
  let view = {
    recebimento: 'pendente', aprovacoes: 'pendente', estoque: 'posicao', estoqueQ: '', estoqueCat: '',
    vendas: 'abertos', vendasPeriodo: 'hoje', rankPeriodo: 'hoje', vendasVendedor: '', comissoesMes: thisMonth(),
    financeiro: 'resumo', financeiroMes: thisMonth(), site: 'home', produtosQ: '', produtosCat: '',
    iam: 'usuarios', chatSel: '', reposicaoTodos: false, produtosDisp: 'todos', invQ: '', invMes: thisMonth(),
    cardapioFiltro: 'todos', cardapioQ: '', estrategiaMes: thisMonth(), auditQ: '', auditUser: ''
  };

  function loadSession() {
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (s && s.token && s.expiresAt > Date.now()) return s;
    } catch (e) { /* armazenamento indisponível */ }
    return null;
  }
  function persistSession() {
    try {
      if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      else localStorage.removeItem(SESSION_KEY);
    } catch (e) { /* ignora */ }
  }
  function isLoggedIn() { return !!(session && session.token && session.expiresAt > Date.now()); }
  function me() { return session && session.user; }
  function level(mod) {
    mod = (MODULES.find(m => m.id === mod) || {}).perm || mod;
    const u = me();
    if (!u) return 0;
    if (u.isAdmin) return 3;
    return LEVEL[(u.permissions || {})[mod] || 'none'] || 0;
  }
  function can(mod, min = 'view') { return level(mod) >= LEVEL[min]; }
  function allowedModules() { return MODULES.filter(m => can(m.id)); }

  // Envia o token em toda chamada /api/ e trata sessão expirada
  const rawFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const isApi = url.startsWith('/api/');
    if ((isApi || url.startsWith('/uploads/nota-')) && isLoggedIn()) {
      init = Object.assign({}, init, { headers: Object.assign({}, init.headers || {}, { Authorization: 'Bearer ' + session.token }) });
    }
    return rawFetch(input, init).then(res => {
      if (res.status === 401 && isApi && session && !url.startsWith('/api/login')) expire();
      return res;
    });
  };

  function expire() {
    if (!session) return;
    session = null;
    persistSession();
    A().showToast('Sua sessão terminou. Entre novamente.', 'danger');
    reloadPublic();
  }

  // Recebe a resposta do servidor (estado já filtrado pelas permissões)
  function applyServer(data) {
    if (!data) return;
    if (data.user && session) { session.user = data.user; persistSession(); }
    if (Array.isArray(data.users)) meta.users = data.users;
    if (data.roles) meta.roles = data.roles;
    if (Array.isArray(data.sessions)) meta.sessions = data.sessions;
    if (data.devicesOnline) meta.devicesOnline = data.devicesOnline;
    if (data.tvs) meta.tvs = data.tvs;
    if (Array.isArray(data.staffNames)) meta.staffNames = data.staffNames;
    if (data.state) { A().setState(data.state); lastSig = signature(data.state); }
  }

  // Atualização automática do painel (novos pedidos, chamados e mensagens do chat)
  let lastSig = '';
  function signature(st) {
    return [(st.orders || []).length, (st.orders || []).filter(o => o.paymentStatus === 'pago').length,
      (st.waiterCalls || []).filter(c => c.status === 'pendente').length,
      (st.chats || []).map(c => `${c.id}:${(c.messages || []).length}:${c.unreadStaff}`).join('|'),
      ((st.erp || {}).receipts || []).filter(n => n.status === 'pendente').length].join('#');
  }
  function notifyChanges(prev, next) {
    const oldChats = Object.fromEntries((prev.chats || []).map(c => [c.id, c]));
    (next.chats || []).forEach(c => {
      const o = oldChats[c.id];
      if ((!o && c.unreadStaff) || (o && c.unreadStaff > (o.unreadStaff || 0))) A().showToast(`${I('chat', 15)} Nova mensagem no chat — <strong>${esc(c.table)}</strong> (${esc(c.name)})`, 'gold');
    });
    const oldCalls = new Set((prev.waiterCalls || []).map(x => x.id));
    const eu = me() ? me().id : '';
    const novos = (next.waiterCalls || []).filter(x => x.status === 'pendente' && !oldCalls.has(x.id));
    novos.forEach(x => A().showToast(`${I('bell', 15)} <strong>${esc(x.tableId)}${x.customerName ? ' · ' + esc(x.customerName) : ''}</strong>: ${esc(x.message)}`, 'gold'));
    // chamado passado para mim por quem gerencia
    const antes = new Map((prev.waiterCalls || []).map(x => [x.id, x.assignedToId]));
    const paraMim = (next.waiterCalls || []).filter(x => x.status === 'pendente' && eu && x.assignedToId === eu && antes.get(x.id) !== eu && x.assignedBy && x.assignedBy !== (me() || {}).name);
    paraMim.forEach(x => A().showToast(`${I('bell', 15)} <strong>Chamado para você:</strong> ${esc(x.tableId)}${x.customerName ? ' · ' + esc(x.customerName) : ''} — ${esc(x.message)}`, 'gold'));
    const tinha = new Set((prev.orders || []).map(o => o.id));
    const entregas = (next.orders || []).filter(o => o.delivery && !tinha.has(o.id));
    entregas.forEach(o => A().showToast(`${I('truck', 15)} <strong>Pedido para entrega</strong> de ${esc(o.customerName || '')}: defina a taxa de entrega.`, 'gold'));
    if (novos.length || paraMim.length || entregas.length) sinal();
  }
  setInterval(async () => {
    if (!isLoggedIn() || A().getUi().viewMode !== 'admin' || document.hidden) return;
    try {
      const res = await fetch('/api/state');
      const data = await res.json();
      if (!data.authenticated || !data.state) return;
      if (data.tvs) { meta.tvs = data.tvs; const el = document.getElementById('tvLigadas'); if (el) el.innerHTML = tvLigadas(); }
      const sig = signature(data.state);
      if (sig === lastSig) return;
      const prev = S();
      if (can('vendas', 'use')) notifyChanges(prev, data.state);
      applyServer(data);
      const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      const modalOpen = document.getElementById('modalContainer')?.style.display === 'block';
      if (!typing && !modalOpen) rerender(true);
      else pintarChamados();
    } catch (e) { /* sem conexão */ }
  }, 10000);

  async function api(path, body) {
    let res;
    try {
      res = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) {
      throw new Error('Servidor indisponível. Inicie o sistema pelo INICIAR_PYTHON.bat.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(data.error || `Erro ${res.status}`);
    return data;
  }

  async function act(name, payload, opts = {}) {
    const ev = window.event, alvo = ev && ev.target;
    const chave = alvo && ev.type === 'change' && alvo.type === 'checkbox' ? alvo : null;
    try {
      const data = await api('/api/erp/' + name, payload);
      applyServer(data);
      if (opts.close !== false) closeModal();
      if (!opts.silent) A().showToast(esc(data.message || 'Feito!'), 'emerald');
      rerender(!!chave || opts.keep);
      return data;
    } catch (e) {
      A().showToast(esc(e.message), 'danger');
      if (chave) chave.checked = !chave.checked;    // não salvou: a chave volta para como estava
      return null;
    }
  }

  async function refresh() {
    try {
      const data = await api('/api/state');
      if (data.authenticated) applyServer(data);
      rerender();
    } catch (e) { A().showToast(esc(e.message), 'danger'); }
  }

  async function reloadPublic() {
    try {
      const res = await rawFetch('/api/state');
      const data = await res.json();
      if (data.state) A().setState(data.state);
    } catch (e) { /* offline */ }
    rerender();
  }

  // manter = não perde o que a pessoa digitou e ainda não salvou nos outros campos
  function rerender(manter) {
    if (A().getUi().viewMode !== 'admin') return;
    const padrao = (e) => e.options ? ([...e.options].find(o => o.defaultSelected) || e.options[0] || {}).value : e.defaultValue;
    const campos = !manter ? [] : [...document.querySelectorAll('input[id],textarea[id],select[id]')]
      .filter(e => !/checkbox|radio|file|hidden/.test(e.type) && !e.closest('#modalContainer') && e.value !== padrao(e)).map(e => [e.id, e.value]);
    ImperadorApp.setAdminTab(A().getUi().adminTab);
    campos.forEach(([id, v]) => { const e = document.getElementById(id); if (e && (!e.options || [...e.options].some(o => o.value === v))) e.value = v; });
    reiBebida();
  }

  // --------------------------------------------------------------------------
  // Janela (modal) em vidro
  // --------------------------------------------------------------------------
  let modalLocked = false;
  function openModal({ title, subtitle = '', icon = '', size = 'lg', body = '', footer = '', locked = false }) {
    const box = document.getElementById('modalContainer');
    modalLocked = locked;
    box.style.display = 'block';
    box.innerHTML = `
      <div class="gm-backdrop" onclick="if(event.target===this) ImperadorAdmin.closeModal()">
        <div class="gm-window gm-${size}" role="dialog" aria-modal="true">
          <header class="gm-head">
            ${icon ? `<span class="gm-head-icon">${I(icon, 20)}</span>` : ''}
            <div class="gm-head-text"><h3>${title}</h3>${subtitle ? `<p>${subtitle}</p>` : ''}</div>
            ${locked ? '' : `<button class="gm-close" onclick="ImperadorAdmin.closeModal()" aria-label="Fechar">${I('x', 18)}</button>`}
          </header>
          <div class="gm-body" id="gmBody">${body}</div>
          ${footer ? `<footer class="gm-foot">${footer}</footer>` : ''}
        </div>
      </div>`;
    const first = box.querySelector('.gm-body input:not([type=hidden]):not([readonly]), .gm-body select, .gm-body textarea');
    if (first && size !== 'xl') setTimeout(() => first.focus(), 60);
  }
  function closeModal(force) {
    if (modalLocked && !force) return;
    modalLocked = false;
    ImperadorApp.closeModal();
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.querySelector('.gm-backdrop')) closeModal();
  });

  const val = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
  const checked = (id) => !!document.getElementById(id)?.checked;

  // --------------------------------------------------------------------------
  // Login
  // --------------------------------------------------------------------------
  function renderLogin() {
    const s = S().settings || {};
    const bg = (S().home && S().home.heroImage) || s.heroCoverUrl || '';
    return `
      <div class="lg-screen">
        <div class="lg-bg" style="background-image:url(${jsq(bg)})"></div>
        <form class="lg-card" onsubmit="event.preventDefault(); ImperadorAdmin.doLogin()">
          <div class="lg-brand"><span class="lg-logo">${I('crown', 26)}</span><div><strong>${esc(s.brandName || 'Imperador')}</strong><small>Área restrita</small></div></div>
          <h1>Entrar no painel</h1>
          <p class="lg-sub">Use o usuário e a senha fornecidos pelo administrador.</p>
          <label class="lg-field"><span>Usuário</span>
            <div class="lg-input">${I('user', 18)}<input id="lgUser" autocomplete="username" autocapitalize="none" spellcheck="false" required /></div>
          </label>
          <label class="lg-field"><span>Senha</span>
            <div class="lg-input">${I('lock', 18)}<input id="lgPass" type="password" autocomplete="current-password" required />
              <button type="button" class="lg-eye" onclick="ImperadorAdmin.togglePass('lgPass', this)" aria-label="Mostrar senha">${I('eye', 18)}</button></div>
          </label>
          <div class="lg-error" id="lgError" role="alert"></div>
          <button class="adm-btn adm-btn-primary lg-submit" id="lgBtn" type="submit">${I('arrow-right', 18)} Entrar</button>
          <button type="button" class="lg-back" onclick="ImperadorApp.setViewMode('home')">${I('arrow-left', 16)} Voltar ao site</button>
        </form>
      </div>`;
  }

  function togglePass(id, btn) {
    const el = document.getElementById(id);
    if (!el) return;
    el.type = el.type === 'password' ? 'text' : 'password';
    btn.innerHTML = I(el.type === 'password' ? 'eye' : 'eye-off', 18);
  }

  async function doLogin() {
    const btn = document.getElementById('lgBtn');
    const err = document.getElementById('lgError');
    err.textContent = '';
    btn.disabled = true;
    try {
      const res = await rawFetch('/api/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: val('lgUser'), password: val('lgPass') })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || 'Não foi possível entrar.');
      session = { token: data.token, expiresAt: data.expiresAt, user: data.user };
      persistSession();
      const st = await api('/api/state');
      applyServer(st);
      const first = allowedModules()[0];
      ImperadorApp.setAdminTab(first ? first.id : 'dashboard');
      A().showToast(`Bem-vindo(a), <strong>${esc(data.user.name)}</strong>!`, 'emerald');
      if (data.user.mustChange) openPasswordModal(true);
    } catch (e) {
      err.textContent = e.message === 'Failed to fetch' ? 'Servidor indisponível. Inicie pelo INICIAR_PYTHON.bat.' : e.message;
      btn.disabled = false;
    }
  }

  async function logout() {
    try { await fetch('/api/logout', { method: 'POST' }); } catch (e) { /* ignora */ }
    session = null;
    meta = { users: [], roles: {} };
    persistSession();
    A().clearLocalCache();
    await reloadPublic();
    ImperadorApp.setViewMode('admin');
    A().showToast('Você saiu do painel.');
  }

  function openPasswordModal(forced) {
    openModal({
      title: forced ? 'Crie a sua senha' : 'Alterar senha', icon: 'key', size: 'md', locked: !!forced,
      subtitle: forced ? 'Por segurança, troque a senha provisória antes de continuar.' : 'A nova senha precisa ter pelo menos 8 caracteres.',
      body: `
        <div class="adm-form">
          <label class="adm-field"><span>Senha atual</span><input type="password" id="pwCur" autocomplete="current-password" /></label>
          <label class="adm-field"><span>Nova senha</span><input type="password" id="pwNew" autocomplete="new-password" /></label>
          <label class="adm-field"><span>Repita a nova senha</span><input type="password" id="pwNew2" autocomplete="new-password" /></label>
        </div>`,
      footer: `${forced ? `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.logout()">Sair</button>` : `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>`}
               <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.savePassword()">${I('save', 16)} Salvar senha</button>`
    });
  }

  async function savePassword() {
    if (val('pwNew') !== val('pwNew2')) { A().showToast('As senhas novas não conferem.', 'danger'); return; }
    try {
      const data = await api('/api/change-password', { currentPassword: val('pwCur'), newPassword: val('pwNew') });
      applyServer(data);
      closeModal(true);
      A().showToast('Senha alterada com sucesso.', 'emerald');
      rerender();
    } catch (e) { A().showToast(esc(e.message), 'danger'); }
  }

  // --------------------------------------------------------------------------
  // Estrutura do painel
  // --------------------------------------------------------------------------
  function currentModule() {
    const ui = A().getUi();
    let id = LEGACY_TABS[ui.adminTab] || ui.adminTab;
    if (ui.adminTab === 'catalog') view.site = 'cardapio';
    if (!can(id)) id = (allowedModules()[0] || {}).id;
    return MODULES.find(m => m.id === id);
  }

  function counts() {
    const st = S();
    const erp = st.erp || {};
    const pend = (erp.receipts || []).filter(n => n.status === 'pendente').length;
    const low = (erp.products || []).filter(p => p.stock && totalUnits(p) <= (Number(p.minStock) || 0) && p.active !== false).length;
    const calls = (st.waiterCalls || []).filter(c => c.status === 'pendente').length + entregasAguardando().length;
    const open = (st.orders || []).filter(o => o.orderStatus !== 'cancelado' && (o.paymentStatus !== 'pago' || o.orderStatus !== 'entregue')).length;
    const chats = (st.chats || []).reduce((s, c) => s + (Number(c.unreadStaff) || 0), 0);
    return { recebimento: pend, aprovacoes: pend, estoque: low, vendas: calls + open + chats, calls: calls + chats, chats };
  }

  function render() {
    if (!isLoggedIn()) return renderLogin();
    const onlyTv = can('tv') && allowedModules().length === 1;
    if (onlyTv && (S().tv || {}).salonKey) {
      location.replace('/?view=tv&chave=' + encodeURIComponent(S().tv.salonKey));
      return '<div class="adm-empty-full"><p>Abrindo a TV do salão…</p></div>';
    }
    document.body.classList.remove('tv-mode');
    if (onlyTv) return `<div class="adm-shell"><div class="adm-empty-full">${I('monitor', 40)}<h2>TV do salão</h2><p>O link da TV ainda não foi criado. Peça ao administrador para abrir o painel uma vez.</p><button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.logout()">${I('logout', 16)} Sair</button></div></div>`;
    const mod = currentModule();
    if (!mod) {
      return `<div class="adm-shell"><div class="adm-empty-full">${I('lock', 40)}<h2>Sem módulos liberados</h2><p>Peça ao administrador para liberar o acesso.</p><button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.logout()">${I('logout', 16)} Sair</button></div></div>`;
    }
    const c = counts();
    const groups = [];
    allowedModules().forEach(m => {
      let g = groups.find(x => x.name === m.group);
      if (!g) groups.push(g = { name: m.group, items: [] });
      g.items.push(m);
    });
    const u = me();
    const badge = (id) => {
      const n = id === 'aprovacoes' ? (can('aprovacoes', 'use') ? c.aprovacoes : 0) : c[id];
      if (!n) return '';
      const warn = id === 'estoque' || (id === 'vendas' && c.calls);
      return `<span class="adm-badge ${warn ? 'warn' : ''}">${n}</span>`;
    };
    let content = '';
    try {
      content = renderModule(mod);
    } catch (e) {
      console.error(e);
      content = `<div class="adm-card"><p>Não foi possível exibir este módulo: ${esc(e.message)}</p></div>`;
    }
    return `
      <div class="adm-shell">
        <aside class="adm-side" id="admSide">
          <div class="adm-side-brand">
            <div class="adm-brand-logo"><img src="/img/logo-imperador-sm.webp" alt="${esc((S().settings || {}).brandName || 'Imperador Lounge Bar')}" /><small>Gestão do bar</small></div>
            <button class="adm-side-close" onclick="document.getElementById('admSide').classList.remove('open')" aria-label="Fechar menu">${I('x', 18)}</button>
          </div>
          <nav class="adm-nav">
            ${groups.map(g => `
              <div class="adm-nav-group">${esc(g.name)}</div>
              ${g.items.map(m => `
                <button class="adm-nav-item ${m.id === mod.id ? 'active' : ''}" onclick="ImperadorApp.setAdminTab('${m.id}')">
                  ${I(m.icon, 18)}<span>${esc(m.label)}</span>${badge(m.id)}
                </button>`).join('')}`).join('')}
          </nav>
          <div class="adm-side-links">
            ${can('tv') && (S().tv || {}).salonKey ? `<a class="tv-link" href="/?view=tv&chave=${encodeURIComponent(S().tv.salonKey)}" target="_blank" rel="noopener">${I('monitor', 16)} Abrir TV do salão</a>` : ''}
            <button onclick="ImperadorApp.setViewMode('home')">${I('globe', 16)} Ver site</button>
            <button onclick="ImperadorApp.setViewMode('menu')">${I('phone', 16)} Cardápio QR</button>
            <button onclick="ImperadorApp.setViewMode('tablet')">${I('tablet', 16)} Tablet da mesa</button>
          </div>
          <div class="adm-user">
            <span class="adm-avatar">${esc((u.name || '?').trim().charAt(0).toUpperCase())}</span>
            <div class="adm-user-info"><strong>${esc(u.name)}</strong><small>${esc(u.roleLabel || '')}</small></div>
            <button class="adm-icon-btn" title="Alterar senha" onclick="ImperadorAdmin.openPasswordModal()">${I('key', 17)}</button>
            <button class="adm-icon-btn" title="Sair" onclick="ImperadorAdmin.logout()">${I('logout', 17)}</button>
          </div>
        </aside>
        <main class="adm-main">
          <header class="adm-top">
            <button class="adm-icon-btn adm-menu-btn" onclick="document.getElementById('admSide').classList.add('open')" aria-label="Menu">${I('menu', 20)}</button>
            <div class="adm-top-title">
              <span class="adm-top-icon">${I(mod.icon, 20)}</span>
              <div><h1>${esc(mod.label)}</h1><p>${esc(mod.desc)}</p></div>
            </div>
            <div class="adm-top-actions">
              ${level(mod.id) < 3 ? `<span class="adm-chip">${I(level(mod.id) === 1 ? 'eye' : 'check', 14)} ${LEVEL_LABEL[Object.keys(LEVEL)[level(mod.id)]]}</span>` : ''}
              <button class="adm-icon-btn adm-theme-btn" title="Modo claro / escuro" onclick="ImperadorAdmin.themeToggle()">${I(document.documentElement.getAttribute('data-theme') === 'light' ? 'moon' : 'sun', 18)}</button>
              <button class="adm-icon-btn" title="Atualizar dados" onclick="ImperadorAdmin.refresh()">${I('refresh', 18)}</button>
            </div>
          </header>
          <div id="admCallsSlot">${chamadosAlerta()}</div>
          <section class="adm-content">${content}</section>
        </main>
      </div>`;
  }

  // --------------------------------------------------------------------------
  // CHAMADOS DAS MESAS: alerta em todas as telas de quem está gerenciando o dia
  // --------------------------------------------------------------------------
  const MOTIVO_ICO = { conta: 'receipt', garcom: 'bell', pedido: 'utensils', carvao: 'flame' };
  function chamadosVisiveis() {
    if (!can('vendas', 'use')) return [];
    const eu = me() ? me().id : '';
    return (S().waiterCalls || []).filter(c => c.status === 'pendente' && (can('vendas', 'edit') || !c.assignedToId || c.assignedToId === eu));
  }
  function entregasAguardando() {
    return can('vendas', 'use') ? (S().orders || []).filter(o => o.delivery && o.delivery.status === 'aguardando_taxa' && o.orderStatus !== 'cancelado') : [];
  }
  function chamadosAlerta() {
    const lista = chamadosVisiveis(), entregas = entregasAguardando();
    if (!lista.length && !entregas.length) return '';
    const eu = me() ? me().id : '', gerente = can('vendas', 'edit');
    const titulo = [lista.length ? (lista.length === 1 ? '1 chamado da mesa' : lista.length + ' chamados das mesas') : '',
      entregas.length ? (entregas.length === 1 ? '1 entrega aguardando o valor' : entregas.length + ' entregas aguardando o valor') : ''].filter(Boolean).join(' · ');
    return `<div class="adm-calls-bar" role="alert">
      <div class="adm-calls-bar-head">${I('bell', 18)} <strong>${titulo}</strong>
        <small>${entregas.length && !lista.length ? 'Defina a taxa de entrega: o cliente vê o total na hora.' : gerente ? 'Passe para uma atendente ou marque como atendido. O cliente recebe o aviso na hora.' : 'O cliente recebe o aviso quando você pega o chamado.'}</small></div>
      ${entregas.map(o => `<div class="adm-call-row novo">
          <span class="adm-call-ico">${I('truck', 18)}</span>
          <div class="adm-call-info"><strong>Entrega · ${esc(o.customerName || '')} · ${brl(o.subtotal)}</strong>
            <small>${esc(o.delivery.address || '')}${o.delivery.reference ? ' (' + esc(o.delivery.reference) + ')' : ''} · ${esc(o.delivery.payment || '')}${o.delivery.payment === 'Dinheiro' ? (o.delivery.changeFor ? ' · troco p/ ' + brl(o.delivery.changeFor) : ' · sem troco') : ''}</small></div>
          <span class="adm-call-st">Aguardando taxa</span>
          <div class="adm-call-acts"><button class="adm-btn adm-btn-primary adm-btn-sm" onclick="ImperadorAdmin.viewOrder(${jsq(o.id)})">${I('truck', 14)} Definir taxa de entrega</button></div>
        </div>`).join('')}
      ${lista.map(c => {
        const meu = c.assignedToId && c.assignedToId === eu;
        return `<div class="adm-call-row ${c.assignedToId ? 'com' : 'novo'}">
          <span class="adm-call-ico">${I(MOTIVO_ICO[c.type] || 'bell', 18)}</span>
          <div class="adm-call-info"><strong>${esc(c.tableId || 'Mesa ?')}${c.customerName ? ' · ' + esc(c.customerName) : ''}</strong>
            <small>${esc(c.message || '')} · ${esc(c.createdAt || '')}</small></div>
          <span class="adm-call-st">${c.assignedToId ? `${I('check', 13)} ${meu ? 'Com você' : 'Com ' + esc(c.assignedToName || '')}` : 'Novo'}</span>
          <div class="adm-call-acts">
            ${gerente ? `<select class="adm-select sm" title="Passar para uma atendente" onchange="if(this.value)ImperadorAdmin.chamadoPara(${jsq(c.id)}, this.value)">
              <option value="">${c.assignedToId ? 'Trocar atendente…' : 'Passar para…'}</option>
              ${vendedores().filter(u => u.id !== c.assignedToId).map(u => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select>` : ''}
            ${!meu ? `<button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.chamadoPara(${jsq(c.id)}, '')">${I('user', 14)} Eu vou</button>` : ''}
            <button class="adm-btn adm-btn-ok adm-btn-sm" onclick="ImperadorAdmin.act('chamado_resolver',{id:${jsq(c.id)}},{close:false})">${I('check', 14)} Atendido</button>
          </div></div>`;
      }).join('')}
    </div>`;
  }
  function chamadoPara(id, userId) { return act('chamado_direcionar', { id, userId }, { close: false }); }
  function pintarChamados() {
    const slot = document.getElementById('admCallsSlot');
    if (slot && !slot.contains(document.activeElement)) slot.innerHTML = chamadosAlerta();
  }
  // histórico do dia, com a avaliação do cliente
  function chamadosHoje() {
    const hoje = (S().waiterCalls || []).filter(c => c.status === 'atendido' && String(c.ts || c.resolvedAt || '').slice(0, 10) === today());
    if (!hoje.length) return '';
    const notas = hoje.filter(c => c.feedback);
    const media = notas.length ? notas.reduce((s, c) => s + c.feedback.rating, 0) / notas.length : 0;
    const est = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
    return `<div class="adm-card"><div class="adm-card-head"><h3>${I('bell', 18)} Chamados atendidos hoje</h3>
        <span class="adm-chip">${hoje.length} atendido(s)${notas.length ? ` · nota média ${media.toFixed(1).replace('.', ',')} ★` : ''}</span></div>
      <div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Mesa / cliente</th><th>Motivo</th><th>Quem atendeu</th><th>Avaliação do cliente</th></tr></thead>
      <tbody>${hoje.slice(0, 40).map(c => `<tr><td><strong>${esc(c.tableId || '')}</strong>${c.customerName ? `<small>${esc(c.customerName)}</small>` : ''}</td>
        <td>${esc(c.message || '')}<small>${esc(c.createdAt || '')}${c.resolvedAt ? ' → ' + esc(String(c.resolvedAt).slice(11, 16)) : ''}</small></td>
        <td>${esc(c.assignedToName || c.resolvedBy || '')}</td>
        <td>${c.feedback ? `<span class="adm-stars">${est(c.feedback.rating)}</span>${c.feedback.comment ? `<small>“${esc(c.feedback.comment)}”</small>` : ''}` : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
  // aviso sonoro curto quando chega chamado novo
  function sinal() {
    try {
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      const ctx = sinal.ctx = sinal.ctx || new C();
      [0, 0.18].forEach((t, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = i ? 1320 : 880; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.0001, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.35);
        o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.4);
      });
    } catch (e) { /* sem som */ }
  }

  function renderModule(mod) {
    switch (mod.id) {
      case 'dashboard': return mDashboard();
      case 'tv': return mTv();
      case 'estrategia': return mEstrategia();
      case 'caixa': return mCaixa();
      case 'recebimento': return mRecebimento();
      case 'aprovacoes': return mAprovacoes();
      case 'estoque': return mEstoque();
      case 'vendas': return mVendas();
      case 'cardapio': return mCardapio();
      case 'produtos': return mProdutos();
      case 'comissoes': return mComissoes();
      case 'financeiro': return mFinanceiro();
      case 'usuarios': return mUsuarios();
      case 'site': return mSite();
      case 'redes': return legacy('redes', A().renderAdminInstagramTab());
      case 'mesas': return legacy('mesas', A().renderAdminTablesQrTab());
      case 'config': return legacy('config', A().renderAdminSettingsTab());
      default: return '';
    }
  }

  function legacy(mod, html) {
    if (can(mod, 'edit')) return `<div class="adm-legacy">${html}</div>`;
    return `<div class="adm-note">${I('eye', 16)} Seu perfil pode apenas visualizar este módulo.</div><div class="adm-legacy adm-readonly">${html}</div>`;
  }

  // --------------------------------------------------------------------------
  // Componentes
  // --------------------------------------------------------------------------
  const kpi = (label, value, sub = '', icon = '', tone = '') => `
    <div class="adm-kpi ${tone}">
      <div class="adm-kpi-top">${icon ? `<span class="adm-kpi-icon">${I(icon, 18)}</span>` : ''}<span>${label}</span></div>
      <strong>${value}</strong>${sub ? `<small>${sub}</small>` : ''}
    </div>`;
  const tabs = (key, items, extra = '') => `
    <div class="adm-tabs">${items.map(([id, label, n]) => `
      <button class="${view[key] === id ? 'active' : ''}" onclick="ImperadorAdmin.setView('${key}','${id}')">${label}${n ? `<span>${n}</span>` : ''}</button>`).join('')}${extra}</div>`;
  const empty = (icon, title, text = '') => `<div class="adm-empty">${I(icon, 34)}<strong>${title}</strong>${text ? `<p>${text}</p>` : ''}</div>`;
  const statusPill = (s) => {
    const map = {
      pendente: ['warn', 'Pendente'], aprovada: ['ok', 'Aprovada'], rejeitada: ['bad', 'Rejeitada'], pago: ['ok', 'Pago'],
      recebido: ['info', 'Recebido'], preparando: ['warn', 'Preparando'], pronto: ['info', 'Pronto'], entregue: ['ok', 'Entregue'],
      cancelado: ['bad', 'Cancelado'], aguardando: ['warn', 'Aguardando']
    };
    const [tone, label] = map[s] || ['', s || '—'];
    return `<span class="adm-pill ${tone}">${esc(label)}</span>`;
  };
  function setView(key, value) { view[key] = value; rerender(); }

  // --------------------------------------------------------------------------
  // Cálculos compartilhados
  // --------------------------------------------------------------------------
  const products = () => ((S().erp || {}).products || []);
  const productMap = () => Object.fromEntries(products().map(p => [p.id, p]));
  function totalUnits(p) {
    const st = p.stock || {};
    return (Number(st.deposito) || 0) + (Number(st.bar) || 0) + (Number(st.uso) || 0) / (Number(p.content) || 1);
  }
  function compCost(p, qty, from) {
    if (!p) return 0;
    const c = Number(p.avgCost) || 0;
    return from === 'uso' ? c / (Number(p.content) || 1) * qty : c * qty;
  }
  function itemCost(item) {
    const comp = item.composition || [];
    if (!comp.length) return Number(item.costPrice) || 0;
    const pm = productMap();
    return comp.reduce((s, c) => s + compCost(pm[c.productId], Number(c.qty) || 0, c.from), 0) + (Number(item.extraCost) || 0);
  }
  const validOrders = () => (S().orders || []).filter(o => o.orderStatus !== 'cancelado');
  const orderDay = (o) => String(o.ts || o.createdAt || '').slice(0, 10);
  function commissionRule() { return ((S().settings || {}).commission) || { mode: 'individual', percent: 5 }; }
  function sellerPct(id) {
    if (!id) return 0;
    const rule = commissionRule();
    if (rule.mode === 'unica') return Number(rule.percent) || 0;
    const u = meta.users.find(x => x.id === id) || (me() && me().id === id ? me() : null);
    return u ? Number(u.commissionPercent) || 0 : 0;
  }
  function inPeriod(o, period) {
    const d = orderDay(o);
    if (period === 'hoje') return d === today();
    if (period === '7d') { const lim = new Date(Date.now() - 6 * 864e5); return d >= `${lim.getFullYear()}-${pad(lim.getMonth() + 1)}-${pad(lim.getDate())}`; }
    if (period === 'mes') return d.slice(0, 7) === thisMonth();
    return true;
  }

  // --------------------------------------------------------------------------
  // MÓDULO: PAINEL
  // --------------------------------------------------------------------------
  function mDashboard() {
    const st = S();
    const c = counts();
    const orders = validOrders();
    const todayOrders = orders.filter(o => orderDay(o) === today());
    const monthOrders = orders.filter(o => orderDay(o).slice(0, 7) === thisMonth());
    const sum = (arr, k = 'total') => arr.reduce((s, o) => s + (Number(o[k]) || 0), 0);
    const parts = [];
    const kpis = [];
    if (can('vendas')) {
      const own = can('vendas', 'use') && !can('vendas', 'edit') && !can('comissoes');
      kpis.push(kpi(own ? 'Minhas vendas hoje' : 'Vendas hoje', brl(sum(todayOrders)), `${todayOrders.length} pedido(s)`, 'cart'));
      kpis.push(kpi(own ? 'Minhas vendas no mês' : 'Vendas no mês', brl(sum(monthOrders)), `Ticket médio ${brl(monthOrders.length ? sum(monthOrders) / monthOrders.length : 0)}`, 'chart'));
      if (own && me()) {
        const mine = monthOrders.filter(o => o.sellerId === me().id);
        kpis.push(kpi('Minha comissão no mês', brl(sum(mine, 'subtotal') * sellerPct(me().id) / 100), `${pct(sellerPct(me().id))} sobre as vendas`, 'percent', 'tone-gold'));
      }
    }
    if (can('aprovacoes', 'use') || can('recebimento')) kpis.push(kpi('Notas aguardando aprovação', c.aprovacoes, can('aprovacoes', 'use') ? 'Clique em Aprovações para liberar' : '', 'clipboard-check', c.aprovacoes ? 'tone-warn' : ''));
    if (can('estoque')) {
      const value = products().reduce((s, p) => s + totalUnits(p) * (Number(p.avgCost) || 0), 0);
      kpis.push(kpi('Valor em estoque', brl(value), `${products().length} produtos`, 'box'));
      kpis.push(kpi('Abaixo do mínimo', c.estoque, c.estoque ? 'Reposição necessária' : 'Tudo em dia', 'alert', c.estoque ? 'tone-bad' : 'tone-ok'));
    }
    if (can('financeiro')) {
      const d = dre(thisMonth());
      kpis.push(kpi('Resultado do mês', brl(d.net), `Margem ${pct(d.revenue ? d.net / d.revenue * 100 : 0)}`, 'wallet', d.net >= 0 ? 'tone-ok' : 'tone-bad'));
    }
    if (can('tv')) {
      parts.push(`<div class="adm-tv-cta"><div>${I('monitor', 22)}<div><strong>TV do salão</strong><small>Clipes pedidos pelos clientes, fila com o nome de quem pediu, promoções e preços do cardápio. Sem nenhum dado interno.</small></div></div>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorApp.setAdminTab('tv')">${I('monitor', 16)} Gerenciar TV</button></div>`);
    }
    parts.push(`<div class="adm-kpis">${kpis.join('')}</div>`);
    if (can('comissoes') || can('vendas', 'edit')) parts.push(rankingVendedores());

    if (can('vendas', 'use')) {
      const hist = chamadosHoje();     // os chamados abertos aparecem no alerta do topo
      if (hist && can('vendas', 'edit')) parts.push(hist);
    }

    const row = [];
    if (can('vendas')) {
      const days = [];
      for (let i = 13; i >= 0; i--) {
        const d = new Date(Date.now() - i * 864e5);
        const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        days.push({ key, label: `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`, total: sum(orders.filter(o => orderDay(o) === key)) });
      }
      row.push(`<div class="adm-card"><div class="adm-card-head"><h3>Vendas dos últimos 14 dias</h3></div>${barChart(days)}</div>`);
      const top = topItems(monthOrders).slice(0, 6);
      row.push(`<div class="adm-card"><div class="adm-card-head"><h3>Mais vendidos no mês</h3></div>
        ${top.length ? `<ol class="adm-rank">${top.map(t => `<li><span>${esc(t.name)}</span><small>${qtyFmt(t.qty)} un · ${brl(t.total)}</small></li>`).join('')}</ol>` : empty('cart', 'Sem vendas no mês')}</div>`);
    }
    if (can('estoque')) {
      const low = products().filter(p => totalUnits(p) <= (Number(p.minStock) || 0) && p.active !== false).slice(0, 8);
      if (low.length) {
        row.push(`<div class="adm-card"><div class="adm-card-head"><h3>${I('alert', 18)} Repor estoque</h3></div>
          <ul class="adm-list">${low.map(p => `<li><span>${esc(p.name)}</span><small class="bad">${qtyFmt(totalUnits(p))} de mín. ${qtyFmt(p.minStock)} ${esc(p.unit)}</small></li>`).join('')}</ul></div>`);
      }
    }
    if (row.length) parts.push(`<div class="adm-grid-2">${row.join('')}</div>`);
    return parts.join('');
  }

  // ----------------------------------------------- módulo TV do salão (controle)
  let tvPromosDraft = null;
  function mTv() {
    const tv = S().tv || {};
    const edit = can('tv', 'edit');
    const use = can('tv', 'use');
    tvPromosDraft = JSON.parse(JSON.stringify(tv.promos || []));
    const call = tv.call;
    const places = ['Caixa', 'Gerência', 'Bar', 'Cozinha', 'Tabacaria', 'Recepção', 'Salão'];
    return `
      ${tvAdsCard(tv, edit, use)}
      <div class="adm-grid-2">
        ${use ? `<div class="adm-card"><div class="adm-card-head"><h3>${I('megaphone', 18)} Chamar alguém na TV</h3></div>
          <p class="adm-muted-p">Aparece em tela cheia na TV por 30 segundos, com aviso sonoro.</p>
          <div class="adm-form">
            <label class="adm-field"><span>Quem?</span><input id="tvName" list="tvStaff" placeholder="Nome do atendente" />
              <datalist id="tvStaff">${(meta.staffNames || []).map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
            <div class="adm-chipset">${places.map((pl, i) => `<label><input type="radio" name="tvPlace" value="${pl}" ${i === 0 ? 'checked' : ''} /><span>${pl}</span></label>`).join('')}</div>
            <label class="adm-field"><span>Mensagem (opcional)</span><input id="tvMsg" maxlength="120" placeholder="Ex.: troco para a mesa 5" /></label>
            <button class="adm-btn adm-btn-primary adm-btn-block" onclick="ImperadorAdmin.tvCall()">${I('megaphone', 16)} Chamar agora</button>
          </div>
          ${call ? `<div class="adm-note">${I('info', 16)} <span style="flex:1">Última chamada: <strong>${esc(call.name)}</strong> → ${esc(call.place)} às ${String(call.at).slice(11, 16)} (por ${esc(call.by)}).</span>
            <button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.act('tv_chamar',{name:${jsq(call.name)},place:${jsq(call.place)},message:${jsq(call.message || '')}},{close:false})">${I('refresh', 14)} Repetir</button></div>` : ''}
        </div>` : ''}
        ${use ? tvReiCard(tv) : ''}
        ${use ? tvBirthdayCard(tv) : ''}
        <div class="adm-card"><div class="adm-card-head"><h3>${I('sparkles', 18)} Promoções na TV</h3></div>
          <p class="adm-muted-p">Os textos ativos aparecem na lateral da TV, um de cada vez.</p>
          <div id="tvPromos">${tvPromoRows(edit)}</div>
          ${edit ? `<div class="adm-inline-add"><input id="tvNewPromo" maxlength="160" placeholder="Ex.: Happy hour — Balde de Heineken R$ 69,90 até 21h" onkeydown="if(event.key==='Enter'){event.preventDefault();ImperadorAdmin.tvPromoAdd()}" />
            <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.tvPromoAdd()">${I('plus', 16)} Adicionar</button></div>
          <div class="adm-section-title"><h4>Exibição</h4></div>
          <label class="adm-check"><input type="checkbox" id="tvPrices" onchange="ImperadorAdmin.act('tv_config',{showPrices:this.checked},{close:false})" ${tv.showPrices !== false ? 'checked' : ''} /> <span><strong>Faixa de preços</strong>: passa na parte de baixo da TV os itens disponíveis do cardápio com o preço</span></label>
` : ''}
        </div>
      </div>
      ${tvMusicCard(edit, use)}`;
  }

  // Fila de músicas pedidas pelos clientes (clipes do YouTube na TV)
  function tvMusicCard(edit, use) {
    const tv = S().tv || {};
    const m = tv.music || {};
    const on = m.enabled !== false;
    const q = m.queue || [];
    const pend = m.pending || [];
    const likes = (x) => (x.likedBy || []).length;
    const longLink = tv.salonKey ? `${location.origin}/?view=tv&chave=${encodeURIComponent(tv.salonKey)}` : '';
    const link = tv.salonShort ? `${location.origin}/tv/${tv.salonShort}` : longLink;
    const btn = (cls, title, icon, action, txt = '') => `<button class="adm-btn adm-btn-sm ${cls}" title="${title}" onclick="${action}">${I(icon, 14)}${txt ? ' ' + txt : ''}</button>`;
    const seq = m.playlist || [];
    const row = (x, kind, idx) => `<li class="adm-music-${kind}">
      <img src="https://i.ytimg.com/vi/${esc(x.videoId)}/default.jpg" alt="" loading="lazy" />
      <div><strong>${esc(x.title)}</strong><small>${kind === 'now' ? '<b>Tocando agora</b> · ' : kind === 'pend' ? '<b>Aguardando aprovação</b> · ' : ''}${esc(x.name)}${x.table ? ` · ${esc(x.table)}` : ''} · ${I('heart', 12)} ${likes(x)}</small></div>
      ${use ? `<div class="adm-music-btns">
        ${kind === 'pend' ? btn('adm-btn-primary', 'Aprovar: entra na fila', 'check', `ImperadorAdmin.act('musica_aprovar',{id:${jsq(x.id)}},{close:false})`, 'Aprovar') : ''}
        ${kind === 'now' ? btn('adm-btn-ghost', 'Pular para a próxima', 'send', `ImperadorAdmin.act('musica_remover',{id:${jsq(x.id)}},{close:false})`, 'Pular') : ''}
        ${kind === 'queue' ? btn('adm-btn-primary', 'Cortar a atual e tocar esta agora', 'bolt', `ImperadorAdmin.act('musica_tocar_agora',{id:${jsq(x.id)}},{close:false})`, 'Tocar agora') : ''}
        ${kind === 'queue' && idx > 0 ? btn('adm-btn-ghost', 'Passar na frente: vira a próxima da fila', 'layers', `ImperadorAdmin.act('musica_frente',{id:${jsq(x.id)}},{close:false})`, 'Na frente') : ''}
        ${kind === 'queue' ? btn('adm-btn-ghost', 'Cancelar: tirar da fila', 'trash', `ImperadorAdmin.act('musica_remover',{id:${jsq(x.id)}},{close:false})`, 'Cancelar') : ''}
        ${btn('adm-btn-danger', 'Cortar e bloquear (palavrão, conteúdo impróprio): não pode ser pedida de novo', 'x-circle', `ImperadorAdmin.act('musica_remover',{id:${jsq(x.id)},block:true},{close:false})`, kind === 'pend' ? 'Recusar' : 'Bloquear')}
      </div>` : ''}
    </li>`;
    return `
      <div class="adm-card adm-salon"><div class="adm-card-head"><h3>${I('monitor', 18)} TV do salão (para os clientes)</h3></div>
        <p class="adm-muted-p">Abra este link no navegador da TV do salão. Ele mostra <strong>só</strong> o clipe, a fila com o nome de quem pediu, as promoções, os preços do cardápio e o logo. <strong>Nenhuma venda, faturamento ou dado interno aparece.</strong> Não precisa de login.</p>
        <div class="adm-salon-short"><small>1. No navegador da TV, digite:</small><strong>${esc(location.host)}/<b>tv</b></strong>
          ${use ? `<small style="margin-top:10px">2. Digite aqui os 4 números que aparecerem na TV:</small>
          <div class="adm-inline-add adm-salon-cod"><input id="tvCodigo" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="0000" aria-label="Código que está na TV" onkeydown="if(event.key==='Enter'){event.preventDefault();ImperadorAdmin.tvConectar()}" />
            <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.tvConectar()">${I('monitor', 16)} Conectar TV</button></div>` : ''}
          <span class="adm-muted-p">A TV fica conectada: da próxima vez, é só abrir o mesmo endereço.</span></div>
        ${link ? `<p class="adm-muted-p">Se preferir, use o link direto, que não pede código:</p>
          <div class="adm-salon-link"><input readonly value="${esc(link)}" onclick="this.select()" />
          <button class="adm-btn adm-btn-primary" onclick="navigator.clipboard&&navigator.clipboard.writeText(${jsq(link)});ImperadorApp._internal.showToast('Link da TV copiado.','emerald')">${I('copy', 15)} Copiar</button>
          <a class="adm-btn adm-btn-ghost" href="${esc(link)}" target="_blank" rel="noopener">${I('external', 15)} Abrir</a></div>
          ${edit ? `<button class="adm-link-btn" onclick="ImperadorUI.ask('Criar um link novo? O link atual para de funcionar na TV.').then(function(ok){if(ok){ImperadorAdmin.act('tv_link_novo',{},{close:false})}})">Gerar link novo (se o link vazou)</button>` : ''}`
          : `<p class="adm-muted-p">Recarregue a página para gerar o link.</p>`}
        ${tv.salonShort && longLink ? `<details class="adm-salon-long"><summary>Link completo</summary><input readonly value="${esc(longLink)}" onclick="this.select()" /></details>` : ''}
        <div class="adm-note">${I('info', 16)} <span><strong>Várias TVs:</strong> abra o mesmo link em quantas TVs quiser. Todas tocam o mesmo clipe, no mesmo ponto, e a fila anda junto. Na TV, toque na tela (ou aperte F no teclado) para <strong>tela cheia</strong>. Quem entra com o perfil <strong>TV do salão</strong> cai direto nela.</span></div>
      </div>

      <div class="adm-card adm-music"><div class="adm-card-head"><h3>${I('sparkles', 18)} Músicas pedidas pelos clientes</h3>
        <span class="adm-badge ${on ? 'ok' : ''}">${on ? 'Pedidos ligados' : 'Pausado'}</span></div>
        <p class="adm-muted-p"><strong>Pular</strong> passa para a próxima. <strong>Bloquear</strong> corta a música na hora (ex.: palavrão) e ela não pode mais ser pedida.${m.requireApproval ? ' Com a aprovação ligada, nada toca sem você aprovar.' : ''}</p>
        ${pend.length ? `<h4 class="adm-music-h">Para aprovar <span class="adm-badge warn">${pend.length}</span></h4><ul class="adm-music-list">${pend.map(x => row(x, 'pend')).join('')}</ul>` : ''}
        ${m.now || q.length ? `<h4 class="adm-music-h">Na TV</h4><ul class="adm-music-list">${m.now ? row(m.now, 'now') : ''}${q.map((x, i) => row(x, 'queue', i)).join('')}</ul>`
          : !pend.length ? `<div class="adm-empty sm">${I('sparkles', 24)}<p>Nenhuma música na fila.</p></div>` : ''}
        ${use && (q.length || m.now) ? `<div class="adm-row-actions">
          <button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorUI.ask('Limpar toda a fila de músicas?').then(function(ok){if(ok){ImperadorAdmin.act('musica_limpar',{all:true},{close:false})}})">${I('trash', 14)} Limpar fila</button></div>` : ''}
        ${use ? `<div class="adm-section-title"><h4>Colocar música</h4></div>
          <form class="adm-mus-search" onsubmit="event.preventDefault();ImperadorAdmin.musAdmSearch()">
            <input id="musAdmQ" value="${esc(musAdm.q)}" placeholder="Música, artista ou link do YouTube" />
            <button class="adm-btn adm-btn-primary">${I('search', 15)} Buscar</button>
          </form>
          ${musAdm.busy ? '<p class="adm-muted-p">Buscando…</p>' : musAdm.error ? `<p class="adm-muted-p bad">${esc(musAdm.error)}</p>` : ''}
          ${musAdm.results.length ? `<ul class="adm-music-list adm-mus-res">${musAdm.results.map((r, i) => `<li>
            <img src="https://i.ytimg.com/vi/${esc(r.videoId)}/default.jpg" alt="" loading="lazy" />
            <div><strong>${esc(r.title)}</strong><small>${esc(r.author || '')}${r.seconds ? ` · ${Math.floor(r.seconds / 60)}:${String(r.seconds % 60).padStart(2, '0')}` : ''}</small></div>
            <div class="adm-music-btns">
              ${btn('adm-btn-ghost', 'Entra na fila agora (no fim)', 'plus', `ImperadorAdmin.musAdmAdd(${i},'fila')`, 'Fila')}
              ${btn('adm-btn-ghost', 'Entra como a próxima da fila', 'layers', `ImperadorAdmin.musAdmAdd(${i},'frente')`, 'Próxima')}
              ${btn('adm-btn-primary', 'Guardar na sequência da casa (toca quando a fila acaba)', 'save', `ImperadorAdmin.musAdmAdd(${i},'seq')`, 'Sequência')}
            </div></li>`).join('')}</ul>` : ''}

          <div class="adm-section-title"><h4>Sequência da casa <small class="adm-muted-p">${seq.length} música(s)</small></h4>
            ${seq.length ? `<button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorUI.ask('Apagar toda a sequência da casa?').then(function(ok){if(ok){ImperadorAdmin.act('musica_sequencia',{op:'clear'},{close:false})}})">${I('trash', 14)} Apagar</button>` : ''}</div>
          <p class="adm-muted-p">${m.followStyle !== false ? 'Enquanto ninguém pediu música (ou 8 horas depois do último pedido), a TV toca esta lista em ordem e repete. Depois de um pedido, ela continua no ritmo dele.' : 'Quando ninguém pediu música, a TV toca esta lista em ordem e repete.'} Use a busca acima e toque em <strong>Sequência</strong> para montar.</p>
          ${seq.length ? `<ol class="adm-music-list adm-mus-seq">${seq.map((x, i) => `<li>
            <span class="adm-mus-n">${i + 1}</span>
            <img src="https://i.ytimg.com/vi/${esc(x.videoId)}/default.jpg" alt="" loading="lazy" />
            <div><strong>${esc(x.title)}</strong><small>${esc(x.author || '')}</small></div>
            <div class="adm-music-btns">
              ${i > 0 ? `<button class="adm-btn adm-btn-sm adm-btn-ghost" title="Subir" onclick="ImperadorAdmin.act('musica_sequencia',{op:'up',id:${jsq(x.id)}},{close:false})">↑</button>` : ''}
              ${i < seq.length - 1 ? `<button class="adm-btn adm-btn-sm adm-btn-ghost" title="Descer" onclick="ImperadorAdmin.act('musica_sequencia',{op:'down',id:${jsq(x.id)}},{close:false})">↓</button>` : ''}
              ${btn('adm-btn-ghost', 'Tirar da sequência', 'trash', `ImperadorAdmin.act('musica_sequencia',{op:'del',id:${jsq(x.id)}},{close:false})`)}
            </div></li>`).join('')}</ol>` : `<div class="adm-empty sm">${I('sparkles', 24)}<p>Sequência vazia${m.autoplay !== false && (m.library || []).length ? ': a TV toca as músicas já pedidas.' : '.'}</p></div>`}` : ''}
        <div class="adm-note">${I('sparkles', 16)} <span><strong>${(m.library || []).length} música(s) guardada(s)</strong>: tudo o que os clientes pediram fica salvo no banco${m.autoplay !== false ? ' e volta a tocar quando a fila acaba' : ''}. Bloquear uma música também tira ela daqui.</span>
          ${use && (m.library || []).length ? `<button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorUI.ask('Apagar todas as músicas guardadas?').then(function(ok){if(ok){ImperadorAdmin.act('musica_biblioteca',{all:true},{close:false})}})">${I('trash', 14)} Apagar</button>` : ''}</div>
        ${edit ? `<div class="adm-section-title"><h4>Regras</h4></div>
          <p class="adm-muted-p">As opções abaixo salvam na hora que você toca.</p>
          <label class="adm-check"><input type="checkbox" id="musOn" onchange="ImperadorAdmin.act('musica_config',{enabled:this.checked},{close:false})" ${on ? 'checked' : ''} /> Clientes podem pedir músicas</label>
          <label class="adm-check"><input type="checkbox" id="musRitmo" onchange="ImperadorAdmin.act('musica_config',{followStyle:this.checked},{close:false})" ${m.followStyle !== false ? 'checked' : ''} /> <span><strong>Continuar no ritmo:</strong> sem pedidos na fila, a TV segue com clipes do mesmo estilo da última música pedida (sertanejo segue sertanejo, funk segue funk)${m.requireApproval ? '. Com a aprovação ligada, só usa músicas que já foram aprovadas' : ''}</span></label>
          <label class="adm-check"><input type="checkbox" id="musAuto" onchange="ImperadorAdmin.act('musica_config',{autoplay:this.checked},{close:false})" ${m.autoplay !== false ? 'checked' : ''} /> <span><strong>Sequência vazia:</strong> tocar as músicas já pedidas pelos clientes até alguém pedir outra</span></label>
          <label class="adm-check"><input type="checkbox" id="musCurtidas" onchange="ImperadorAdmin.act('musica_config',{replayLiked:this.checked},{close:false})" ${m.replayLiked !== false ? 'checked' : ''} /> <span><strong>Mais curtidas de volta:</strong> quando todos os pedidos forem atendidos, as músicas mais curtidas da noite tocam de novo (uma vez cada, da mais curtida para a menos), antes de seguir no ritmo</span></label>
          <label class="adm-check"><input type="checkbox" id="musAprov" onchange="ImperadorAdmin.act('musica_config',{requireApproval:this.checked},{close:false})" ${m.requireApproval ? 'checked' : ''} /> <span><strong>Aprovar antes de tocar</strong>: os pedidos só entram na fila depois que alguém da equipe aprovar</span></label>
          <div class="adm-form-row">
            <label class="adm-field"><span>Músicas por pessoa na fila</span><input id="musMax" type="number" min="1" max="10" value="${Number(m.maxPerPerson) || 2}" /></label>
            <label class="adm-field"><span>Duração máxima (minutos)</span><input id="musMin" type="number" min="2" max="20" value="${Number(m.maxMinutes) || 8}" /></label>
            <label class="adm-field"><span>Espera entre pedidos (minutos)</span><input id="musCool" type="number" min="0" max="60" value="${m.cooldownMinutes == null ? 5 : Number(m.cooldownMinutes)}" /><small>O mesmo cliente só pede outra depois desse tempo. 0 = sem espera.</small></label>
          </div>
          ${musGeoBox(m)}
          <label class="adm-field"><span>Palavras proibidas no nome da música (separadas por vírgula)</span>
            <textarea id="musWords" rows="3">${esc(m.blockedWords || '')}</textarea>
            <small>Pedidos com essas palavras no título são recusados na hora. A letra do clipe não é verificada: para isso, use Bloquear ou a aprovação.</small></label>
          <button class="adm-btn adm-btn-primary" style="margin-top:12px" onclick="ImperadorAdmin.act('musica_config',{enabled:document.getElementById('musOn').checked,requireApproval:document.getElementById('musAprov').checked,autoplay:document.getElementById('musAuto').checked,followStyle:document.getElementById('musRitmo').checked,maxPerPerson:+document.getElementById('musMax').value,maxMinutes:+document.getElementById('musMin').value,cooldownMinutes:+document.getElementById('musCool').value,geoEnabled:document.getElementById('musGeoOn').checked,geoRadius:+document.getElementById('musGeoR').value,blockedWords:document.getElementById('musWords').value},{close:false})">${I('save', 16)} Salvar números e palavras</button>
          ${(m.blocked || []).length ? `<p class="adm-muted-p" style="margin-top:12px">${(m.blocked || []).length} música(s) bloqueada(s). <button class="adm-link-btn" onclick="ImperadorUI.ask('Liberar todas as músicas bloqueadas?').then(function(ok){if(ok){ImperadorAdmin.act('musica_desbloquear',{all:true},{close:false})}})">Liberar todas</button></p>` : ''}` : ''}
      </div>`;
  }
  // Só quem está no bar pede música: local do Imperador + raio
  function musGeoBox(m) {
    const g = m.geo || {};
    const has = typeof g.lat === 'number' && typeof g.lng === 'number';
    return `<div class="adm-section-title"><h4>${I('map-pin', 16)} Só quem está no bar pode pedir</h4></div>
      <label class="adm-check"><input type="checkbox" id="musGeoOn" onchange="ImperadorAdmin.musGeoToggle(this)" ${g.enabled && has ? 'checked' : ''} /> <span><strong>Exigir localização</strong>: o celular do cliente precisa estar dentro do raio do Imperador para pedir ou curtir músicas. Os tablets das mesas aprovados no painel não precisam.</span></label>
      <div class="adm-note adm-note-acao">${I('map-pin', 16)} <span>${has
        ? `<strong>Local do bar marcado</strong>: <a href="https://www.google.com/maps?q=${g.lat},${g.lng}" target="_blank" rel="noopener">${g.lat.toFixed(5)}, ${g.lng.toFixed(5)}</a>${g.setBy ? ` · por ${esc(g.setBy)}` : ''}${g.setAt ? ` em ${fmtDate(String(g.setAt).slice(0, 16))}` : ''}`
        : '<strong>Local do bar ainda não marcado.</strong> Dentro do Imperador, ligue a chave acima ou toque no botão. Fora do bar, cole as coordenadas do Google Maps.'}</span>
        <button type="button" class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.musGeoHere()">${I('map-pin', 14)} ${has ? 'Marcar de novo' : 'Usar minha localização'}</button></div>
      <div class="adm-form-row adm-geo-row">
        <label class="adm-field"><span>Raio permitido (metros)</span><input id="musGeoR" type="number" min="30" max="1000" value="${Number(g.radius) || 100}" /><small>100 m cobre o salão e a calçada. Use mais se o GPS dentro do bar for fraco.</small></label>
        <div class="adm-field"><span>Ou cole do Google Maps</span><div class="adm-geo-cola"><input id="musGeoTxt" type="text" aria-label="Coordenadas do Google Maps" placeholder="-23.44000, -46.41000" autocomplete="off" /><button type="button" class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.musGeoPaste()">Marcar</button></div><small>No Google Maps, segure o dedo em cima do bar e copie os dois números que aparecem.</small></div>
      </div>`;
  }
  // Grava o local do bar; `ligar` já deixa a exigência ligada na mesma gravação
  function musGeoSave(lat, lng, ligar) {
    const r = document.getElementById('musGeoR'), t = document.getElementById('musGeoTxt');
    if (t) t.value = '';
    return act('musica_config', { geoLat: lat, geoLng: lng, ...(r && +r.value ? { geoRadius: +r.value } : {}), ...(ligar ? { geoEnabled: true } : {}) }, { close: false, keep: true });
  }
  async function musGeoToggle(el) {
    const g = (((A().getState().tv || {}).music || {}).geo) || {};
    if (!el.checked || typeof g.lat === 'number') { act('musica_config', { geoEnabled: el.checked }, { close: false }); return; }
    const ok = await ImperadorUI.ask('Para ligar, preciso marcar onde fica o bar, e vou usar a localização deste aparelho. Se você estiver em outro lugar, volte e cole as coordenadas do Google Maps.', { title: 'Você está dentro do Imperador agora?', ok: 'Sim, estou no bar' });
    if (!ok || !(await musGeoHere(true))) {
      const c = document.getElementById('musGeoOn'); if (c) c.checked = false;
      if (!ok) A().showToast('Continua desligado. Fora do bar, cole as coordenadas do Google Maps e ligue a chave.', 'emerald');
    }
  }
  async function musGeoHere(ligar) {
    const outro = ' Se preferir, cole as coordenadas do Google Maps no campo abaixo.';
    if (!navigator.geolocation) { A().showToast('Este aparelho não informa a localização.' + outro, 'danger'); return null; }
    A().showToast('Pegando a localização deste aparelho…', 'emerald');
    let pos;
    try {
      pos = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }));
    } catch (err) {
      A().showToast((err && err.code === 1 ? 'O celular não liberou a localização. Permita a localização para o navegador nos ajustes do aparelho e tente de novo.' : 'Não consegui pegar a localização. Ligue o GPS e tente de novo.') + outro, 'danger');
      return null;
    }
    const acc = Math.round(pos.coords.accuracy || 0);
    if (acc > 60 && !(await ImperadorUI.ask(`A localização veio imprecisa (±${acc} m). Salvar mesmo assim? O ideal é marcar com o GPS ligado, dentro do bar.`))) return null;
    return musGeoSave(pos.coords.latitude, pos.coords.longitude, ligar === true);
  }
  // Aceita "lat, lng" ou o link comprido do Google Maps
  function musGeoPaste() {
    const t = (document.getElementById('musGeoTxt') || {}).value || '', n = '(-?\\d{1,3}\\.\\d+)';
    let txt = t; try { txt = decodeURIComponent(t); } catch (e) { /* fica como veio */ }
    const m = txt.match(new RegExp('!3d' + n + '!4d' + n)) || txt.match(new RegExp('[?&](?:q|query|ll|destination)=' + n + '\\s*,\\s*\\+?' + n))
      || txt.match(new RegExp('@' + n + ',' + n)) || txt.match(new RegExp('^[\\s(]*' + n + '\\s*[,;\\s]\\s*' + n + '[\\s)]*$'));
    if (!m) { A().showToast(/goo\.gl/.test(t) ? 'O link curto não mostra o local. No Google Maps, copie os dois números (ex.: -23.44000, -46.41000).' : 'Não achei as coordenadas. Cole os dois números do Google Maps (ex.: -23.44000, -46.41000).', 'danger'); return; }
    musGeoSave(+m[1], +m[2]);
  }

  // Busca de músicas pelo painel (para a fila ou para a sequência da casa)
  const musAdm = { q: '', results: [], busy: false, error: '' };
  function musAdmRefresh() { rerender(); setTimeout(() => { const el = document.getElementById('musAdmQ'); if (el && musAdm.focus) { el.focus(); musAdm.focus = false; } }, 0); }
  async function musAdmSearch() {
    const q = ((document.getElementById('musAdmQ') || {}).value || '').trim();
    musAdm.q = q; musAdm.error = '';
    if (!q) return;
    musAdm.busy = true; musAdm.results = []; musAdmRefresh();
    try {
      if (/youtu\.?be|^[A-Za-z0-9_-]{11}$/.test(q)) {
        const d = await (await fetch('/api/music/info?url=' + encodeURIComponent(q))).json();
        if (!d.ok) throw new Error(d.error || 'Link inválido.');
        musAdm.results = [d.video];
      } else {
        const d = await (await fetch('/api/music/search?q=' + encodeURIComponent(q))).json();
        if (!d.ok) throw new Error(d.error || 'Falha na busca.');
        musAdm.results = d.results || [];
        if (!musAdm.results.length) musAdm.error = 'Nada encontrado. Tente outro nome ou cole o link.';
      }
    } catch (e) { musAdm.error = e.message; }
    musAdm.busy = false; musAdmRefresh();
  }
  function musAdmAdd(i, dest) {
    const r = musAdm.results[i];
    if (!r) return;
    const v = { videoId: r.videoId, title: r.title, author: r.author || '', seconds: r.seconds || 0 };
    if (dest === 'seq') act('musica_sequencia', Object.assign({ op: 'add' }, v), { close: false });
    else act('musica_adicionar', Object.assign({ front: dest === 'frente' }, v), { close: false });
  }

  function tvPromoRows(edit) {
    if (!tvPromosDraft.length) return `<div class="adm-empty sm">${I('sparkles', 24)}<p>Nenhuma promoção cadastrada.</p></div>`;
    return `<ul class="adm-promo-list">${tvPromosDraft.map((p, i) => `<li class="${p.active === false ? 'off' : ''}">
      ${edit ? `<label class="adm-switch"><input type="checkbox" ${p.active !== false ? 'checked' : ''} onchange="ImperadorAdmin.tvPromoToggle(${i}, this.checked)" /><span></span></label>` : ''}
      <span>${esc(p.text)}</span>
      ${edit ? `<button class="adm-icon-btn danger" onclick="ImperadorAdmin.tvPromoDel(${i})">${I('trash', 15)}</button>` : ''}</li>`).join('')}</ul>`;
  }
  function tvPromoAdd() {
    const el = document.getElementById('tvNewPromo');
    const text = (el.value || '').trim();
    if (!text) return;
    el.value = '';
    salvarPromos([...tvPromosDraft, { text, active: true }]);
  }
  // Cada mudança já fica salva; se o servidor recusar, a lista continua como estava
  const salvarPromos = (promos) => act('tv_config', { promos }, { close: false, keep: true });
  function tvPromoToggle(i, on) { salvarPromos(tvPromosDraft.map((p, k) => (k === i ? { ...p, active: on } : p))); }
  function tvPromoDel(i) { salvarPromos(tvPromosDraft.filter((p, k) => k !== i)); }
  // Quantas TVs estão abertas e se alguma ficou com a página antiga
  function tvLigadas() {
    const t = meta.tvs;
    if (!t) return '';
    if (!t.total) return `<div class="adm-note adm-note-warn">${I('alert', 16)} <span><strong>Nenhuma TV ligada agora.</strong> Abra ${esc(location.host)}/tv no navegador da TV.</span></div>`;
    if (t.antigas) return `<div class="adm-note adm-note-warn">${I('alert', 16)} <span><strong>${t.antigas} TV(s) com a página antiga:</strong> a propaganda não aparece nela. No controle da TV, aperte uma seta e escolha <strong>Recarregar</strong>. É só desta vez: depois ela se atualiza sozinha.</span></div>`;
    return `<div class="adm-note">${I('check', 16)} <span><strong>${t.total} TV(s) ligada(s)</strong> e atualizada(s).</span></div>`;
  }
  // Propaganda na TV: o que ela mostra quando não há música
  function tvAdsCard(tv, edit, use) {
    const ads = tv.ads || {};
    const modo = ads.mode || 'musica';
    const itens = ads.items || [];
    const ligada = modo !== 'musica';
    const now = (tv.music || {}).now, fila = ((tv.music || {}).queue || []).length;
    const temArte = ads.menu !== false || itens.some(x => x.active !== false);
    const noAr = !ligada ? 'A TV está só com música.'
      : !temArte ? '<b class="bad">Não há nada para mostrar: ligue o cardápio ou coloque uma imagem.</b>'
      : modo === 'sempre' ? `Propaganda no ar, sem música.${fila ? ` ${fila} pedido(s) guardado(s) na fila.` : ''}`
      : modo === 'junto' ? `A música continua. A propaganda aparece por ${durTxt(ads.showSeconds || 30)} a cada ${ads.everyMinutes || 10} minutos e volta para as músicas.`
      : now || fila ? `Tocando os pedidos. A propaganda entra quando a fila acabar${fila ? ` (${fila} na fila)` : ''}.` : 'Propaganda no ar até alguém pedir música.';
    const op = (id, ic, nome, txt) => `<button class="adm-ads-op ${modo === id ? 'on' : ''}" ${use ? '' : 'disabled'} aria-pressed="${modo === id}" onclick="ImperadorAdmin.act('tv_propaganda_modo',{mode:'${id}'},{close:false,keep:true})">${I(ic, 20)}<span><strong>${nome}</strong><small>${txt}</small></span></button>`;
    return `<div class="adm-card adm-ads"><div class="adm-card-head"><h3>${I('image', 18)} Propaganda na TV</h3><span class="adm-badge ${ligada ? 'ok' : ''}">${ligada ? 'Ligada' : 'Desligada'}</span></div>
      <label class="adm-ads-liga"><span class="adm-switch"><input type="checkbox" id="adsLiga" ${ligada ? 'checked' : ''} ${use ? '' : 'disabled'} onchange="ImperadorAdmin.act('tv_propaganda_modo',{mode:this.checked?'junto':'musica'},{close:false})" /><span></span></span>
        <span><strong>Ligar a propaganda</strong><small>${noAr}</small></span></label>
      ${ligada ? `<div class="adm-ads-ops">
        ${op('junto', 'sparkles', 'Por cima da música', 'A música continua. A propaganda aparece um pouco e volta para as músicas')}
        ${op('vazia', 'layers', 'Quando não tem pedido', 'A música para quando a fila acaba e entra a propaganda')}
        ${op('sempre', 'image', 'O tempo todo, sem música', 'A música para. Os pedidos ficam guardados na fila')}
      </div>
      ${modo === 'junto' ? `<div class="adm-form-row">
        <label class="adm-field"><span>Fica na tela por</span><select id="adsShow" class="adm-select" ${use ? '' : 'disabled'} onchange="ImperadorAdmin.act('tv_propaganda',{op:'config',showSeconds:+this.value},{close:false,keep:true})">${[20, 30, 60, 120].map(s => `<option value="${s}" ${s === (ads.showSeconds || 30) ? 'selected' : ''}>${durTxt(s)}</option>`).join('')}</select></label>
        <label class="adm-field"><span>Repete a cada</span><select id="adsEvery" class="adm-select" ${use ? '' : 'disabled'} onchange="ImperadorAdmin.act('tv_propaganda',{op:'config',everyMinutes:+this.value},{close:false,keep:true})">${[5, 10, 15, 30, 60].map(m => `<option value="${m}" ${m === (ads.everyMinutes || 10) ? 'selected' : ''}>${m} minutos</option>`).join('')}</select></label>
      </div>` : ''}` : ''}
      <div id="tvLigadas">${tvLigadas()}</div>
      <div class="adm-section-title"><h4>O que aparece na propaganda</h4></div>
      <label class="adm-check"><input type="checkbox" id="adsMenu" ${ads.menu !== false ? 'checked' : ''} ${edit ? '' : 'disabled'} onchange="ImperadorAdmin.act('tv_propaganda',{op:'config',menu:this.checked},{close:false})" /> <span><strong>Cardápio com os preços</strong>: sempre igual ao cardápio do site</span></label>
      ${itens.length ? `<ul class="adm-ads-list">${itens.map(x => `<li class="${x.active === false ? 'off' : ''}">
        ${x.image ? `<img src="${esc(x.image)}" alt="" loading="lazy" />` : `<span class="adm-ads-txt">${I('megaphone', 18)}</span>`}
        <div>${x.text ? esc(x.text) : 'Imagem'}</div>
        ${edit ? `<label class="adm-switch" title="Mostrar na TV"><input type="checkbox" ${x.active === false ? '' : 'checked'} onchange="ImperadorAdmin.act('tv_propaganda',{op:'toggle',id:${jsq(x.id)},active:this.checked},{close:false})" /><span></span></label>
        <button class="adm-btn adm-btn-ghost adm-btn-sm" title="Apagar" onclick="ImperadorAdmin.act('tv_propaganda',{op:'del',id:${jsq(x.id)}},{close:false})">${I('trash', 14)}</button>` : ''}</li>`).join('')}</ul>` : ''}
      ${edit ? `<button class="adm-btn adm-btn-primary adm-btn-block" style="margin-top:12px" onclick="ImperadorAdmin.tvAdsImagem()">${I('camera', 16)} Colocar imagem (flyer, promoção, evento)</button>
      <div class="adm-inline-add" style="margin-top:10px"><input id="adsTexto" maxlength="160" placeholder="Ou escreva: Sexta tem pagode ao vivo" onkeydown="if(event.key==='Enter'){event.preventDefault();ImperadorAdmin.tvAdsTexto()}" />
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.tvAdsTexto()">${I('plus', 16)} Adicionar</button></div>
      <label class="adm-field" style="margin-top:10px"><span>Cada tela fica por</span><select class="adm-select" onchange="ImperadorAdmin.act('tv_propaganda',{op:'config',seconds:+this.value},{close:false})">${[8, 12, 20, 30, 60].map(s => `<option value="${s}" ${s === (ads.seconds || 12) ? 'selected' : ''}>${s} segundos</option>`).join('')}</select></label>` : ''}
    </div>`;
  }
  function tvAdsTexto() {
    const text = val('adsTexto').trim();
    if (!text) { A().showToast('Escreva o texto da propaganda.', 'danger'); return; }
    act('tv_propaganda', { op: 'add', text }, { close: false });
  }
  async function tvAdsImagem() {
    const files = await ImperadorHome.pickFiles(false);
    if (!files.length) return;
    A().showToast('⏳ Enviando a imagem...');
    try {
      const image = await ImperadorHome.uploadImageFile(files[0], true);
      await act('tv_propaganda', { op: 'add', image }, { close: false });
    } catch (e) { A().showToast('❌ ' + esc(e.message || 'Não foi possível enviar a imagem.'), 'danger'); }
  }
  // Homenagens na TV (aniversário e rei do camarote): o que os dois quadros têm em comum
  const durTxt = (s) => s < 60 ? `${s} segundos` : `${Math.round(s / 60)} minuto${s >= 120 ? 's' : ''}`;
  const tempoTela = (id, padrao) => `<label class="adm-field"><span>Tela cheia por</span><select id="${id}" class="adm-select">${[20, 30, 60, 120, 180, 300, 600].map(s => `<option value="${s}" ${s === padrao ? 'selected' : ''}>${durTxt(s)}</option>`).join('')}</select></label>`;
  const musicaTela = (id) => `<label class="adm-field"><span>E a música?</span><select id="${id}" class="adm-select"><option value="0">Continua tocando</option><option value="1">Para (sem som) e toca a fanfarra</option></select></label>`;
  function naTvAgora(lista, acao, icone, extra) {
    const agora = new Date();
    const nowIso = new Date(agora - agora.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
    const ativos = (lista || []).filter(b => String(b.until || '') > nowIso);
    return ativos.length ? `<div class="adm-section-title"><h4>Na TV agora</h4></div><ul class="adm-bday-list">${ativos.map(b => `<li>
        <span>${I(icone, 16)}</span><div><strong>${esc(b.name)}</strong><small>${b.table ? esc(b.table) + ' · ' : ''}${extra ? esc(b[extra] || '') + ' · ' : ''}até ${String(b.until).slice(11, 16)} · por ${esc(b.by || '')}</small></div>
        <button class="adm-btn adm-btn-ghost adm-btn-sm" title="Mostrar em tela cheia de novo, por ${durTxt(b.seconds || 60 * (b.minutes || 1))}" onclick="ImperadorAdmin.act('${acao}',{op:'replay',id:${jsq(b.id)}},{close:false,keep:true})">${I('refresh', 14)} De novo</button>
        <button class="adm-btn adm-btn-ghost adm-btn-sm" title="Tirar da TV agora" onclick="ImperadorAdmin.act('${acao}',{op:'del',id:${jsq(b.id)}},{close:false,keep:true})">${I('trash', 14)} Tirar</button></li>`).join('')}</ul>` : '';
  }
  // Rei do camarote: mimo para quem comprou uma bebida especial
  const ROYAL_FOTO = '/img/royal-salute-21.webp';
  let reiFoto = '';
  function tvReiCard(tv) {
    const itens = (S().menuItems || []).filter(i => i.name && i.available !== false && i.id !== 'imp-garrafa-royal-salute');
    const grupos = (S().categories || []).map(c => [c.name, itens.filter(i => i.categoryId === c.id)]).filter(g => g[1].length);
    return `<div class="adm-card adm-bday-card" id="reiCard"><div class="adm-card-head"><h3>${I('crown', 18)} Rei do Camarote na TV</h3></div>
      <p class="adm-muted-p">O cliente comprou uma bebida especial? Mostre o nome, a mesa e a garrafa dele em tela cheia, com coroa e chuva dourada.</p>
      <div class="adm-form">
        <label class="adm-field"><span>Nome do cliente</span><input id="reiNome" maxlength="40" placeholder="Ex.: Ricardo" onkeydown="if(event.key==='Enter'){event.preventDefault();ImperadorAdmin.tvRei()}" /></label>
        <div class="adm-form-row">
          <label class="adm-field"><span>Mesa (opcional)</span><input id="reiMesa" maxlength="30" placeholder="Ex.: Mesa 7 ou Camarote 2" /></label>
          <label class="adm-field"><span>Título</span><select id="reiTitulo" class="adm-select" onchange="ImperadorAdmin.reiBebida()"><option value="rei">Rei do Camarote</option><option value="rainha">Rainha do Camarote</option><option value="grupo">Camarote Real (grupo)</option><option value="outro">Escrever outro título…</option></select></label>
        </div>
        <label class="adm-field" id="reiTituloOutro" hidden><span>Título que aparece na TV</span><input id="reiTituloTxt" maxlength="30" placeholder="Ex.: O Bigode, O Patrão" /></label>
        <div class="adm-rei-bebida"><img id="reiPrev" alt="" hidden />
          <label class="adm-field"><span>Bebida que ele comprou</span><select id="reiBebida" class="adm-select" onchange="ImperadorAdmin.reiBebida()">
            <option value="royal">Royal Salute 21 Anos</option><option value="">Outra bebida (escrever o nome)…</option>
            ${grupos.map(g => `<optgroup label="${esc(g[0])}">${g[1].map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('')}</optgroup>`).join('')}</select></label></div>
        <div id="reiOutra" hidden>
          <label class="adm-field"><span>Nome da bebida</span><input id="reiNomeBebida" maxlength="60" placeholder="Ex.: Blue Label 750 ml" /></label>
          <button class="adm-btn adm-btn-ghost" style="margin-top:8px" onclick="ImperadorAdmin.reiEnviarFoto()">${I('camera', 16)} Colocar foto da garrafa</button></div>
        <div class="adm-form-row">
          ${tempoTela('reiMin', 30)}
          ${musicaTela('reiPausa')}
        </div>
        <div class="adm-form-row">
          <label class="adm-field"><span>Depois, nome na lateral por</span><select id="reiHoras" class="adm-select"><option value="0">não mostrar</option>${[1, 2, 3, 4].map(h => `<option value="${h}" ${h === 1 ? 'selected' : ''}>${h} hora${h > 1 ? 's' : ''}</option>`).join('')}</select></label>
        </div>
        <label class="adm-field"><span>Mensagem (opcional)</span><input id="reiMsg" maxlength="120" placeholder="Ex.: Bom gosto é para poucos. O Imperador brinda com você!" /></label>
        <button class="adm-btn adm-btn-primary adm-btn-block" onclick="ImperadorAdmin.tvRei()">${I('crown', 16)} Mostrar na TV</button>
      </div>
      ${naTvAgora(tv.kings, 'tv_rei', 'crown', 'drink')}
    </div>`;
  }
  // Mostra a foto da bebida escolhida e, em "Outra bebida", os campos para escrever
  function reiBebida() {
    const sel = document.getElementById('reiBebida');
    if (!sel) return;
    const item = (S().menuItems || []).find(i => i.id === sel.value);
    const foto = sel.value === 'royal' ? ROYAL_FOTO : item ? item.image || '' : reiFoto;
    const img = document.getElementById('reiPrev');
    img.hidden = !foto;
    if (foto) img.src = foto;
    document.getElementById('reiOutra').hidden = !!sel.value;
    const outro = val('reiTitulo') === 'outro';
    document.getElementById('reiTituloOutro').hidden = !outro;
  }
  async function reiEnviarFoto() {
    const files = await ImperadorHome.pickFiles(false);
    if (!files.length) return;
    A().showToast('⏳ Enviando a foto...');
    try { reiFoto = await ImperadorHome.uploadImageFile(files[0], true); reiBebida(); A().showToast('Foto pronta.', 'emerald'); }
    catch (e) { A().showToast('❌ ' + esc(e.message || 'Não foi possível enviar a foto.'), 'danger'); }
  }
  async function tvRei() {
    const name = val('reiNome').trim(), item = val('reiBebida');
    if (name.length < 2) { A().showToast('Informe o nome do cliente.', 'danger'); return; }
    if (!item && !val('reiNomeBebida').trim()) { A().showToast('Escreva o nome da bebida.', 'danger'); return; }
    const title = val('reiTitulo') === 'outro' ? val('reiTituloTxt').trim() : val('reiTitulo');
    if (title.length < 2) { A().showToast('Escreva o título que vai aparecer na TV.', 'danger'); return; }
    const ok = await act('tv_rei', { name, table: val('reiMesa'), title, item, drink: val('reiNomeBebida'), image: item ? '' : reiFoto,
      seconds: +val('reiMin'), pauseMusic: val('reiPausa') === '1', hours: +val('reiHoras'), message: val('reiMsg') }, { close: false });
    if (ok) { reiFoto = ''; reiBebida(); }
  }
  // Aniversariante na TV
  function tvBirthdayCard(tv) {
    return `<div class="adm-card adm-bday-card"><div class="adm-card-head"><h3>${I('gift', 18)} Aniversário na TV</h3></div>
      <p class="adm-muted-p">A TV mostra uma tela de festa com confete pelo tempo que você escolher e depois volta para as músicas. O nome fica na lateral da TV.</p>
      <div class="adm-form">
        <label class="adm-field"><span>Nome do(a) aniversariante</span><input id="bdName" maxlength="40" placeholder="Ex.: Juliana" onkeydown="if(event.key==='Enter'){event.preventDefault();ImperadorAdmin.tvBirthday()}" /></label>
        <div class="adm-form-row">
          <label class="adm-field"><span>Mesa (opcional)</span><input id="bdTable" maxlength="30" placeholder="Ex.: Mesa 7" /></label>
          ${tempoTela('bdMin', 30)}
        </div>
        <div class="adm-form-row">
          ${musicaTela('bdPausa')}
          <label class="adm-field"><span>Depois, nome na lateral por</span><select id="bdHours" class="adm-select">${[1, 2, 3, 4, 6].map(h => `<option value="${h}" ${h === 3 ? 'selected' : ''}>${h} hora${h > 1 ? 's' : ''}</option>`).join('')}</select></label>
        </div>
        <label class="adm-field"><span>Mensagem (opcional)</span><input id="bdMsg" maxlength="120" placeholder="Ex.: Muitas felicidades! Hoje a casa brinda com você." /></label>
        <button class="adm-btn adm-btn-primary adm-btn-block" onclick="ImperadorAdmin.tvBirthday()">${I('gift', 16)} Mostrar na TV</button>
      </div>
      ${naTvAgora(tv.birthdays, 'tv_aniversario', 'gift')}
    </div>`;
  }
  function tvConectar() {
    const codigo = val('tvCodigo').replace(/\D/g, '');
    if (codigo.length !== 4) { A().showToast('Digite os 4 números que estão na TV.', 'danger'); return; }
    act('tv_conectar', { codigo }, { close: false });
  }
  function tvBirthday() {
    const name = val('bdName').trim();
    if (name.length < 2) { A().showToast('Informe o nome do(a) aniversariante.', 'danger'); return; }
    act('tv_aniversario', { name, table: val('bdTable'), message: val('bdMsg'), seconds: +val('bdMin') || 30, pauseMusic: val('bdPausa') === '1', hours: +val('bdHours') || 3 }, { close: false });
  }
  function tvCall() {
    const name = val('tvName').trim();
    const place = (document.querySelector('input[name=tvPlace]:checked') || {}).value || 'Caixa';
    if (!name) { A().showToast('Informe quem deve ser chamado.', 'danger'); return; }
    act('tv_chamar', { name, place, message: val('tvMsg') }, { close: false });
  }

  function barChart(days) {
    const max = Math.max(1, ...days.map(d => d.total));
    const w = 640, h = 180, gap = 8, bw = (w - gap * (days.length - 1)) / days.length;
    return `<svg class="adm-chart" viewBox="0 0 ${w} ${h + 26}" role="img" aria-label="Vendas por dia">
      ${days.map((d, i) => {
        const bh = Math.max(2, d.total / max * h);
        const x = i * (bw + gap);
        return `<g><title>${d.label}: ${brl(d.total)}</title>
          <rect x="${x}" y="${h - bh}" width="${bw}" height="${bh}" rx="4" class="${i === days.length - 1 ? 'today' : ''}"/>
          <text x="${x + bw / 2}" y="${h + 18}" text-anchor="middle">${d.label}</text></g>`;
      }).join('')}
    </svg>`;
  }

  function topItems(orders) {
    const map = {};
    orders.forEach(o => (o.items || []).forEach(ln => {
      const k = ln.itemId || ln.name;
      map[k] = map[k] || { name: ln.name, qty: 0, total: 0 };
      map[k].qty += Number(ln.qty) || 0;
      map[k].total += (Number(ln.price) || 0) * (Number(ln.qty) || 0);
    }));
    return Object.values(map).sort((a, b) => b.total - a.total);
  }

  // --------------------------------------------------------------------------
  // MÓDULO: RECEBIMENTO (conferente)
  // --------------------------------------------------------------------------
  function receiptsTable(list, mode) {
    if (!list.length) return empty('truck', 'Nenhuma nota aqui', mode === 'pendente' ? 'Lance a nota quando a mercadoria chegar.' : '');
    return `<div class="adm-table-wrap"><table class="adm-table">
      <thead><tr><th>Nota</th><th>Fornecedor</th><th>Recebida</th><th class="r">Valor da nota</th><th>Conferência</th><th>Status</th><th>Lançada por</th><th></th></tr></thead>
      <tbody>${list.map(n => {
        const div = n.hasQtyDivergence || Math.abs(Number(n.valueDivergence) || 0) > 0.009;
        const mine = me() && n.createdBy === me().id;
        const editable = n.status === 'pendente' && (mine ? can('recebimento', 'use') : can('recebimento', 'edit'));
        return `<tr>
          <td><strong>NF ${esc(n.number)}</strong>${n.series ? `<small>Série ${esc(n.series)}</small>` : ''}</td>
          <td>${esc(n.supplier)}<small>${(n.items || []).length} item(ns)</small></td>
          <td>${fmtDay(n.receivedDate)}</td>
          <td class="r">${brl(n.noteValue)}</td>
          <td>${div ? `<span class="adm-pill warn">${I('alert', 13)} Divergência</span>` : `<span class="adm-pill ok">${I('check', 13)} Confere</span>`}</td>
          <td>${statusPill(n.status)}</td>
          <td>${esc(n.createdByName || '')}<small>${fmtDate(n.createdAt)}</small></td>
          <td class="r nowrap">
            <button class="adm-icon-btn" title="Ver" onclick="ImperadorAdmin.viewReceipt(${jsq(n.id)})">${I('eye', 16)}</button>
            ${editable ? `<button class="adm-icon-btn" title="Editar" onclick="ImperadorAdmin.openReceipt(${jsq(n.id)})">${I('edit', 16)}</button>
            <button class="adm-icon-btn danger" title="Excluir" onclick="ImperadorAdmin.deleteReceipt(${jsq(n.id)})">${I('trash', 16)}</button>` : ''}
          </td></tr>`;
      }).join('')}</tbody></table></div>`;
  }

  function mRecebimento() {
    const all = (S().erp || {}).receipts || [];
    const by = (s) => all.filter(n => s === 'todas' || n.status === s);
    return `
      <div class="adm-toolbar">
        ${tabs('recebimento', [['pendente', 'Aguardando aprovação', by('pendente').length], ['aprovada', 'Aprovadas'], ['rejeitada', 'Rejeitadas', by('rejeitada').length], ['todas', 'Todas']])}
        ${can('recebimento', 'use') ? `<button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.openReceipt()">${I('plus', 16)} Nova entrada</button>` : ''}
      </div>
      <div class="adm-card adm-card-flush">${receiptsTable(by(view.recebimento), view.recebimento)}</div>`;
  }

  let draft = null;
  function blankRow() { return { productId: '', name: '', noteQty: 1, receivedQty: 1, unitCost: 0, lot: '', expiry: '', newProduct: { category: 'Outros', unit: 'unidade', content: 1, contentUnit: 'un' } }; }

  function openReceipt(id, keepDraft) {
    const n = id ? ((S().erp || {}).receipts || []).find(x => x.id === id) : null;
    draft = keepDraft && draft ? draft : n ? JSON.parse(JSON.stringify(n)) : {
      supplier: '', supplierDoc: '', number: '', series: '', issueDate: today(), receivedDate: today(), noteValue: 0, notes: '', items: [blankRow()]
    };
    draft.items.forEach(it => { if (!it.newProduct) it.newProduct = blankRow().newProduct; });
    openModal({
      title: n ? `Editar entrada · NF ${esc(n.number)}` : 'Nova entrada de mercadoria', icon: 'truck', size: 'xl',
      subtitle: 'Anexe a foto ou o XML da nota para preencher sozinho. Depois confira item a item o que realmente chegou.',
      body: `
        ${noteReaderBox()}
        <div class="adm-form-grid g4">
          <label class="adm-field span2"><span>Fornecedor *</span><input value="${esc(draft.supplier)}" oninput="ImperadorAdmin.dSet('supplier',this.value)" placeholder="Razão social" /></label>
          <label class="adm-field"><span>CNPJ</span><input value="${esc(draft.supplierDoc)}" oninput="ImperadorAdmin.dSet('supplierDoc',this.value)" /></label>
          <label class="adm-field"><span>Número da nota *</span><input value="${esc(draft.number)}" oninput="ImperadorAdmin.dSet('number',this.value)" /></label>
          <label class="adm-field"><span>Série</span><input value="${esc(draft.series)}" oninput="ImperadorAdmin.dSet('series',this.value)" /></label>
          <label class="adm-field"><span>Emissão</span><input type="date" value="${esc(draft.issueDate)}" oninput="ImperadorAdmin.dSet('issueDate',this.value)" /></label>
          <label class="adm-field"><span>Recebimento</span><input type="date" value="${esc(draft.receivedDate)}" oninput="ImperadorAdmin.dSet('receivedDate',this.value)" /></label>
          <label class="adm-field"><span>Valor total da nota (R$) *</span><input type="number" step="0.01" min="0" value="${esc(draft.noteValue)}" oninput="ImperadorAdmin.dSet('noteValue',this.value,true)" /></label>
        </div>
        ${pos().some(x => x.status === 'enviado' || x.status === 'rascunho') ? `<label class="adm-field"><span>Pedido de compra (opcional)</span>
          <select onchange="ImperadorAdmin.receiptFromPO(this.value)"><option value="">— Nota sem pedido de compra —</option>
            ${pos().filter(x => x.status === 'enviado' || x.status === 'rascunho').map(x => `<option value="${esc(x.id)}" ${draft.purchaseOrderId === x.id ? 'selected' : ''}>${esc(x.number)} · ${esc(x.supplier)} · ${brl(x.total)}</option>`).join('')}
          </select><small>Preenche fornecedor e itens. Ao aprovar a nota, o pedido fica como recebido.</small></label>` : ''}
        <div class="adm-section-title"><h4>Itens da nota</h4><button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.rowAdd()">${I('plus', 15)} Adicionar item</button></div>
        <div id="rcRows">${receiptRows()}</div>
        <div class="adm-summary" id="rcSummary">${receiptSummary()}</div>
        <label class="adm-field"><span>Observações da conferência</span><textarea rows="2" oninput="ImperadorAdmin.dSet('notes',this.value)" placeholder="Ex.: 1 caixa amassada, faltou 1 unidade...">${esc(draft.notes)}</textarea></label>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
               <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.saveReceipt()">${I('send', 16)} ${n ? 'Salvar alterações' : 'Enviar para aprovação'}</button>`
    });
  }

  function receiptRows() {
    const prods = products();
    return `<div class="adm-table-wrap"><table class="adm-table adm-table-edit">
      <thead><tr><th style="min-width:230px">Produto</th><th class="r">Qtd. na nota</th><th class="r">Qtd. conferida</th><th class="r">Custo unit. (R$)</th><th class="r">Total</th><th>Lote</th><th>Validade</th><th></th></tr></thead>
      <tbody>${draft.items.map((it, i) => {
        const isNew = !it.productId;
        const p = prods.find(x => x.id === it.productId);
        const pendente = it.manual && !it.productId && !String(it.name || '').trim();
        return `<tr class="${pendente ? 'row-manual' : Number(it.noteQty) !== Number(it.receivedQty) ? 'row-warn' : ''}" id="rcRow${i}">
          <td>
            <select onchange="ImperadorAdmin.rowProduct(${i}, this.value)">
              <option value="">${it.manual ? '— Escolha o produto ou digite o nome —' : '— Produto novo —'}</option>
              ${prods.map(x => `<option value="${esc(x.id)}" ${x.id === it.productId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
            </select>
            ${isNew ? `<div class="adm-newprod">
              <input placeholder="Nome do produto novo" value="${esc(it.name)}" oninput="ImperadorAdmin.rowSet(${i},'name',this.value)" />
              <div class="adm-newprod-line">
                <input placeholder="Embalagem (garrafa, lata, kg)" value="${esc(it.newProduct.unit)}" oninput="ImperadorAdmin.rowNP(${i},'unit',this.value)" />
                <input type="number" min="1" title="Conteúdo por embalagem" value="${esc(it.newProduct.content)}" oninput="ImperadorAdmin.rowNP(${i},'content',this.value)" />
                <select onchange="ImperadorAdmin.rowNP(${i},'contentUnit',this.value)">${['un', 'ml', 'g'].map(u => `<option ${it.newProduct.contentUnit === u ? 'selected' : ''}>${u}</option>`).join('')}</select>
                <input placeholder="Categoria" value="${esc(it.newProduct.category)}" oninput="ImperadorAdmin.rowNP(${i},'category',this.value)" />
              </div></div>` : `<small>${esc(p ? `${p.unit} · último custo ${brl(p.lastCost)}` : '')}</small>`}
            ${it.noteText ? `<small class="adm-notetext" title="Como está escrito na nota">${I('receipt', 12)} Na nota: ${esc(it.noteText)}</small>` : ''}
          </td>
          <td class="r"><input type="number" min="0" step="any" value="${esc(it.noteQty)}" oninput="ImperadorAdmin.rowSet(${i},'noteQty',this.value,true)" /></td>
          <td class="r"><input type="number" min="0" step="any" value="${esc(it.receivedQty)}" oninput="ImperadorAdmin.rowSet(${i},'receivedQty',this.value,true)" /></td>
          <td class="r"><input type="number" min="0" step="0.01" value="${esc(it.unitCost)}" oninput="ImperadorAdmin.rowSet(${i},'unitCost',this.value,true)" /></td>
          <td class="r" id="rcTot${i}">${brl((Number(it.noteQty) || 0) * (Number(it.unitCost) || 0))}</td>
          <td><input value="${esc(it.lot)}" oninput="ImperadorAdmin.rowSet(${i},'lot',this.value)" style="width:90px" /></td>
          <td><input type="date" value="${esc(it.expiry)}" oninput="ImperadorAdmin.rowSet(${i},'expiry',this.value)" /></td>
          <td><button class="adm-icon-btn danger" onclick="ImperadorAdmin.rowDel(${i})" ${draft.items.length < 2 ? 'disabled' : ''}>${I('trash', 16)}</button></td>
        </tr>`;
      }).join('')}</tbody></table></div>`;
  }

  function receiptSummary() {
    const sumItems = draft.items.reduce((s, it) => s + (Number(it.noteQty) || 0) * (Number(it.unitCost) || 0), 0);
    const diff = (Number(draft.noteValue) || 0) - sumItems;
    const qtyDiv = draft.items.filter(it => Number(it.noteQty) !== Number(it.receivedQty)).length;
    return `
      <div><small>Soma dos itens</small><strong>${brl(sumItems)}</strong></div>
      <div><small>Valor da nota</small><strong>${brl(draft.noteValue)}</strong></div>
      <div class="${Math.abs(diff) > 0.009 ? 'bad' : 'ok'}"><small>Diferença de valor</small><strong>${brl(diff)}</strong></div>
      <div class="${qtyDiv ? 'bad' : 'ok'}"><small>Itens com divergência</small><strong>${qtyDiv}</strong></div>`;
  }

  function dSet(k, v, numeric) {
    draft[k] = numeric ? Number(v) : v;
    if (numeric) { const s = document.getElementById('rcSummary'); if (s) s.innerHTML = receiptSummary(); }
  }
  function rowSet(i, k, v, numeric) {
    draft.items[i][k] = numeric ? Number(v) : v;
    if (k === 'name') document.getElementById('rcRow' + i)?.classList.toggle('row-manual', !!draft.items[i].manual && !String(v).trim() && !draft.items[i].productId);
    if (numeric) {
      const it = draft.items[i];
      const t = document.getElementById('rcTot' + i);
      if (t) t.textContent = brl((Number(it.noteQty) || 0) * (Number(it.unitCost) || 0));
      document.getElementById('rcRow' + i)?.classList.toggle('row-warn', Number(it.noteQty) !== Number(it.receivedQty));
      const s = document.getElementById('rcSummary'); if (s) s.innerHTML = receiptSummary();
    }
  }
  function rowNP(i, k, v) { draft.items[i].newProduct[k] = k === 'content' ? Number(v) : v; }
  function rowProduct(i, pid) {
    const it = draft.items[i];
    it.productId = pid;
    const p = products().find(x => x.id === pid);
    if (p) { it.name = p.name; if (!Number(it.unitCost)) it.unitCost = Number(p.lastCost) || 0; }
    document.getElementById('rcRows').innerHTML = receiptRows();
    document.getElementById('rcSummary').innerHTML = receiptSummary();
  }
  function rowAdd() { draft.items.push(blankRow()); document.getElementById('rcRows').innerHTML = receiptRows(); }
  function rowDel(i) { draft.items.splice(i, 1); document.getElementById('rcRows').innerHTML = receiptRows(); document.getElementById('rcSummary').innerHTML = receiptSummary(); }
  async function saveReceipt() {
    const vazias = draft.items.filter(it => !it.productId && !String(it.name || '').trim());
    if (vazias.some(it => it.manual)) {
      const n = vazias.filter(it => it.manual).length;
      if (!await ImperadorUI.ask(`${n} linha(s) da nota ainda estão para preencher à mão. Elas não serão salvas se ficarem em branco. Salvar assim mesmo?`, { ok: 'Salvar sem elas', cancel: 'Voltar e preencher', danger: false })) {
        const i = draft.items.findIndex(it => it.manual && !it.productId && !String(it.name || '').trim());
        const row = document.getElementById('rcRow' + i);
        if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    }
    const envio = Object.assign({}, draft);
    delete envio.readWarnings; delete envio.pastedText;
    act('nota_salvar', envio);
  }

  // ---- Leitura automática da nota: foto/PDF (leitor local no servidor) ou XML da NF-e
  let noteReading = false;
  let noteTextOpen = false;
  function noteReaderBox() {
    const a = draft.attachment;
    const avisos = draft.readWarnings || [];
    const manuais = (draft.items || []).filter(it => it.manual && !it.productId && !String(it.name || '').trim()).length;
    return `<div class="adm-nf-reader ${noteReading ? 'busy' : ''}" id="nfReader">
      <div class="adm-nf-reader-txt">${I(noteReading ? 'refresh' : 'camera', 22)}<div>
        <strong>${noteReading ? 'Lendo a nota…' : a ? 'Nota anexada' : 'Preencher com a nota fiscal'}</strong>
        <small>${noteReading ? 'Isso leva alguns segundos. Não feche esta janela.'
          : draft.readBy ? `Itens, quantidades, valores e data preenchidos ${draft.readBy === 'xml' ? 'pelo XML' : draft.readBy === 'texto' ? 'pelo texto' : 'pela leitura da foto'}. <b>Confira antes de enviar.</b>`
          : 'Tire uma foto da nota (ou do cupom), envie o PDF ou o XML da NF-e. Produtos, quantidades, litros/garrafas, valor unitário e data entram sozinhos.'}</small></div></div>
      ${noteReading ? '' : `<div class="adm-nf-reader-btns">
        <label class="adm-btn adm-btn-primary">${I('camera', 16)} Foto ou PDF<input type="file" accept="image/*,application/pdf" capture="environment" hidden onchange="ImperadorAdmin.readNote(this.files[0]); this.value=''" /></label>
        <label class="adm-btn adm-btn-ghost">${I('upload', 16)} XML da NF-e<input type="file" accept=".xml,text/xml,application/xml" hidden onchange="ImperadorAdmin.readNote(this.files[0]); this.value=''" /></label>
        <button class="adm-btn adm-btn-ghost ${noteTextOpen ? 'active' : ''}" onclick="ImperadorAdmin.noteTextToggle()">${I('note', 16)} Colar texto</button>
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.noteManual()">${I('edit', 16)} Digitar à mão</button>
        ${a ? `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.openNoteFile(${jsq(a)})">${I('eye', 16)} Ver nota</button>` : ''}
      </div>`}
      ${noteTextOpen && !noteReading ? `<div class="adm-nf-text">
        <textarea id="nfText" rows="7" placeholder="Cole aqui o texto da nota (do e-mail, WhatsApp, site da SEFAZ) ou digite um item por linha. Exemplos:
Fornecedor: Distribuidora Boa Vista
3 cx Heineken 24x330ml 143,76
Corona 24x600ml 3 un x 235,00 = 705,00
2 fardos coca cola 200ml fd12 22,68 cada">${esc(draft.pastedText || '')}</textarea>
        <div class="adm-nf-text-foot"><small>Um item por linha: quantidade, produto e preço, em qualquer ordem. O que não der para entender vira linha para preencher à mão.</small>
          <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.readNoteText()">${I('sparkles', 16)} Organizar itens</button></div>
      </div>` : ''}
      ${!noteReading && (avisos.length || manuais) ? `<ul class="adm-nf-warn">${manuais ? `<li><b>${manuais} linha(s) para preencher à mão</b> (marcadas em amarelo abaixo): escolha o produto ou digite o nome, a quantidade e o custo.</li>` : ''}${avisos.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    </div>`;
  }
  function fileToDataUrl(file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  }
  async function shrinkImage(file) {
    // Foto de celular é grande: reduz para no máx. 2400px mantendo a leitura nítida
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const k = Math.min(1, 2400 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.86);
    } finally { URL.revokeObjectURL(url); }
  }
  async function readNote(file) {
    if (!file || noteReading) return;
    const isXml = /\.xml$/i.test(file.name) || /xml/.test(file.type);
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    let body;
    try {
      if (isXml) body = { kind: 'xml', text: await file.text() };
      else if (isPdf) body = { kind: 'file', dataUrl: (await fileToDataUrl(file)).replace(/^data:[^;]*;/, 'data:application/pdf;') };
      else body = { kind: 'file', dataUrl: await shrinkImage(file) };
    } catch (e) { A().showToast('Não consegui abrir esse arquivo.', 'danger'); return; }
    await readNotePayload(body);
  }
  async function readNotePayload(body) {
    if (noteReading) return;
    noteReading = true; refreshReader();
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 120000);
      let r;
      try {
        r = await fetch('/api/nota/ler', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
      } catch (err) {
        throw new Error(err && err.name === 'AbortError' ? 'A leitura passou de 2 minutos e foi cancelada. Tente uma foto mais próxima da nota ou preencha à mão.' : 'Sem conexão com o servidor. Tente de novo.');
      } finally { clearTimeout(timer); }
      const d = await r.json().catch(() => ({ ok: false, error: r.status === 502 || r.status === 504 ? 'O servidor demorou demais para ler a nota. Tente de novo em instantes.' : 'Não foi possível ler a nota.' }));
      if (!d.ok) throw new Error(d.error || 'Não foi possível ler a nota.');
      const nf = d.note;
      ['supplier', 'supplierDoc', 'number', 'series', 'issueDate'].forEach(k => { if (nf[k]) draft[k] = nf[k]; });
      if (nf.noteValue) draft.noteValue = nf.noteValue;
      if (nf.items && nf.items.length) draft.items = nf.items.map(it => Object.assign(blankRow(), it));
      draft.attachment = d.attachment || draft.attachment || '';
      draft.readBy = nf.source;
      draft.readWarnings = (nf.warnings || []).filter(w => !/ficaram para preencher|sem descri/.test(w));
      noteReading = false;
      if (nf.source === 'texto') noteTextOpen = false;
      openReceipt(draft.id || null, true);
      const manuais = draft.items.filter(it => it.manual).length;
      const lidos = draft.items.length - manuais;
      const novos = draft.items.filter(it => !it.productId && !it.manual).length;
      A().showToast(`${I('check', 15)} ${lidos} item(ns) lidos${novos ? ` · ${novos} produto(s) novo(s)` : ''}${manuais ? ` · ${manuais} para preencher à mão` : ''}. Confira e envie.`, manuais ? 'gold' : 'emerald');
    } catch (e) {
      noteReading = false; refreshReader();
      A().showToast(esc(e.message), 'danger');
    }
  }
  async function readNoteText() {
    const el = document.getElementById('nfText');
    const text = el ? el.value : '';
    if (!text.trim()) { A().showToast('Cole ou digite o texto da nota.', 'danger'); return; }
    draft.pastedText = text;
    await readNotePayload({ kind: 'text', text });
  }
  function noteTextToggle() { noteTextOpen = !noteTextOpen; refreshReader(); if (noteTextOpen) setTimeout(() => { const t = document.getElementById('nfText'); if (t) t.focus(); }, 30); }
  function noteManual() {
    const vazio = draft.items.length === 1 && !draft.items[0].productId && !String(draft.items[0].name || '').trim();
    if (!vazio) draft.items.push(blankRow());
    document.getElementById('rcRows').innerHTML = receiptRows();
    const i = draft.items.length - 1;
    const row = document.getElementById('rcRow' + i);
    if (row) { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); const inp = row.querySelector('select'); if (inp) inp.focus(); }
  }
  function refreshReader() { const el = document.getElementById('nfReader'); if (el) el.outerHTML = noteReaderBox(); }
  async function openNoteFile(url) {
    const w = window.open('', '_blank');
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error();
      const blob = await r.blob();
      const u = URL.createObjectURL(blob);
      if (w) w.location = u; else window.open(u, '_blank');
    } catch (e) { if (w) w.close(); A().showToast('Não foi possível abrir a nota anexada.', 'danger'); }
  }
  function receiptFromPO(id) {
    draft.purchaseOrderId = id;
    const pc = pos().find(x => x.id === id);
    if (!pc) return;
    draft.supplier = pc.supplier;
    draft.items = pc.items.map(i => Object.assign(blankRow(), { productId: i.productId, name: i.name, noteQty: i.qty, receivedQty: i.qty, unitCost: i.unitCost }));
    draft.noteValue = pc.total;
    const box = document.querySelector('.gm-body');
    const supInput = box && box.querySelector('input');
    if (supInput) supInput.value = pc.supplier;
    const noteInput = [...box.querySelectorAll('input[type=number]')][0];
    if (noteInput) noteInput.value = pc.total;
    document.getElementById('rcRows').innerHTML = receiptRows();
    document.getElementById('rcSummary').innerHTML = receiptSummary();
  }
  async function deleteReceipt(id) { if (await ImperadorUI.ask('Excluir esta nota pendente?')) act('nota_excluir', { id }); }

  function receiptDetail(n, withCompare) {
    const pm = productMap();
    return `
      <div class="adm-detail-grid">
        <div><small>Fornecedor</small><strong>${esc(n.supplier)}</strong>${n.supplierDoc ? `<small>${esc(n.supplierDoc)}</small>` : ''}</div>
        <div><small>Nota</small><strong>NF ${esc(n.number)}${n.series ? ' / ' + esc(n.series) : ''}</strong><small>Emissão ${fmtDay(n.issueDate)}</small></div>
        <div><small>Recebida em</small><strong>${fmtDay(n.receivedDate)}</strong><small>por ${esc(n.createdByName || '')}</small></div>
        <div><small>Status</small>${statusPill(n.status)}${n.reviewedByName ? `<small>por ${esc(n.reviewedByName)} em ${fmtDate(n.reviewedAt)}</small>` : ''}</div>
      </div>
      ${n.attachment ? `<div class="adm-note">${I('receipt', 16)} <span style="flex:1">Nota fiscal anexada${n.readBy === 'xml' ? ' (XML)' : n.readBy === 'ia' ? ' (itens lidos da foto: confira com a nota)' : ''}.</span>
        <button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.openNoteFile(${jsq(n.attachment)})">${I('eye', 14)} Ver nota</button></div>` : ''}
      <div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>Produto</th><th class="r">Na nota</th><th class="r">Conferido</th><th class="r">Custo unit.</th>${withCompare ? '<th class="r">Variação vs. último</th>' : ''}<th class="r">Total</th><th>Lote / validade</th></tr></thead>
        <tbody>${(n.items || []).map(it => {
          const p = pm[it.productId];
          const varP = p && Number(p.lastCost) ? ((Number(it.unitCost) - Number(p.lastCost)) / Number(p.lastCost)) * 100 : null;
          return `<tr class="${it.divergent ? 'row-warn' : ''}">
            <td><strong>${esc(it.name)}</strong>${!it.productId ? '<small class="info">Produto novo — será cadastrado na aprovação</small>' : ''}${it.noteText ? `<small class="adm-notetext">Na nota: ${esc(it.noteText)}</small>` : ''}</td>
            <td class="r">${qtyFmt(it.noteQty)}</td>
            <td class="r ${it.divergent ? 'bad' : ''}">${qtyFmt(it.receivedQty)}${it.divergent ? ` (${qtyFmt(it.receivedQty - it.noteQty)})` : ''}</td>
            <td class="r">${brl(it.unitCost)}</td>
            ${withCompare ? `<td class="r ${varP > 5 ? 'bad' : varP < -5 ? 'ok' : ''}">${varP == null ? '—' : (varP > 0 ? '+' : '') + pct(varP)}</td>` : ''}
            <td class="r">${brl(it.total)}</td>
            <td>${esc(it.lot || '—')}${it.expiry ? `<small>val. ${fmtDay(it.expiry)}</small>` : ''}</td></tr>`;
        }).join('')}</tbody></table></div>
      <div class="adm-summary">
        <div><small>Soma dos itens</small><strong>${brl(n.itemsTotal)}</strong></div>
        <div><small>Valor da nota</small><strong>${brl(n.noteValue)}</strong></div>
        <div class="${Math.abs(n.valueDivergence) > 0.009 ? 'bad' : 'ok'}"><small>Diferença</small><strong>${brl(n.valueDivergence)}</strong></div>
        <div class="${n.hasQtyDivergence ? 'bad' : 'ok'}"><small>Quantidades</small><strong>${n.hasQtyDivergence ? 'Com divergência' : 'Conferem'}</strong></div>
      </div>
      ${n.notes ? `<div class="adm-note">${I('note', 16)} ${esc(n.notes)}</div>` : ''}
      ${n.reviewNote ? `<div class="adm-note">${I('info', 16)} Análise: ${esc(n.reviewNote)}</div>` : ''}`;
  }

  function viewReceipt(id) {
    const n = ((S().erp || {}).receipts || []).find(x => x.id === id);
    if (!n) return;
    openModal({ title: `Nota fiscal ${esc(n.number)}`, subtitle: esc(n.supplier), icon: 'receipt', size: 'xl', body: receiptDetail(n, false),
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Fechar</button>` });
  }

  // --------------------------------------------------------------------------
  // MÓDULO: APROVAÇÕES
  // --------------------------------------------------------------------------
  function mAprovacoes() {
    const all = (S().erp || {}).receipts || [];
    const pend = all.filter(n => n.status === 'pendente');
    const done = all.filter(n => n.status !== 'pendente').slice(0, 30);
    return `
      ${tabs('aprovacoes', [['pendente', 'Aguardando', pend.length], ['historico', 'Histórico']])}
      ${view.aprovacoes === 'pendente' ? (pend.length ? `<div class="adm-cards">${pend.map(n => {
        const div = n.hasQtyDivergence || Math.abs(n.valueDivergence) > 0.009;
        return `<div class="adm-card adm-approval ${div ? 'has-div' : ''}">
          <div class="adm-approval-top"><div><strong>NF ${esc(n.number)}</strong><small>${esc(n.supplier)}</small></div><strong class="adm-approval-value">${brl(n.noteValue)}</strong></div>
          <div class="adm-approval-meta"><span>${I('box', 14)} ${(n.items || []).length} item(ns)</span><span>${I('user', 14)} ${esc(n.createdByName)}</span><span>${I('calendar', 14)} ${fmtDay(n.receivedDate)}</span></div>
          ${div ? `<div class="adm-pill warn">${I('alert', 13)} ${n.hasQtyDivergence ? 'Quantidade divergente' : ''}${n.hasQtyDivergence && Math.abs(n.valueDivergence) > 0.009 ? ' · ' : ''}${Math.abs(n.valueDivergence) > 0.009 ? 'Valor diferente da soma' : ''}</div>` : `<div class="adm-pill ok">${I('check', 13)} Conferência sem divergências</div>`}
          <button class="adm-btn adm-btn-primary adm-btn-block" onclick="ImperadorAdmin.reviewReceipt(${jsq(n.id)})">${I('clipboard-check', 16)} Analisar</button>
        </div>`;
      }).join('')}</div>` : empty('check-circle', 'Nenhuma nota aguardando', 'Tudo aprovado por aqui.'))
        : `<div class="adm-card adm-card-flush">${receiptsTable(done, 'historico')}</div>`}`;
  }

  function reviewReceipt(id) {
    const n = ((S().erp || {}).receipts || []).find(x => x.id === id);
    if (!n) return;
    openModal({
      title: `Aprovar entrada · NF ${esc(n.number)}`, subtitle: `${esc(n.supplier)} — os itens conferidos entram no depósito e atualizam o custo médio.`, icon: 'clipboard-check', size: 'xl',
      body: receiptDetail(n, true) + `<label class="adm-field"><span>Observação (obrigatória para rejeitar)</span><textarea id="rvNote" rows="2"></textarea></label>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Fechar</button>
               <button class="adm-btn adm-btn-danger" onclick="ImperadorAdmin.act('nota_analisar',{id:${jsq(n.id)},decision:'rejeitar',note:document.getElementById('rvNote').value})">${I('x-circle', 16)} Rejeitar</button>
               <button class="adm-btn adm-btn-ok" onclick="ImperadorAdmin.act('nota_analisar',{id:${jsq(n.id)},decision:'aprovar',note:document.getElementById('rvNote').value})">${I('check-circle', 16)} Aprovar e lançar no estoque</button>`
    });
  }

  // --------------------------------------------------------------------------
  // MÓDULO: ESTOQUE
  // --------------------------------------------------------------------------
  function usoLabel(p) {
    const uso = Number((p.stock || {}).uso) || 0;
    if (!uso) return '<span class="muted">—</span>';
    const units = uso / (Number(p.content) || 1);
    return `${qtyFmt(uso)} ${esc(p.contentUnit)}${Number(p.content) > 1 ? `<small>≈ ${qtyFmt(units)} ${esc(p.unit)}</small>` : ''}`;
  }

  function mEstoque() {
    const prods = products();
    const cats = [...new Set(prods.map(p => p.category || 'Outros'))].sort();
    const q = view.estoqueQ.toLowerCase();
    const list = prods.filter(p => (!q || p.name.toLowerCase().includes(q)) && (!view.estoqueCat || p.category === view.estoqueCat));
    const value = prods.reduce((s, p) => s + totalUnits(p) * (Number(p.avgCost) || 0), 0);
    const low = prods.filter(p => totalUnits(p) <= (Number(p.minStock) || 0) && p.active !== false).length;
    const sumLoc = (loc) => prods.reduce((s, p) => s + ((Number((p.stock || {})[loc]) || 0) * (loc === 'uso' ? (Number(p.avgCost) || 0) / (Number(p.content) || 1) : (Number(p.avgCost) || 0))), 0);
    const head = `
      <div class="adm-kpis">
        ${kpi('Valor total em estoque', brl(value), `${prods.length} produtos`, 'box')}
        ${kpi('No depósito', brl(sumLoc('deposito')), 'Fechado, aguardando uso', 'building')}
        ${kpi('No bar (venda)', brl(sumLoc('bar')), 'Unidades fechadas para vender', 'bottle')}
        ${kpi('No bar (uso)', brl(sumLoc('uso')), 'Abertos para drinks e porções', 'cocktail')}
        ${kpi('Abaixo do mínimo', low, '', 'alert', low ? 'tone-bad' : 'tone-ok')}
      </div>`;
    const soldIds = new Set((S().menuItems || []).filter(i => i.available !== false).flatMap(i => (i.composition || []).map(c => c.productId)));
    const needCount = restockList().filter(r => r.need > 0).length;
    const openPOs = pos().filter(x => x.status === 'rascunho' || x.status === 'enviado').length;
    const invOpen = ((S().erp || {}).inventories || []).some(x => x.status === 'aberto');
    const lowCount = prods.filter(p => p.active !== false && Number(p.minStock) > 0 && totalUnits(p) <= Number(p.minStock)).length;
    const estTabs = [['posicao', 'Posição do estoque'], ['seguranca', 'Estoque de segurança', lowCount], ['reposicao', 'Reposição', needCount], ['compras', 'Pedidos de compra', openPOs], ['inventario', invOpen ? 'Inventário (em andamento)' : 'Inventário'], ['movimentos', 'Movimentações']];
    if (view.estoque === 'inventario') return head + tabs('estoque', estTabs) + inventoryView();
    if (view.estoque === 'movimentos') return head + tabs('estoque', estTabs) + movementsTable();
    if (view.estoque === 'reposicao') return head + tabs('estoque', estTabs) + restockTable();
    if (view.estoque === 'seguranca') return head + tabs('estoque', estTabs) + safetyView();
    if (view.estoque === 'compras') return head + tabs('estoque', estTabs) + poTable();
    return head + `
      <div class="adm-toolbar">
        ${tabs('estoque', estTabs)}
        <div class="adm-toolbar-right">
          <div class="adm-search">${I('search', 16)}<input placeholder="Buscar produto" value="${esc(view.estoqueQ)}" onchange="ImperadorAdmin.setView('estoqueQ', this.value)" /></div>
          <select class="adm-select" onchange="ImperadorAdmin.setView('estoqueCat', this.value)"><option value="">Todas as categorias</option>${cats.map(c => `<option ${c === view.estoqueCat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
          ${can('estoque', 'edit') ? `<button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.openProduct()">${I('plus', 16)} Novo produto</button>` : ''}
        </div>
      </div>
      <div class="adm-card adm-card-flush">${list.length ? `<div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>Produto</th><th class="r">Depósito</th><th class="r">Bar (venda)</th><th class="r">Bar (uso)</th><th class="r">Total</th><th class="r">Custo médio</th><th class="r">Valor</th><th></th></tr></thead>
        <tbody>${list.map(p => {
          const st = p.stock || {};
          const tot = totalUnits(p);
          const isLow = tot <= (Number(p.minStock) || 0);
          return `<tr class="${p.active === false ? 'row-off' : ''}">
            <td><strong>${esc(p.name)}</strong>${soldIds.has(p.id) ? ' <span class="adm-pill info" title="Usado em itens do cardápio">No cardápio</span>' : ' <span class="adm-pill" title="Nenhum item do cardápio usa este produto">Fora do cardápio</span>'}<small>${esc(p.category || '')} · ${esc(p.unit)}${Number(p.content) > 1 ? ` de ${qtyFmt(p.content)} ${esc(p.contentUnit)}` : ''}</small></td>
            <td class="r">${qtyFmt(st.deposito)}</td>
            <td class="r">${qtyFmt(st.bar)}</td>
            <td class="r">${usoLabel(p)}</td>
            <td class="r ${isLow ? 'bad' : ''}"><strong>${qtyFmt(tot)}</strong>${isLow ? `<small>mín. ${qtyFmt(p.minStock)}</small>` : ''}</td>
            <td class="r">${brl(p.avgCost)}</td>
            <td class="r">${brl(tot * (Number(p.avgCost) || 0))}</td>
            <td class="r nowrap">
              ${can('estoque', 'use') ? `<button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.openTransfer(${jsq(p.id)})">${I('transfer', 15)} Transferir</button>` : ''}
              ${can('produtos', 'edit') && !soldIds.has(p.id) ? `<button class="adm-icon-btn" title="Vender no cardápio" onclick="ImperadorAdmin.openSellItem(${jsq(p.id)})">${I('tag', 16)}</button>` : ''}
              ${can('estoque', 'edit') ? `<button class="adm-icon-btn" title="Ajuste / inventário" onclick="ImperadorAdmin.openAdjust(${jsq(p.id)})">${I('layers', 16)}</button>
              <button class="adm-icon-btn" title="Editar produto" onclick="ImperadorAdmin.openProduct(${jsq(p.id)})">${I('edit', 16)}</button>` : ''}
            </td></tr>`;
        }).join('')}</tbody></table></div>` : empty('box', 'Nenhum produto encontrado')}</div>`;
  }

  // Sugestão de compra: consumo médio dos últimos 7 dias + estoque mínimo
  const COVER_DAYS = 7;
  function restockList() {
    const movs = (S().erp || {}).movements || [];
    const lim = new Date(Date.now() - 7 * 864e5);
    const limKey = `${lim.getFullYear()}-${pad(lim.getMonth() + 1)}-${pad(lim.getDate())}`;
    const used = {};
    movs.forEach(m => {
      if (!(m.type === 'venda' || m.type === 'perda') || String(m.at).slice(0, 10) < limKey) return;
      const k = m.productId + (m.from === 'uso' ? ':c' : ':u');
      used[k] = (used[k] || 0) + Math.abs(Number(m.qty) || 0);
    });
    return products().filter(p => p.active !== false).map(p => {
      const content = Number(p.content) || 1;
      const daily = ((used[p.id + ':u'] || 0) + (used[p.id + ':c'] || 0) / content) / 7;
      const total = totalUnits(p);
      const min = Number(p.minStock) || 0;
      const cover = daily > 0 ? total / daily : null;
      const low = (min > 0 && total <= min) || (cover != null && cover < 3);
      const target = daily > 0 ? daily * COVER_DAYS + min : min * 2;
      const need = low ? Math.max(1, Math.ceil(target - total)) : 0;
      return { p, total, min, daily, cover, need, supplier: p.supplier || '' };
    }).sort((a, b) => (b.need > 0) - (a.need > 0) || (a.cover == null ? 1e9 : a.cover) - (b.cover == null ? 1e9 : b.cover));
  }

  // ---- Estoque de segurança: mínimo de cada produto, com sugestão pelo consumo real
  function safetyData() {
    const days = Number((S().erp || {}).safetyDays) || 3;
    const movs = (S().erp || {}).movements || [];
    const lim = new Date(Date.now() - 30 * 864e5);
    const limKey = `${lim.getFullYear()}-${pad(lim.getMonth() + 1)}-${pad(lim.getDate())}`;
    const firstDay = movs.reduce((m, x) => (x.type === 'venda' && String(x.at) < m ? String(x.at) : m), '9999');
    const span = Math.max(1, Math.min(30, Math.ceil((Date.now() - new Date(firstDay.slice(0, 10) + 'T00:00').getTime()) / 864e5) || 30));
    const used = {};
    movs.forEach(m => {
      if (!(m.type === 'venda' || m.type === 'perda') || String(m.at).slice(0, 10) < limKey) return;
      const k = m.productId + (m.from === 'uso' ? ':c' : ':u');
      used[k] = (used[k] || 0) + Math.abs(Number(m.qty) || 0);
    });
    const q = (view.estoqueQ || '').toLowerCase();
    const rows = products().filter(p => p.active !== false && (!q || String(p.name).toLowerCase().includes(q))).map(p => {
      const daily = ((used[p.id + ':u'] || 0) + (used[p.id + ':c'] || 0) / (Number(p.content) || 1)) / span;
      const total = totalUnits(p);
      const min = Number(p.minStock) || 0;
      const sug = daily > 0 ? Math.max(1, Math.ceil(daily * days)) : 0;
      const state = min <= 0 ? 'none' : total <= min ? 'low' : total <= min * 1.5 ? 'near' : 'ok';
      return { p, daily, total, min, sug, state, cover: daily > 0 ? total / daily : null };
    });
    const order = { low: 0, near: 1, none: 2, ok: 3 };
    rows.sort((a, b) => order[a.state] - order[b.state] || String(a.p.name).localeCompare(String(b.p.name)));
    return { days, rows };
  }
  function safetyView() {
    const { days, rows } = safetyData();
    const edit = can('estoque', 'edit');
    const n = (k) => rows.filter(r => r.state === k).length;
    const pill = { low: '<span class="adm-pill bad">Abaixo do mínimo</span>', near: '<span class="adm-pill warn">Perto do mínimo</span>', none: '<span class="adm-pill">Sem mínimo</span>', ok: '<span class="adm-pill ok">Ok</span>' };
    const qf = (v) => (Math.round(v * 10) / 10).toLocaleString('pt-BR');
    const withSug = rows.filter(r => r.sug > 0 && r.sug !== r.min);
    return `
      <div class="adm-note">${I('info', 16)} <span><strong>Estoque de segurança</strong> é a quantidade mínima que nunca pode faltar. Quando o total (depósito + bar) chega nele, o produto aparece em <strong>Reposição</strong> e no alerta do painel.
        A <strong>sugestão</strong> usa o consumo real dos últimos 30 dias × os dias de segurança.</span></div>
      <div class="adm-toolbar">
        <div class="adm-safety-sum"><span class="bad">${n('low')} abaixo</span><span class="warn">${n('near')} perto</span><span>${n('none')} sem mínimo</span></div>
        <div class="adm-toolbar-right">
          <div class="adm-search">${I('search', 16)}<input placeholder="Buscar produto" value="${esc(view.estoqueQ)}" onchange="ImperadorAdmin.setView('estoqueQ', this.value)" /></div>
          ${edit ? `<label class="adm-safety-days" title="Quantos dias de consumo o estoque mínimo deve cobrir (tempo até o fornecedor entregar + folga)">Dias de segurança
            <input type="number" min="1" max="60" value="${days}" onchange="ImperadorAdmin.act('estoque_seguranca',{safetyDays:+this.value},{close:false})" /></label>
            <button class="adm-btn adm-btn-primary" ${withSug.length ? '' : 'disabled'} onclick="ImperadorAdmin.safetyApplyAll()">${I('check', 16)} Usar sugestões (${withSug.length})</button>` : ''}
        </div>
      </div>
      <div class="adm-card adm-card-flush">${rows.length ? `<div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>Produto</th><th class="r">Estoque agora</th><th class="r">Consumo/dia</th><th class="r">Dura</th><th class="r">Mínimo (segurança)</th><th class="r">Sugestão</th><th>Situação</th></tr></thead>
        <tbody>${rows.map(r => `<tr class="${r.state === 'low' ? 'row-warn' : ''}">
          <td><strong>${esc(r.p.name)}</strong><small>${esc(r.p.category || '')} · ${esc(r.p.unit || 'un')}</small></td>
          <td class="r">${qf(r.total)}</td>
          <td class="r">${r.daily > 0 ? qf(r.daily) : '<span class="muted">—</span>'}</td>
          <td class="r">${r.cover == null ? '<span class="muted">—</span>' : r.cover < 1 ? '<b class="bad">&lt; 1 dia</b>' : qf(r.cover) + ' dias'}</td>
          <td class="r">${edit ? `<input class="adm-safety-in" type="number" min="0" step="any" value="${r.min || ''}" placeholder="0"
              onkeydown="if(event.key==='Enter')this.blur()" onchange="ImperadorAdmin.act('estoque_seguranca',{items:[{id:${jsq(r.p.id)},minStock:+this.value||0}]},{close:false})" />` : qf(r.min)}</td>
          <td class="r">${r.sug ? `${edit && r.sug !== r.min ? `<button class="adm-btn adm-btn-ghost adm-btn-sm" title="Usar a sugestão" onclick="ImperadorAdmin.act('estoque_seguranca',{items:[{id:${jsq(r.p.id)},minStock:${r.sug}}]},{close:false})">${qf(r.sug)} ${I('check', 13)}</button>` : qf(r.sug)}` : '<span class="muted" title="Sem vendas registradas nos últimos 30 dias">—</span>'}</td>
          <td>${pill[r.state]}</td></tr>`).join('')}</tbody></table></div>`
        : `<div class="adm-empty">${I('box', 30)}<p>Nenhum produto ativo.</p></div>`}</div>`;
  }
  async function safetyApplyAll() {
    const { days, rows } = safetyData();
    const items = rows.filter(r => r.sug > 0 && r.sug !== r.min).map(r => ({ id: r.p.id, minStock: r.sug }));
    if (!items.length) return;
    if (!(await ImperadorUI.ask(`Trocar o mínimo de ${items.length} produto(s) pela sugestão (${days} dias de consumo)?`))) return;
    act('estoque_seguranca', { items }, { close: false });
  }

  let restockSel = new Set();
  function restockTable() {
    const list = restockList();
    const show = view.reposicaoTodos ? list : list.filter(r => r.need > 0);
    const edit = can('estoque', 'edit');
    const groups = {};
    list.filter(r => r.need > 0).forEach(r => { const k = r.supplier || 'Sem fornecedor'; (groups[k] = groups[k] || []).push(r); });
    return `
      <div class="adm-note">${I('info', 16)} <span>A sugestão considera o <strong>consumo médio dos últimos 7 dias</strong> (vendas e perdas) para cobrir <strong>${COVER_DAYS} dias</strong>, mais o estoque mínimo. Ajuste as quantidades no pedido antes de enviar.</span></div>
      ${edit && Object.keys(groups).length ? `<div class="adm-supplier-btns">${Object.entries(groups).map(([sup, rs]) => `
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.poFromSupplier(${jsq(sup)})">${I('truck', 16)} Pedido para <strong>${esc(sup)}</strong> <span class="adm-badge warn">${rs.length}</span></button>`).join('')}</div>` : ''}
      <div class="adm-toolbar">
        <label class="adm-check"><input type="checkbox" ${view.reposicaoTodos ? 'checked' : ''} onchange="ImperadorAdmin.setView('reposicaoTodos', this.checked)" /> Mostrar todos os produtos</label>
        ${edit ? `<button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.poFromSelection()">${I('plus', 16)} Gerar pedido com selecionados</button>` : ''}
      </div>
      <div class="adm-card adm-card-flush">${show.length ? `<div class="adm-table-wrap"><table class="adm-table">
        <thead><tr>${edit ? '<th></th>' : ''}<th>Produto</th><th>Fornecedor</th><th class="r">Estoque total</th><th class="r">Mínimo</th><th class="r">Consumo/dia</th><th class="r">Dura</th><th class="r">Comprar</th><th class="r">Custo estimado</th></tr></thead>
        <tbody>${show.map(r => `<tr class="${r.need > 0 ? 'row-warn' : ''}">
          ${edit ? `<td><input type="checkbox" class="adm-cb" ${restockSel.has(r.p.id) || (!restockSel.size && r.need > 0) ? 'checked' : ''} onchange="ImperadorAdmin.restockToggle(${jsq(r.p.id)}, this.checked)" /></td>` : ''}
          <td><strong>${esc(r.p.name)}</strong><small>${esc(r.p.category || '')} · ${esc(r.p.unit)}</small></td>
          <td>${esc(r.supplier || '—')}</td>
          <td class="r ${r.total <= r.min ? 'bad' : ''}">${qtyFmt(r.total)}</td><td class="r">${qtyFmt(r.min)}</td>
          <td class="r">${r.daily ? qtyFmt(r.daily) : '—'}</td>
          <td class="r ${r.cover != null && r.cover < 2 ? 'bad' : ''}">${r.cover == null ? '—' : r.cover < 1 ? 'menos de 1 dia' : `${qtyFmt(Math.floor(r.cover))} dia(s)`}</td>
          <td class="r"><strong>${r.need ? `${qtyFmt(r.need)} ${esc(r.p.unit)}` : '—'}</strong></td>
          <td class="r">${r.need ? brl(r.need * (Number(r.p.lastCost) || Number(r.p.avgCost) || 0)) : '—'}</td></tr>`).join('')}</tbody></table></div>`
        : empty('check-circle', 'Nada para repor agora', 'Todos os produtos estão acima do mínimo e com estoque para os próximos dias.')}</div>`;
  }
  function restockToggle(id, on) {
    if (!restockSel.size) restockList().filter(r => r.need > 0).forEach(r => restockSel.add(r.p.id));
    if (on) restockSel.add(id); else restockSel.delete(id);
  }

  // ------------------------------------------------- Pedidos de compra
  const PO_STATUS = { rascunho: ['', 'Rascunho'], enviado: ['info', 'Enviado'], recebido: ['ok', 'Recebido'], cancelado: ['bad', 'Cancelado'] };
  const poPill = (st) => `<span class="adm-pill ${PO_STATUS[st] ? PO_STATUS[st][0] : ''}">${PO_STATUS[st] ? PO_STATUS[st][1] : esc(st)}</span>`;
  const pos = () => ((S().erp || {}).purchaseOrders || []);

  function poTable() {
    const list = pos();
    const edit = can('estoque', 'edit');
    return `
      <div class="adm-toolbar"><span class="muted">${list.length} pedido(s) de compra</span>
        ${edit ? `<button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.openPO()">${I('plus', 16)} Novo pedido de compra</button>` : ''}</div>
      <div class="adm-card adm-card-flush">${list.length ? `<div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>Pedido</th><th>Fornecedor</th><th>Itens</th><th class="r">Total</th><th>Situação</th><th>Previsão</th><th></th></tr></thead>
        <tbody>${list.map(pc => `<tr class="${pc.status === 'cancelado' ? 'row-off' : ''}">
          <td><strong>${esc(pc.number)}</strong><small>${fmtDate(pc.createdAt)} · ${esc(pc.createdByName || '')}</small></td>
          <td>${esc(pc.supplier)}${pc.supplierPhone ? `<small>${esc(pc.supplierPhone)}</small>` : ''}</td>
          <td><small class="clip">${(pc.items || []).map(i => `${qtyFmt(i.qty)} ${esc(i.unit)} ${esc(i.name)}`).join(', ')}</small></td>
          <td class="r"><strong>${brl(pc.total)}</strong></td>
          <td>${poPill(pc.status)}${pc.sentAt ? `<small>enviado ${fmtDate(pc.sentAt)}</small>` : ''}</td>
          <td>${pc.expectedDate ? fmtDay(pc.expectedDate) : '—'}</td>
          <td class="r nowrap">
            <button class="adm-icon-btn" title="Ver / enviar" onclick="ImperadorAdmin.sendPO(${jsq(pc.id)})">${I('send', 16)}</button>
            ${edit && pc.status === 'rascunho' ? `<button class="adm-icon-btn" title="Editar" onclick="ImperadorAdmin.openPO(${jsq(pc.id)})">${I('edit', 16)}</button>` : ''}
          </td></tr>`).join('')}</tbody></table></div>`
        : empty('truck', 'Nenhum pedido de compra', 'Use a aba Reposição para gerar pedidos a partir do que precisa repor.')}</div>`;
  }

  let poDraft = null;
  function openPO(id, preset) {
    const pc = id ? pos().find(x => x.id === id) : null;
    const sup = (S().erp || {}).suppliers || {};
    poDraft = pc ? JSON.parse(JSON.stringify(pc)) : Object.assign({ supplier: '', supplierPhone: '', supplierEmail: '', expectedDate: '', notes: '', items: [] }, preset || {});
    if (!pc && poDraft.supplier && sup[poDraft.supplier]) {
      poDraft.supplierPhone = poDraft.supplierPhone || sup[poDraft.supplier].phone || '';
      poDraft.supplierEmail = poDraft.supplierEmail || sup[poDraft.supplier].email || '';
    }
    if (!poDraft.items.length) poDraft.items.push({ productId: (products()[0] || {}).id, qty: 1, unitCost: Number((products()[0] || {}).lastCost) || 0 });
    const names = [...new Set(Object.keys(sup).concat(products().map(x => x.supplier).filter(Boolean)))];
    openModal({
      title: pc ? `Editar pedido ${esc(pc.number)}` : 'Novo pedido de compra', icon: 'truck', size: 'xl',
      subtitle: 'Monte o pedido para o fornecedor. Depois de salvar, envie por WhatsApp, e-mail ou imprima.',
      body: `
        <div class="adm-form-grid g4">
          <label class="adm-field span2"><span>Fornecedor *</span><input id="poSup" list="poSups" value="${esc(poDraft.supplier)}" oninput="ImperadorAdmin.poSet('supplier',this.value)" onchange="ImperadorAdmin.poFillContact(this.value)" />
            <datalist id="poSups">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
          <label class="adm-field"><span>WhatsApp / telefone</span><input id="poPhone" value="${esc(poDraft.supplierPhone)}" oninput="ImperadorAdmin.poSet('supplierPhone',this.value)" placeholder="(11) 99999-9999" /></label>
          <label class="adm-field"><span>E-mail</span><input id="poMail" type="email" value="${esc(poDraft.supplierEmail)}" oninput="ImperadorAdmin.poSet('supplierEmail',this.value)" /></label>
          <label class="adm-field"><span>Entrega desejada</span><input type="date" value="${esc(poDraft.expectedDate)}" oninput="ImperadorAdmin.poSet('expectedDate',this.value)" /></label>
        </div>
        <div class="adm-section-title"><h4>Itens</h4><button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.poRowAdd()">${I('plus', 15)} Item</button></div>
        <div id="poRows">${poRows()}</div>
        <label class="adm-field"><span>Observações para o fornecedor</span><textarea rows="2" oninput="ImperadorAdmin.poSet('notes',this.value)" placeholder="Ex.: entregar até 16h, pagamento em boleto 28 dias">${esc(poDraft.notes)}</textarea></label>`,
      footer: `${pc ? `<button class="adm-btn adm-btn-danger-ghost" onclick="ImperadorUI.ask('Excluir este rascunho?').then(function(ok){if(ok){ImperadorAdmin.act('pc_excluir',{id:${jsq(pc.id)}})}})">${I('trash', 16)} Excluir</button><span class="gm-foot-space"></span>` : ''}
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.savePO()">${I('save', 16)} Salvar pedido</button>`
    });
  }
  function poRows() {
    const prods = products();
    const pm = productMap();
    const total = poDraft.items.reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.unitCost) || 0), 0);
    return `<div class="adm-table-wrap"><table class="adm-table adm-table-edit">
      <thead><tr><th style="min-width:240px">Produto</th><th class="r">Quantidade</th><th class="r">Custo unit. (R$)</th><th class="r">Total</th><th></th></tr></thead>
      <tbody>${poDraft.items.map((it, i) => `<tr>
        <td><select onchange="ImperadorAdmin.poRow(${i},'productId',this.value,true)">${prods.map(x => `<option value="${esc(x.id)}" ${x.id === it.productId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></td>
        <td class="r"><div class="adm-input-unit"><input type="number" min="0" step="any" value="${esc(it.qty)}" oninput="ImperadorAdmin.poRow(${i},'qty',this.value)" /><span>${esc((pm[it.productId] || {}).unit || '')}</span></div></td>
        <td class="r"><input type="number" min="0" step="0.01" value="${esc(it.unitCost)}" oninput="ImperadorAdmin.poRow(${i},'unitCost',this.value)" /></td>
        <td class="r" id="poTot${i}">${brl((Number(it.qty) || 0) * (Number(it.unitCost) || 0))}</td>
        <td><button class="adm-icon-btn danger" onclick="ImperadorAdmin.poRowDel(${i})" ${poDraft.items.length < 2 ? 'disabled' : ''}>${I('trash', 16)}</button></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="3">Total do pedido</td><td class="r"><strong id="poTotal">${brl(total)}</strong></td><td></td></tr></tfoot></table></div>`;
  }
  function poSet(k, v) { poDraft[k] = v; }
  function poFillContact(name) {
    const c = ((S().erp || {}).suppliers || {})[name];
    if (!c) return;
    if (c.phone && !val('poPhone')) { poDraft.supplierPhone = c.phone; document.getElementById('poPhone').value = c.phone; }
    if (c.email && !val('poMail')) { poDraft.supplierEmail = c.email; document.getElementById('poMail').value = c.email; }
  }
  function poRow(i, k, v, rerow) {
    const it = poDraft.items[i];
    it[k] = k === 'productId' ? v : Number(v);
    if (k === 'productId') { const p = productMap()[v]; it.unitCost = Number(p && (p.lastCost || p.avgCost)) || 0; }
    if (rerow) { document.getElementById('poRows').innerHTML = poRows(); return; }
    const c = document.getElementById('poTot' + i);
    if (c) c.textContent = brl((Number(it.qty) || 0) * (Number(it.unitCost) || 0));
    const t = document.getElementById('poTotal');
    if (t) t.textContent = brl(poDraft.items.reduce((s, x) => s + (Number(x.qty) || 0) * (Number(x.unitCost) || 0), 0));
  }
  function poRowAdd() { const p = products()[0]; poDraft.items.push({ productId: p.id, qty: 1, unitCost: Number(p.lastCost || p.avgCost) || 0 }); document.getElementById('poRows').innerHTML = poRows(); }
  function poRowDel(i) { poDraft.items.splice(i, 1); document.getElementById('poRows').innerHTML = poRows(); }
  async function savePO() {
    const data = await act('pc_salvar', poDraft);
    if (data) { view.estoque = 'compras'; rerender(); const pc = pos()[0]; if (!poDraft.id && pc) setTimeout(() => sendPO(pc.id), 150); }
  }
  function presetFrom(rows, supplier) {
    return { supplier: supplier || '', items: rows.map(r => ({ productId: r.p.id, qty: r.need || 1, unitCost: Number(r.p.lastCost || r.p.avgCost) || 0 })) };
  }
  function poFromSupplier(sup) {
    const rows = restockList().filter(r => r.need > 0 && (r.supplier || 'Sem fornecedor') === sup);
    openPO(null, presetFrom(rows, sup === 'Sem fornecedor' ? '' : sup));
  }
  function poFromSelection() {
    const all = restockList();
    const sel = restockSel.size ? all.filter(r => restockSel.has(r.p.id)) : all.filter(r => r.need > 0);
    if (!sel.length) { A().showToast('Selecione os produtos que quer comprar.', 'danger'); return; }
    const sups = [...new Set(sel.map(r => r.supplier).filter(Boolean))];
    openPO(null, presetFrom(sel, sups.length === 1 ? sups[0] : ''));
  }

  function poText(pc) {
    const s = S().settings || {};
    return [`*Pedido de compra ${pc.number}* — ${s.brandName || 'Imperador'}`, `Fornecedor: ${pc.supplier}`, '',
      ...(pc.items || []).map(i => `• ${qtyFmt(i.qty)} ${i.unit} — ${i.name}${i.unitCost ? ` (R$ ${num(i.unitCost, 2)})` : ''}`),
      '', `Total estimado: ${brl(pc.total)}`, pc.expectedDate ? `Entrega desejada: ${fmtDay(pc.expectedDate)}` : '',
      pc.notes ? `Obs.: ${pc.notes}` : '', s.address ? `Entrega em: ${s.address}` : ''].filter(l => l !== null).join('\n').replace(/\n{3,}/g, '\n\n');
  }

  function sendPO(id) {
    const pc = pos().find(x => x.id === id);
    if (!pc) return;
    const edit = can('estoque', 'edit');
    const phone = String(pc.supplierPhone || '').replace(/\D/g, '');
    const wa = phone ? `https://wa.me/${phone.length <= 11 ? '55' + phone : phone}?text=${encodeURIComponent(poText(pc))}` : '';
    const mail = pc.supplierEmail ? `mailto:${encodeURIComponent(pc.supplierEmail)}?subject=${encodeURIComponent(`Pedido de compra ${pc.number}`)}&body=${encodeURIComponent(poText(pc).replace(/\*/g, ''))}` : '';
    openModal({
      title: `Pedido de compra ${esc(pc.number)}`, subtitle: `${esc(pc.supplier)} · ${brl(pc.total)}`, icon: 'truck', size: 'lg',
      body: `
        <div class="adm-detail-grid">
          <div><small>Situação</small>${poPill(pc.status)}</div>
          <div><small>Criado</small><strong>${fmtDate(pc.createdAt)}</strong><small>${esc(pc.createdByName || '')}</small></div>
          <div><small>Entrega desejada</small><strong>${pc.expectedDate ? fmtDay(pc.expectedDate) : '—'}</strong></div>
          <div><small>Contato</small><strong>${esc(pc.supplierPhone || '—')}</strong><small>${esc(pc.supplierEmail || '')}</small></div>
        </div>
        <pre class="adm-po-preview">${esc(poText(pc).replace(/\*/g, ''))}</pre>
        ${edit && (pc.status === 'rascunho' || pc.status === 'enviado') ? `<div class="adm-send-row">
          ${wa ? `<a class="adm-btn adm-btn-ok" href="${wa}" target="_blank" rel="noopener" onclick="ImperadorAdmin.poMark(${jsq(pc.id)},'enviado',true)">${I('whatsapp', 16)} Enviar por WhatsApp</a>` : `<span class="adm-btn adm-btn-ghost" style="opacity:.5" title="Cadastre o WhatsApp do fornecedor">${I('whatsapp', 16)} WhatsApp (sem número)</span>`}
          ${mail ? `<a class="adm-btn adm-btn-ghost" href="${mail}" onclick="ImperadorAdmin.poMark(${jsq(pc.id)},'enviado',true)">${I('send', 16)} Enviar por e-mail</a>` : ''}
          <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.printPO(${jsq(pc.id)})">${I('printer', 16)} Imprimir / PDF</button>
          <button class="adm-btn adm-btn-ghost" onclick="navigator.clipboard.writeText(document.querySelector('.adm-po-preview').textContent).then(()=>ImperadorApp._internal.showToast('Texto copiado','emerald'))">${I('copy', 16)} Copiar</button>
        </div>` : `<div class="adm-send-row"><button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.printPO(${jsq(pc.id)})">${I('printer', 16)} Imprimir / PDF</button></div>`}
        ${pc.status === 'enviado' ? `<div class="adm-note">${I('info', 16)} Quando a mercadoria chegar, o conferente lança a nota em Recebimento e escolhe este pedido — ao aprovar, ele fica como recebido.</div>` : ''}`,
      footer: `${edit && pc.status === 'rascunho' ? `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.openPO(${jsq(pc.id)})">${I('edit', 16)} Editar</button>` : ''}
        ${edit && pc.status !== 'cancelado' && pc.status !== 'recebido' ? `<button class="adm-btn adm-btn-danger-ghost" onclick="ImperadorUI.ask('Cancelar este pedido?').then(function(ok){if(ok){ImperadorAdmin.act('pc_status',{id:${jsq(pc.id)},status:'cancelado'})}})">${I('x-circle', 16)} Cancelar pedido</button>` : ''}
        <span class="gm-foot-space"></span>
        ${edit && pc.status === 'rascunho' ? `<button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.act('pc_status',{id:${jsq(pc.id)},status:'enviado'})">${I('check', 16)} Marcar como enviado</button>` : ''}
        ${edit && pc.status === 'enviado' ? `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.act('pc_status',{id:${jsq(pc.id)},status:'recebido'})">${I('check-circle', 16)} Marcar como recebido</button>` : ''}
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Fechar</button>`
    });
  }
  function poMark(id, status, silent) {
    const pc = pos().find(x => x.id === id);
    if (pc && pc.status === 'rascunho') setTimeout(() => act('pc_status', { id, status }, { close: false, silent }), 400);
  }
  function printPO(id) {
    const pc = pos().find(x => x.id === id);
    if (!pc) return;
    const s = S().settings || {};
    const w = window.open('', '_blank');
    if (!w) { A().showToast('Permita pop-ups para imprimir.', 'danger'); return; }
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(pc.number)}</title>
      <style>body{font-family:Inter,Arial,sans-serif;color:#111;margin:40px;max-width:820px}h1{font-size:22px;margin:0}small{color:#666}
      .head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:14px;margin-bottom:18px}
      table{width:100%;border-collapse:collapse;margin-top:16px}th,td{padding:8px;border-bottom:1px solid #ddd;text-align:left;font-size:14px}
      th{background:#f4f4f4}.r{text-align:right}.tot td{font-weight:700;border-top:2px solid #111}.box{display:grid;grid-template-columns:1fr 1fr;gap:12px;font-size:14px}
      .sig{margin-top:60px;display:flex;gap:40px}.sig div{flex:1;border-top:1px solid #111;padding-top:6px;font-size:12px;text-align:center}</style></head><body>
      <div class="head"><div><h1>${esc(s.brandName || 'Imperador Lounge Bar')}</h1><small>${esc(s.address || '')}</small></div>
        <div style="text-align:right"><h1>Pedido de compra</h1><strong>${esc(pc.number)}</strong><br><small>${fmtDate(pc.createdAt)}</small></div></div>
      <div class="box"><div><small>Fornecedor</small><br><strong>${esc(pc.supplier)}</strong><br>${esc(pc.supplierPhone || '')} ${esc(pc.supplierEmail || '')}</div>
        <div><small>Entrega desejada</small><br><strong>${pc.expectedDate ? fmtDay(pc.expectedDate) : 'A combinar'}</strong><br><small>Emitido por ${esc(pc.createdByName || '')}</small></div></div>
      <table><thead><tr><th>Produto</th><th class="r">Qtd.</th><th>Un.</th><th class="r">Custo unit.</th><th class="r">Total</th></tr></thead><tbody>
      ${(pc.items || []).map(i => `<tr><td>${esc(i.name)}</td><td class="r">${qtyFmt(i.qty)}</td><td>${esc(i.unit)}</td><td class="r">${brl(i.unitCost)}</td><td class="r">${brl(i.total)}</td></tr>`).join('')}
      <tr class="tot"><td colspan="4">Total estimado</td><td class="r">${brl(pc.total)}</td></tr></tbody></table>
      ${pc.notes ? `<p><strong>Observações:</strong> ${esc(pc.notes)}</p>` : ''}
      <div class="sig"><div>Comprador</div><div>Fornecedor</div></div>
      <script>window.onload=()=>window.print()<\/script></body></html>`);
    w.document.close();
  }

  function openSellItem(pid) {
    const p = products().find(x => x.id === pid);
    if (!p) return;
    const cats = S().categories || [];
    const dose = Number(p.content) > 1;
    openModal({
      title: 'Vender no cardápio', subtitle: `${esc(p.name)} — cria um item de venda ligado a este produto`, icon: 'tag', size: 'md',
      body: `<div class="adm-form">
        <label class="adm-field"><span>Nome no cardápio</span><input id="siName" value="${esc(p.name)}" /></label>
        <label class="adm-field"><span>Categoria</span><select id="siCat">${cats.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>
        <div class="adm-form-grid g2">
          <label class="adm-field"><span>Vende</span><select id="siFrom" onchange="ImperadorAdmin.siPreview(${jsq(p.id)})">
            <option value="bar">Unidade inteira (${esc(p.unit)})</option>${dose ? `<option value="uso">Dose em ${esc(p.contentUnit)}</option>` : ''}</select></label>
          <label class="adm-field"><span>Quantidade por venda</span><input id="siQty" type="number" min="0" step="any" value="1" oninput="ImperadorAdmin.siPreview(${jsq(p.id)})" /></label>
          <label class="adm-field"><span>Lucro desejado s/ custo (%)</span><input id="siMk" type="number" min="0" value="100" oninput="ImperadorAdmin.siPreview(${jsq(p.id)})" /></label>
          <label class="adm-field"><span>Preço de venda (R$)</span><input id="siPrice" type="number" min="0" step="0.01" /></label>
        </div>
        <div class="adm-note" id="siPrev"></div>
      </div>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.act('item_do_produto',{productId:${jsq(p.id)},name:document.getElementById('siName').value,categoryId:document.getElementById('siCat').value,from:document.getElementById('siFrom').value,qty:document.getElementById('siQty').value,targetMarkup:document.getElementById('siMk').value,price:document.getElementById('siPrice').value})">${I('plus', 16)} Colocar no cardápio</button>`
    });
    siPreview(pid);
  }
  function siPreview(pid) {
    const p = products().find(x => x.id === pid);
    const from = val('siFrom'); const q = Number(val('siQty')) || 0; const mk = Number(val('siMk')) || 0;
    const cost = compCost(p, q, from);
    const sug = Math.round(cost * (1 + mk / 100) * 100) / 100;
    const priceEl = document.getElementById('siPrice');
    if (priceEl) priceEl.value = sug.toFixed(2);
    const el = document.getElementById('siPrev');
    if (el) el.innerHTML = `${I('info', 16)} Custo por venda <strong>${brl(cost)}</strong> · preço sugerido <strong>${brl(sug)}</strong>. Ex.: garrafa comprada a R$ 100 com 100% de lucro = R$ 200.`;
  }

  // ------------------------------------------------------------- Inventário
  const LOCS = [['deposito', 'Depósito'], ['bar', 'Bar (venda)'], ['uso', 'Bar (uso)']];
  function inventoryView() {
    const invs = (S().erp || {}).inventories || [];
    const open = invs.find(x => x.status === 'aberto');
    if (open) return inventoryCount(open);
    const edit = can('estoque', 'edit');
    return `
      <div class="adm-tv-cta"><div>${I('clipboard-check', 22)}<div><strong>Inventário (contagem física)</strong>
        <small>Ao iniciar, o sistema registra o saldo de cada produto. A equipe conta o depósito, o bar e o que está aberto para uso; ao finalizar, as diferenças viram ajustes no estoque com o valor apurado.</small></div></div>
        ${edit ? `<button class="adm-btn adm-btn-primary" onclick="ImperadorUI.ask('Iniciar um novo inventário agora?').then(function(ok){if(ok){ImperadorAdmin.act('inv_iniciar',{},{close:false})}})">${I('plus', 16)} Iniciar inventário</button>` : ''}</div>
      ${generalReport()}
      <div class="adm-section-title"><h4>Inventários anteriores</h4></div>
      <div class="adm-card adm-card-flush">${invs.length ? `<div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>Inventário</th><th>Início</th><th>Finalizado</th><th class="r">Ajustes</th><th class="r">Diferença</th><th>Situação</th><th></th></tr></thead>
        <tbody>${invs.map(x => `<tr><td><strong>${esc(x.number)}</strong><small>${esc(x.createdByName)}</small></td><td>${fmtDate(x.createdAt)}</td><td>${fmtDate(x.finishedAt)}<small>${esc(x.finishedBy || '')}</small></td>
          <td class="r">${x.adjustments || 0}</td><td class="r ${Number(x.valueDiff) < 0 ? 'bad' : 'ok'}">${brl(x.valueDiff)}</td>
          <td>${x.status === 'finalizado' ? '<span class="adm-pill ok">Finalizado</span>' : '<span class="adm-pill bad">Cancelado</span>'}</td>
          <td class="r"><button class="adm-icon-btn" title="Exportar planilha" onclick="ImperadorAdmin.invCsv(${jsq(x.id)})">${I('download', 16)}</button></td></tr>`).join('')}</tbody></table></div>`
        : empty('clipboard-check', 'Nenhum inventário feito ainda')}</div>`;
  }

  let invDraft = {};
  function inventoryCount(inv) {
    const edit = can('estoque', 'edit');
    const q = (view.invQ || '').toLowerCase();
    const items = inv.items.filter(it => !q || it.name.toLowerCase().includes(q) || (it.category || '').toLowerCase().includes(q));
    const counted = inv.items.filter(it => LOCS.some(([l]) => it.counted[l] != null)).length;
    let diffValue = 0;
    inv.items.forEach(it => LOCS.forEach(([l]) => {
      const c = it.counted[l];
      if (c == null) return;
      const d = c - (Number(it.system[l]) || 0);
      diffValue += l === 'uso' ? d * it.avgCost / (it.content || 1) : d * it.avgCost;
    }));
    return `
      <div class="adm-kpis">
        ${kpi('Inventário', esc(inv.number), `iniciado ${fmtDate(inv.createdAt)} por ${esc(inv.createdByName)}`, 'clipboard-check')}
        ${kpi('Produtos contados', `${counted} / ${inv.items.length}`, 'deixe em branco o que não foi contado', 'check')}
        ${kpi('Diferença apurada', brl(diffValue), 'sobra (+) ou falta (−) a custo médio', 'wallet', diffValue < 0 ? 'tone-bad' : 'tone-ok')}
      </div>
      <div class="adm-toolbar">
        <div class="adm-search">${I('search', 16)}<input placeholder="Filtrar produto ou categoria" value="${esc(view.invQ || '')}" onchange="ImperadorAdmin.setView('invQ', this.value)" /></div>
        <div class="adm-toolbar-right">
          <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.invPrint(${jsq(inv.id)})">${I('printer', 16)} Folha de contagem</button>
          <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.invCsv(${jsq(inv.id)})">${I('download', 16)} Planilha</button>
          <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.invSave(${jsq(inv.id)})">${I('save', 16)} Salvar contagem</button>
        </div>
      </div>
      <div class="adm-card adm-card-flush"><div class="adm-table-wrap"><table class="adm-table adm-table-edit adm-inv">
        <thead><tr><th>Produto</th>${LOCS.map(([, n]) => `<th class="r">${n}<small>sistema → contado</small></th>`).join('')}<th class="r">Diferença</th></tr></thead>
        <tbody>${items.map(it => {
          let dv = 0;
          const cells = LOCS.map(([l]) => {
            const sys = Number(it.system[l]) || 0;
            const draftV = (invDraft[it.productId] || {})[l];
            const c = draftV !== undefined ? draftV : it.counted[l];
            if (c != null && c !== '') dv += (l === 'uso' ? (Number(c) - sys) * it.avgCost / (it.content || 1) : (Number(c) - sys) * it.avgCost);
            const unit = l === 'uso' ? it.contentUnit : it.unit;
            return `<td class="r"><div class="adm-inv-cell"><span>${qtyFmt(sys)}</span>${I('arrow-right', 12)}<input type="number" min="0" step="any" value="${c == null ? '' : esc(c)}" placeholder="—" oninput="ImperadorAdmin.invSet(${jsq(it.productId)},'${l}',this.value)" /><em>${esc(unit)}</em></div></td>`;
          }).join('');
          return `<tr><td><strong>${esc(it.name)}</strong><small>${esc(it.category || '')}</small></td>${cells}<td class="r ${dv < 0 ? 'bad' : dv > 0 ? 'ok' : ''}" id="invDiff_${esc(it.productId)}">${dv ? brl(dv) : '—'}</td></tr>`;
        }).join('')}</tbody></table></div></div>
      <div class="adm-toolbar">
        ${edit ? `<button class="adm-btn adm-btn-danger-ghost" onclick="ImperadorUI.ask('Cancelar o inventário? Nada será ajustado.').then(function(ok){if(ok){ImperadorAdmin.act('inv_cancelar',{id:${jsq(inv.id)}},{close:false})}})">${I('x-circle', 16)} Cancelar inventário</button>` : '<span></span>'}
        ${edit ? `<button class="adm-btn adm-btn-ok" onclick="ImperadorAdmin.invFinish(${jsq(inv.id)})">${I('check-circle', 16)} Finalizar e ajustar o estoque</button>` : ''}
      </div>`;
  }
  function invSet(pid, loc, v) { invDraft[pid] = invDraft[pid] || {}; invDraft[pid][loc] = v === '' ? null : Number(v); }
  async function invSave(id) {
    const counts = invDraft; invDraft = {};
    await act('inv_contar', { id, counts }, { close: false });
  }
  async function invFinish(id) {
    if (Object.keys(invDraft).length) { const counts = invDraft; invDraft = {}; const r = await act('inv_contar', { id, counts }, { close: false, silent: true }); if (!r) return; }
    if (!(await ImperadorUI.ask('Finalizar o inventário? As diferenças serão lançadas no estoque.'))) return;
    act('inv_finalizar', { id }, { close: false });
  }
  function download(name, text, type = 'text/csv;charset=utf-8') {
    const blob = new Blob(['\ufeff' + text], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  const csvCell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const csvNum = (v) => (v == null || v === '') ? '' : String(Math.round(Number(v) * 1000) / 1000).replace('.', ',');
  function invCsv(id) {
    const inv = ((S().erp || {}).inventories || []).find(x => x.id === id);
    if (!inv) return;
    const head = ['Produto', 'Categoria', 'Unidade', ...LOCS.flatMap(([, n]) => [`${n} sistema`, `${n} contado`]), 'Custo médio'];
    const rows = inv.items.map(it => [it.name, it.category, it.unit, ...LOCS.flatMap(([l]) => [csvNum(it.system[l]), csvNum(it.counted[l])]), csvNum(it.avgCost)]);
    download(`${inv.number}.csv`, [head, ...rows].map(r => r.map(csvCell).join(';')).join('\n'));
  }
  function invPrint(id) {
    const inv = ((S().erp || {}).inventories || []).find(x => x.id === id);
    const w = window.open('', '_blank');
    if (!w || !inv) return;
    const byCat = {};
    inv.items.forEach(it => { (byCat[it.category || 'Outros'] = byCat[it.category || 'Outros'] || []).push(it); });
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(inv.number)}</title><style>
      body{font-family:Arial,sans-serif;margin:28px;color:#111}h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;margin:18px 0 6px;border-bottom:2px solid #111}
      table{width:100%;border-collapse:collapse}td,th{border:1px solid #bbb;padding:6px;font-size:12px}th{background:#eee}td.box{width:90px}</style></head><body>
      <h1>Folha de contagem — ${esc(inv.number)}</h1><small>${esc((S().settings || {}).brandName || '')} · iniciado em ${fmtDate(inv.createdAt)} · contado por: ____________________</small>
      ${Object.entries(byCat).map(([c, its]) => `<h2>${esc(c)}</h2><table><tr><th>Produto</th><th>Depósito</th><th>Bar (venda)</th><th>Bar (uso)</th></tr>
        ${its.map(it => `<tr><td>${esc(it.name)} <small>(${esc(it.unit)})</small></td><td class="box"></td><td class="box"></td><td class="box">${it.content > 1 ? esc(it.contentUnit) : ''}</td></tr>`).join('')}</table>`).join('')}
      <script>window.onload=()=>window.print()<\/script></body></html>`);
    w.document.close();
  }

  // Relatório geral: comprado x vendido x perdas x estoque atual (por mês)
  function generalReport() {
    const month = view.invMes || thisMonth();
    const movs = ((S().erp || {}).movements || []).filter(m => String(m.at).slice(0, 7) === month);
    const pm = productMap();
    const rows = {};
    const units = (m) => { const p = pm[m.productId]; return m.unit === (p && p.contentUnit) && p && Number(p.content) > 1 && m.unit !== p.unit ? Math.abs(Number(m.qty)) / (Number(p.content) || 1) : Math.abs(Number(m.qty)); };
    movs.forEach(m => {
      const r = rows[m.productId] = rows[m.productId] || { name: m.productName, comprado: 0, compradoV: 0, vendido: 0, vendidoV: 0, perdas: 0, perdasV: 0, ajustes: 0 };
      const u = units(m);
      if (m.type === 'entrada') { r.comprado += u; r.compradoV += Number(m.cost) || 0; }
      else if (m.type === 'venda') { r.vendido += u; r.vendidoV += Number(m.cost) || 0; }
      else if (m.type === 'estorno') { r.vendido -= u; r.vendidoV -= Number(m.cost) || 0; }
      else if (m.type === 'perda') { r.perdas += u; r.perdasV += Number(m.cost) || 0; }
      else if (m.type === 'ajuste' || m.type === 'inventario') r.ajustes += Number(m.qty) < 0 ? -u : u;
    });
    products().forEach(p => { if (!rows[p.id]) rows[p.id] = { name: p.name, comprado: 0, compradoV: 0, vendido: 0, vendidoV: 0, perdas: 0, perdasV: 0, ajustes: 0 }; });
    const list = Object.entries(rows).map(([id, r]) => Object.assign(r, { id, p: pm[id], atual: pm[id] ? totalUnits(pm[id]) : 0 })).sort((a, b) => a.name.localeCompare(b.name));
    const tot = list.reduce((s, r) => ({ c: s.c + r.compradoV, v: s.v + r.vendidoV, l: s.l + r.perdasV, e: s.e + (r.p ? r.atual * (Number(r.p.avgCost) || 0) : 0) }), { c: 0, v: 0, l: 0, e: 0 });
    window.__impReport = list;
    return `
      <div class="adm-section-title"><h4>Controle geral — comprado × vendido × estoque</h4>
        <div class="adm-toolbar-right">${monthOptions('invMes')}<button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.reportCsv()">${I('download', 15)} Planilha</button></div></div>
      <div class="adm-kpis">
        ${kpi('Comprado no mês', brl(tot.c), 'notas aprovadas (custo)', 'truck')}
        ${kpi('Consumido em vendas', brl(tot.v), 'custo das mercadorias vendidas', 'cart')}
        ${kpi('Perdas', brl(tot.l), 'quebras e perdas lançadas', 'alert', tot.l ? 'tone-bad' : '')}
        ${kpi('Estoque atual', brl(tot.e), 'a custo médio', 'box')}
      </div>
      <div class="adm-card adm-card-flush"><div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>Produto</th><th class="r">Comprado</th><th class="r">Vendido</th><th class="r">Perdas</th><th class="r">Ajustes</th><th class="r">Estoque atual</th><th class="r">Valor atual</th></tr></thead>
        <tbody>${list.map(r => `<tr><td><strong>${esc(r.name)}</strong><small>${esc(r.p ? r.p.unit : '')}</small></td>
          <td class="r">${r.comprado ? qtyFmt(r.comprado) : '—'}<small>${r.compradoV ? brl(r.compradoV) : ''}</small></td>
          <td class="r">${r.vendido ? qtyFmt(r.vendido) : '—'}<small>${r.vendidoV ? brl(r.vendidoV) : ''}</small></td>
          <td class="r ${r.perdas ? 'bad' : ''}">${r.perdas ? qtyFmt(r.perdas) : '—'}</td>
          <td class="r">${r.ajustes ? (r.ajustes > 0 ? '+' : '') + qtyFmt(r.ajustes) : '—'}</td>
          <td class="r"><strong>${qtyFmt(r.atual)}</strong></td><td class="r">${r.p ? brl(r.atual * (Number(r.p.avgCost) || 0)) : '—'}</td></tr>`).join('')}</tbody>
        </table></div></div>`;
  }
  function reportCsv() {
    const list = window.__impReport || [];
    const head = ['Produto', 'Unidade', 'Comprado', 'Comprado (R$)', 'Vendido', 'Custo vendido (R$)', 'Perdas', 'Ajustes', 'Estoque atual', 'Valor atual (R$)'];
    const rows = list.map(r => [r.name, r.p ? r.p.unit : '', csvNum(r.comprado), csvNum(r.compradoV), csvNum(r.vendido), csvNum(r.vendidoV), csvNum(r.perdas), csvNum(r.ajustes), csvNum(r.atual), csvNum(r.p ? r.atual * (Number(r.p.avgCost) || 0) : 0)]);
    download(`controle-estoque-${view.invMes || thisMonth()}.csv`, [head, ...rows].map(r => r.map(csvCell).join(';')).join('\n'));
  }

  function movementsTable() {
    const movs = ((S().erp || {}).movements || []).slice(0, 300);
    const names = { entrada: 'Entrada', transferencia: 'Transferência', venda: 'Venda', ajuste: 'Ajuste', perda: 'Perda', estorno: 'Estorno', inventario: 'Inventário' };
    const loc = { deposito: 'Depósito', bar: 'Bar (venda)', uso: 'Bar (uso)', fornecedor: 'Fornecedor', cliente: 'Cliente', ajuste: 'Ajuste', inventario: 'Inventário' };
    if (!movs.length) return empty('transfer', 'Nenhuma movimentação ainda');
    return `<div class="adm-card adm-card-flush"><div class="adm-table-wrap"><table class="adm-table">
      <thead><tr><th>Data</th><th>Tipo</th><th>Produto</th><th class="r">Qtd.</th><th>De → Para</th><th class="r">Custo</th><th>Usuário</th><th>Obs.</th></tr></thead>
      <tbody>${movs.map(m => `<tr>
        <td class="nowrap">${fmtDate(m.at)}</td><td><span class="adm-pill mv-${esc(m.type)}">${names[m.type] || esc(m.type)}</span></td>
        <td>${esc(m.productName)}</td><td class="r">${qtyFmt(m.qty)} ${esc(m.unit)}</td>
        <td class="nowrap">${loc[m.from] || esc(m.from)} → ${loc[m.to] || esc(m.to)}</td><td class="r">${brl(m.cost)}</td>
        <td>${esc(m.userName)}</td><td><small>${esc(m.note)}</small></td></tr>`).join('')}</tbody></table></div></div>`;
  }

  function openProduct(id) {
    const p = id ? products().find(x => x.id === id) : null;
    openModal({
      title: p ? 'Editar produto de estoque' : 'Novo produto de estoque', icon: 'box', size: 'lg',
      subtitle: 'Garrafas, latas, insumos e matérias-primas controlados no estoque.',
      body: `
        <div class="adm-form-grid g3">
          <label class="adm-field span2"><span>Nome *</span><input id="pdName" value="${esc(p ? p.name : '')}" placeholder="Ex.: Vodka Absolut 1L" /></label>
          <label class="adm-field"><span>Categoria</span><input id="pdCat" value="${esc(p ? p.category : '')}" placeholder="Destilados" list="pdCats" />
            <datalist id="pdCats">${[...new Set(products().map(x => x.category))].map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
          <label class="adm-field"><span>Embalagem (unidade de estoque)</span><input id="pdUnit" value="${esc(p ? p.unit : 'garrafa')}" placeholder="garrafa, lata, kg, pacote" /></label>
          <label class="adm-field"><span>Conteúdo por embalagem</span><input id="pdContent" type="number" min="1" step="any" value="${esc(p ? p.content : 1)}" /></label>
          <label class="adm-field"><span>Medida do conteúdo</span><select id="pdCU">${['un', 'ml', 'g'].map(u => `<option ${p && p.contentUnit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
          <label class="adm-field"><span>Estoque mínimo (embalagens)</span><input id="pdMin" type="number" min="0" step="any" value="${esc(p ? p.minStock : 0)}" /></label>
          <label class="adm-field"><span>Custo médio (R$)</span><input id="pdCost" type="number" min="0" step="0.01" value="${esc(p ? p.avgCost : 0)}" /></label>
          <label class="adm-field"><span>Fornecedor habitual</span><input id="pdSup" value="${esc(p ? p.supplier || '' : '')}" /></label>
          <label class="adm-check span3"><input type="checkbox" id="pdActive" ${!p || p.active !== false ? 'checked' : ''} /> Produto ativo</label>
        </div>
        <div class="adm-note">${I('info', 16)} Exemplo: <strong>Vodka 1L</strong> = embalagem <em>garrafa</em>, conteúdo <em>1000 ml</em>. No bar, a garrafa de uso é controlada em ml (doses de caipirinha).</div>`,
      footer: `${p ? `<button class="adm-btn adm-btn-danger-ghost" onclick="ImperadorUI.ask('Excluir este produto?').then(function(ok){if(ok){ImperadorAdmin.act('produto_excluir',{id:${jsq(p.id)}})}})">${I('trash', 16)} Excluir</button>` : ''}
        <span class="gm-foot-space"></span>
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.saveProduct('${p ? esc(p.id) : ''}')">${I('save', 16)} Salvar</button>`
    });
  }
  function saveProduct(id) {
    act('produto_salvar', { id, name: val('pdName'), category: val('pdCat'), unit: val('pdUnit'), content: val('pdContent'), contentUnit: val('pdCU'),
      minStock: val('pdMin'), avgCost: val('pdCost'), supplier: val('pdSup'), active: checked('pdActive') });
  }

  const ROUTES = [
    { from: 'deposito', to: 'bar', label: 'Depósito → Bar (venda)', help: 'Unidades fechadas que serão vendidas inteiras (ex.: garrafa no combo, long neck).' },
    { from: 'deposito', to: 'uso', label: 'Depósito → Bar (uso)', help: 'Abre a embalagem para produção: o conteúdo vira doses (ml/g) para drinks e porções.' },
    { from: 'bar', to: 'uso', label: 'Bar (venda) → Bar (uso)', help: 'Uma unidade que estava para venda passa a ser usada na produção.' },
    { from: 'bar', to: 'deposito', label: 'Bar (venda) → Depósito', help: 'Devolve ao depósito unidades fechadas que sobraram no bar.' }
  ];
  let transferRoute = 0;
  function openTransfer(pid) {
    const p = products().find(x => x.id === pid);
    if (!p) return;
    transferRoute = 0;
    const st = p.stock || {};
    openModal({
      title: 'Transferir estoque', subtitle: esc(p.name), icon: 'transfer', size: 'lg',
      body: `
        <div class="adm-stockboxes">
          <div><small>Depósito</small><strong>${qtyFmt(st.deposito)}</strong><span>${esc(p.unit)}</span></div>
          <div><small>Bar (venda)</small><strong>${qtyFmt(st.bar)}</strong><span>${esc(p.unit)}</span></div>
          <div><small>Bar (uso)</small><strong>${qtyFmt(st.uso)}</strong><span>${esc(p.contentUnit)}</span></div>
        </div>
        <div class="adm-routes">${ROUTES.map((r, i) => `
          <label class="adm-route"><input type="radio" name="trRoute" ${i === 0 ? 'checked' : ''} onchange="ImperadorAdmin.trRoute(${i},${jsq(p.id)})" />
            <div><strong>${r.label}</strong><small>${r.help}</small></div></label>`).join('')}</div>
        <div class="adm-form-grid g2">
          <label class="adm-field"><span>Quantidade (${esc(p.unit)})</span><input id="trQty" type="number" min="1" step="1" value="1" oninput="ImperadorAdmin.trPreview(${jsq(p.id)})" /></label>
          <label class="adm-field"><span>Observação</span><input id="trNote" placeholder="Ex.: reposição do bar para sexta" /></label>
        </div>
        <div class="adm-note" id="trPrev"></div>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
               <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.doTransfer(${jsq(p.id)})">${I('transfer', 16)} Transferir</button>`
    });
    trPreview(p.id);
  }
  function trRoute(i, pid) { transferRoute = i; trPreview(pid); }
  function trPreview(pid) {
    const p = products().find(x => x.id === pid);
    const el = document.getElementById('trPrev');
    if (!p || !el) return;
    const r = ROUTES[transferRoute];
    const q = Number(val('trQty')) || 0;
    const st = Object.assign({ deposito: 0, bar: 0, uso: 0 }, p.stock);
    const after = Object.assign({}, st);
    after[r.from] = (Number(st[r.from]) || 0) - q;
    after[r.to] = (Number(st[r.to]) || 0) + (r.to === 'uso' ? q * (Number(p.content) || 1) : q);
    const bad = after[r.from] < 0;
    el.className = 'adm-note ' + (bad ? 'bad' : '');
    el.innerHTML = bad ? `${I('alert', 16)} Saldo insuficiente em ${r.label.split(' → ')[0]}.`
      : `${I('info', 16)} Depois: depósito <strong>${qtyFmt(after.deposito)}</strong> · bar (venda) <strong>${qtyFmt(after.bar)}</strong> · bar (uso) <strong>${qtyFmt(after.uso)} ${esc(p.contentUnit)}</strong>`;
  }
  function doTransfer(pid) {
    const r = ROUTES[transferRoute];
    act('estoque_transferir', { productId: pid, from: r.from, to: r.to, qty: Number(val('trQty')), note: val('trNote') });
  }

  function openAdjust(pid) {
    const p = products().find(x => x.id === pid);
    if (!p) return;
    openModal({
      title: 'Ajuste de estoque', subtitle: `${esc(p.name)} — use para inventário, perdas e correções.`, icon: 'layers', size: 'md',
      body: `
        <div class="adm-form-grid g2">
          <label class="adm-field"><span>Local</span><select id="ajLoc">
            <option value="deposito">Depósito (${esc(p.unit)})</option><option value="bar">Bar - venda (${esc(p.unit)})</option><option value="uso">Bar - uso (${esc(p.contentUnit)})</option></select></label>
          <label class="adm-field"><span>Quantidade (+ entra / − sai)</span><input id="ajQty" type="number" step="any" placeholder="-1" /></label>
          <label class="adm-field"><span>Motivo</span><select id="ajReason"><option>Inventário / contagem</option><option>Perda/Quebra</option><option>Consumo interno</option><option>Vencimento</option><option>Correção de lançamento</option></select></label>
          <label class="adm-field"><span>Observação</span><input id="ajNote" /></label>
        </div>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
               <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.act('estoque_ajustar',{productId:${jsq(p.id)},location:document.getElementById('ajLoc').value,qty:Number(document.getElementById('ajQty').value),reason:document.getElementById('ajReason').value,note:document.getElementById('ajNote').value})">${I('save', 16)} Registrar ajuste</button>`
    });
  }

  // --------------------------------------------------------------------------
  // MÓDULO: CARDÁPIO DO DIA (ligar/desligar itens e trocar fotos)
  // --------------------------------------------------------------------------
  function mCardapio() {
    const st = S();
    const all = st.menuItems || [];
    const q = view.cardapioQ.toLowerCase();
    const f = view.cardapioFiltro;
    const on = all.filter(i => i.available !== false);
    const esg = on.filter(i => i.soldOut);
    const edit = can('cardapio', 'use');
    const editPrice = can('cardapio', 'edit');
    const semPreco = all.filter(i => !(Number(i.price) > 0));
    const match = (i) => (!q || String(i.name || '').toLowerCase().includes(q))
      && (f === 'ligados' ? i.available !== false : f === 'desligados' ? i.available === false : true);
    const cats = [...(st.categories || [])].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    const semCat = { id: '_outros', name: 'Outros' };
    const grupos = [...cats, semCat].map(c => ({
      c, itens: all.filter(i => (c.id === '_outros' ? !cats.some(x => x.id === i.categoryId) : i.categoryId === c.id) && match(i))
    })).filter(g => g.itens.length || (editPrice && !q && g.c.id !== '_outros' && (Number(g.c.order) || 0) < 100));
    const ativas = cats.filter(c => (Number(c.order) || 0) < 100);
    const catHidden = new Set(cats.filter(c => c.hiddenOnSite).map(c => c.id));
    const card = (i) => {
      const off = i.available === false;
      const escondida = !off && catHidden.has(i.categoryId);
      return `<div class="adm-dish ${off ? 'off' : ''}">
        <button class="adm-dish-img" ${edit ? `onclick="ImperadorAdmin.trocarFoto(${jsq(i.id)})" title="Trocar foto"` : 'disabled'}>
          ${i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy" onerror="this.onerror=null;this.src='/img/logo-imperador-sm.webp';this.style.objectFit='contain';this.style.padding='18px'" />` : `<span class="adm-dish-noimg">${I('image', 30)}</span>`}
          ${edit ? `<span class="adm-dish-cam">${I('camera', 16)} Trocar foto</span>` : ''}
          ${i.soldOut && !off ? '<span class="adm-pill bad adm-dish-tag">Esgotado no estoque</span>' : ''}
        </button>
        <div class="adm-dish-body">
          <div><strong>${esc(i.name)}</strong>
            ${editPrice ? `<label class="adm-dish-price ${Number(i.price) > 0 ? '' : 'zero'}" title="Toque para mudar o preço">
                <span>R$</span><input type="text" inputmode="decimal" value="${esc((Number(i.price) || 0).toFixed(2).replace('.', ','))}"
                  onfocus="this.select()" onkeydown="if(event.key==='Enter'){this.blur()}if(event.key==='Escape'){this.value=this.defaultValue;this.blur()}"
                  onchange="ImperadorAdmin.salvarPreco(${jsq(i.id)}, this)" />${I('edit', 13)}</label>`
              : `<small>${brl(i.price)}</small>`}
            ${i.oldPrice ? `<em class="adm-dish-old">de ${brl(i.oldPrice)}</em>` : ''}</div>
          ${edit ? `<label class="adm-switch" title="${off ? 'Desligado hoje' : 'Disponível hoje'}"><input type="checkbox" ${off ? '' : 'checked'} onchange="ImperadorAdmin.act('item_disponibilidade',{menuItemId:${jsq(i.id)},available:this.checked},{close:false})" /><span></span></label>`
            : `<span class="adm-pill ${off ? 'bad' : 'ok'}">${off ? 'Fora' : 'Hoje'}</span>`}
        </div>
        <div class="adm-dish-state">${!(Number(i.price) > 0) ? '<b class="adm-dish-warn">Sem preço: não aparece para o cliente</b>' : off ? 'Fora do cardápio' : escondida ? '<b class="adm-dish-warn">Categoria escondida do site</b>' : 'Aparece para o cliente'}
          ${editPrice ? `<span class="adm-dish-acts"><button class="adm-dish-edit" onclick="ImperadorAdmin.editarItem(${jsq(i.id)})">${I('edit', 14)} Editar</button>
            <button class="adm-dish-edit adm-dish-del" title="Excluir item (não vendo mais)" onclick="ImperadorAdmin.excluirItem(${jsq(i.id)})">${I('trash', 14)}</button></span>` : ''}</div>
      </div>`;
    };
    return `
      <div class="adm-kpis">
        ${kpi('Disponíveis hoje', on.length, 'Aparecem no site, QR, tablet e chat', 'check', 'tone-ok')}
        ${kpi('Desligados', all.length - on.length, 'Ficam guardados para ligar quando quiser', 'eye')}
        ${kpi('Esgotados no estoque', esg.length, esg.length ? 'Sem estoque no bar' : 'Nenhum', 'alert', esg.length ? 'tone-warn' : '')}
      </div>
      ${semPreco.length ? `<div class="adm-note adm-note-warn">${I('alert', 16)} <span><strong>${semPreco.length} item(ns) sem preço</strong> (${semPreco.slice(0, 4).map(i => esc(i.name)).join(', ')}${semPreco.length > 4 ? '…' : ''}) não aparecem para o cliente. Toque no preço do item para corrigir.</span></div>` : ''}
      <div class="adm-note">${I('info', 16)} <span><strong>Mudar preço:</strong> toque no valor, digite e aperte Enter. <strong>Editar</strong> muda nome, descrição, selo, categoria e preço “de/por”. <strong>Ligue</strong> o que tem hoje e <strong>desligue</strong> o que acabou: muda na hora para o cliente. <strong>Toque na foto</strong> para trocar (tire com o celular ou escolha da galeria); ela fica salva no banco de dados.</span></div>
      ${editPrice ? bebidasCard(all) : ''}
      <div class="adm-toolbar">
        ${tabs('cardapioFiltro', [['todos', 'Todos', all.length], ['ligados', 'Disponíveis', on.length], ['desligados', 'Desligados', all.length - on.length]])}
        <div class="adm-search">${I('search', 16)}<input placeholder="Buscar item" value="${esc(view.cardapioQ)}" onchange="ImperadorAdmin.setView('cardapioQ', this.value)" /></div>
        ${editPrice ? `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.editarSecao('')">${I('plus', 16)} Nova seção</button>
          <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.editarItem('')">${I('plus', 16)} Novo item</button>` : ''}
      </div>
      ${grupos.length ? grupos.map(g => `
        ${g.c.hiddenOnSite && g.itens.some(i => i.available !== false) ? `<div class="adm-note adm-note-warn adm-dish-hidden">${I('eye-off', 16)} <span><strong>${esc(g.c.name)}</strong> está escondida do site: os itens ligados não aparecem na página inicial nem nas páginas do cardápio.</span>
          ${edit ? `<button class="adm-btn adm-btn-primary adm-btn-sm" onclick="ImperadorAdmin.act('categoria_visivel',{id:${jsq(g.c.id)},visible:true},{close:false})">${I('eye', 14)} Mostrar no site</button>` : ''}</div>` : ''}
        ${editPrice && g.c.id !== '_outros' ? `<div class="adm-sec-frase ${g.c.description ? '' : 'vazia'}">${I('globe', 14)}
          ${g.c.description ? `<span><small>Frase no site, abaixo de “${esc(g.c.name)}”:</small> “${esc(g.c.description)}”</span>
            <button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.editarFrase(${jsq(g.c.id)})">${I('edit', 14)} Editar frase</button>
            <button class="adm-btn adm-btn-danger-ghost adm-btn-sm" onclick="ImperadorAdmin.tirarFrase(${jsq(g.c.id)})">${I('x', 14)} Tirar do site</button>`
            : `<span><small>Sem frase no site para “${esc(g.c.name)}”.</small></span>
            <button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.editarFrase(${jsq(g.c.id)})">${I('plus', 14)} Colocar frase</button>`}
        </div>` : ''}
        <div class="adm-section-title adm-dish-cat"><h4>${esc(g.c.name)} <small>${g.itens.filter(i => i.available !== false).length}/${g.itens.length} ligados</small></h4>
          ${editPrice && g.c.id !== '_outros' ? `<div class="adm-dish-bulk adm-sec-tools">
            <button class="adm-btn adm-btn-primary adm-btn-sm" onclick="ImperadorAdmin.novoItemNaSecao(${jsq(g.c.id)})">${I('plus', 14)} Adicionar item</button>
            <button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.editarSecao(${jsq(g.c.id)})">${I('edit', 14)} Seção</button>
            ${(Number(g.c.order) || 0) < 100 ? `<button class="adm-btn adm-btn-ghost adm-btn-sm" title="Subir no cardápio" ${ativas[0] && ativas[0].id === g.c.id ? 'disabled' : ''} onclick="ImperadorAdmin.act('categoria_mover',{id:${jsq(g.c.id)},dir:'up'},{close:false})">↑</button>
            <button class="adm-btn adm-btn-ghost adm-btn-sm" title="Descer no cardápio" ${ativas.length && ativas[ativas.length - 1].id === g.c.id ? 'disabled' : ''} onclick="ImperadorAdmin.act('categoria_mover',{id:${jsq(g.c.id)},dir:'down'},{close:false})">↓</button>` : ''}
            <button class="adm-btn adm-btn-danger-ghost adm-btn-sm" title="Excluir seção" onclick="ImperadorAdmin.excluirSecao(${jsq(g.c.id)})">${I('trash', 14)}</button>
          </div>` : ''}
          ${edit && g.itens.length ? `<div class="adm-dish-bulk">
            <button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.act('itens_disponibilidade',{ids:${esc(JSON.stringify(g.itens.map(i => i.id)))},available:true},{close:false})">${I('check', 15)} Ligar todos</button>
            <button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.act('itens_disponibilidade',{ids:${esc(JSON.stringify(g.itens.map(i => i.id)))},available:false},{close:false})">${I('x', 15)} Desligar todos</button>
          </div>` : ''}
        </div>
        ${g.itens.length ? `<div class="adm-dish-grid">${g.itens.map(card).join('')}</div>`
          : `<div class="adm-empty adm-sec-empty">${I('plus', 26)}<p>Seção vazia. Toque em <strong>Adicionar item</strong> para colocar o primeiro. Ela aparece no cardápio e na home assim que tiver um item ligado com preço.</p></div>`}`).join('')
        : `<div class="adm-empty">${I('search', 30)}<p>Nenhum item encontrado.</p></div>`}`;
  }

  // Doses e combos: uma linha por bebida, cada preço é um item separado do cardápio
  const RE_BEBIDA = /^\s*(combo|dose|garrafa)\s+(?:de\s+|do\s+|da\s+)?(.+)$/i;
  const chaveBebida = (n) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  function bebidasCard(all) {
    const linhas = new Map();
    all.forEach(i => {
      const m = RE_BEBIDA.exec(String(i.name || ''));
      if (!m || !['combos', 'doses', 'garrafas'].includes(i.categoryId)) return;
      const k = chaveBebida(m[2]);
      if (!linhas.has(k)) linhas.set(k, { nome: m[2].trim() });
      const l = linhas.get(k), t = m[1].toLowerCase();
      if (!l[t]) l[t] = i;
    });
    const TIPO = { dose: 'Dose', garrafa: 'Garrafa', combo: 'Combo' };
    const cel = (l, t) => {
      const i = l[t], off = i && i.available === false;
      return `<div class="adm-bev-cel"><small>${TIPO[t]}</small>
        <label class="adm-dish-price" title="${i ? 'Toque para mudar o preço' : 'Digite o preço para criar'}"><span>R$</span><input type="text" inputmode="decimal" aria-label="${TIPO[t]} ${esc(l.nome)}" placeholder="não tem" value="${i ? esc((Number(i.price) || 0).toFixed(2).replace('.', ',')) : ''}"
          onfocus="this.select()" onkeydown="if(event.key==='Enter'){this.blur()}" onchange="ImperadorAdmin.bebidaPreco(${jsq(i ? i.id : '')},${jsq(l.nome)},'${t}',this)" /></label>
        ${i ? `<label class="adm-switch" title="${off ? 'Desligado' : 'No cardápio'}"><input type="checkbox" aria-label="Mostrar ${t} ${esc(l.nome)}" ${off ? '' : 'checked'} onchange="ImperadorAdmin.act('item_disponibilidade',{menuItemId:${jsq(i.id)},available:this.checked},{close:false})" /><span></span></label>` : '<span class="adm-bev-vago"></span>'}</div>`;
    };
    return `<div class="adm-card adm-bev"><div class="adm-card-head"><h3>${I('plus', 18)} Doses, garrafas e combos</h3><span class="adm-badge">${linhas.size} bebidas</span></div>
      <p class="adm-muted-p">Cada bebida pode ser vendida de três jeitos: <strong>Dose</strong>, <strong>Garrafa</strong> (só a garrafa) e <strong>Combo</strong> (com Red Bull e gelo). Preencha só os preços do que você vende e deixe o resto em branco.</p>
      <form class="adm-bev-nova" onsubmit="event.preventDefault();ImperadorAdmin.bebidaNova()">
        <label class="adm-field"><span>Nome da bebida</span><input id="bevNome" maxlength="90" placeholder="Ex.: Beefeater Pink" autocomplete="off" /></label>
        <label class="adm-field"><span>Preço da dose</span><input id="bevDose" inputmode="decimal" placeholder="50,00" autocomplete="off" /></label>
        <label class="adm-field"><span>Preço da garrafa</span><input id="bevGarrafa" inputmode="decimal" placeholder="150,00" autocomplete="off" /></label>
        <label class="adm-field"><span>Preço do combo</span><input id="bevCombo" inputmode="decimal" placeholder="220,00" autocomplete="off" /></label>
        <button class="adm-btn adm-btn-primary">${I('plus', 16)} Adicionar</button>
      </form>
      <div class="adm-bev-list">${[...linhas.values()].map(l => `<div class="adm-bev-row"><strong>${esc(l.nome)}</strong>${cel(l, 'dose')}${cel(l, 'garrafa')}${cel(l, 'combo')}
        <button class="adm-btn adm-btn-danger-ghost adm-btn-sm" title="Tirar ${esc(l.nome)} (dose, garrafa e combo)" onclick="ImperadorAdmin.bebidaExcluir(${jsq(l.nome)})">${I('trash', 14)}</button></div>`).join('')}</div>
    </div>`;
  }
  const lerPreco = (s) => Number(String(s || '').replace(/[^\d,.]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) || 0;
  function bebidaNova() {
    const name = val('bevNome').trim(), dose = lerPreco(val('bevDose')), garrafa = lerPreco(val('bevGarrafa')), combo = lerPreco(val('bevCombo'));
    if (name.length < 2) { A().showToast('Escreva o nome da bebida.', 'danger'); return; }
    if (!dose && !garrafa && !combo) { A().showToast('Digite pelo menos um preço: dose, garrafa ou combo.', 'danger'); return; }
    act('bebida_salvar', { name, dose, garrafa, combo }, { close: false });
  }
  function bebidaPreco(id, name, tipo, input) {
    if (id) { salvarPreco(id, input); return; }
    const v = lerPreco(input.value);
    if (v > 0) act('bebida_salvar', { name, [tipo]: v }, { close: false }); else input.value = '';
  }
  async function bebidaExcluir(name) {
    if (await ImperadorUI.ask(`Tirar “${name}” do cardápio?\n\nSaem a dose, a garrafa e o combo. Se só acabou hoje, use o botão liga/desliga.`)) act('bebida_excluir', { name }, { close: false });
  }

  // Preço: edição rápida direto no cartão
  async function salvarPreco(id, input) {
    const v = String(input.value || '').replace(/[^\d,.]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
    const price = Number(v);
    if (!(price > 0)) { A().showToast('Digite um preço válido, ex.: 220,00', 'danger'); input.value = input.defaultValue; return; }
    const r = await act('item_preco', { menuItemId: id, price }, { close: false });
    if (!r) input.value = input.defaultValue;
  }

  // Editar (ou criar) item: nome, preço, preço "de", descrição, selo e categoria
  function editarItem(id) {
    const st = S();
    const i = (st.menuItems || []).find(x => x.id === id) || { name: '', price: '', description: '', badge: '', categoryId: view.cardapioNovoCat || '' };
    const cats = [...(st.categories || [])].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    const money = (v) => (Number(v) > 0 ? Number(v).toFixed(2).replace('.', ',') : '');
    openModal({
      title: id ? 'Editar item' : 'Novo item do cardápio', icon: 'edit', size: 'md',
      subtitle: id ? esc(i.name) : 'Depois de salvar, toque na foto do cartão para colocar a imagem.',
      body: `<div class="adm-form">
        <label class="adm-field"><span>Nome</span><input id="ieName" maxlength="120" value="${esc(i.name)}" placeholder="Ex.: Combo Tanqueray Gin" /></label>
        <div class="adm-form-row adm-ie-prices">
          <label class="adm-field"><span>Preço (R$)</span><input id="iePrice" inputmode="decimal" value="${money(i.price)}" placeholder="0,00" /></label>
          <label class="adm-field"><span>Preço “de” (opcional)</span><input id="ieOld" inputmode="decimal" value="${money(i.oldPrice)}" placeholder="riscado, p/ promoção" /></label>
        </div>
        <label class="adm-field"><span>Descrição</span><textarea id="ieDesc" rows="3" maxlength="300" placeholder="O que vem no item">${esc(i.description || '')}</textarea></label>
        <div class="adm-form-row">
          <label class="adm-field"><span>Categoria</span><select id="ieCat">${cats.map(c => `<option value="${esc(c.id)}" ${c.id === i.categoryId ? 'selected' : ''}>${esc(String(c.name || '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').trim())}</option>`).join('')}</select></label>
          <label class="adm-field"><span>Selo (opcional)</span><input id="ieBadge" maxlength="30" value="${esc(i.badge || '')}" placeholder="Ex.: Promoção, Novo" /></label>
        </div>
      </div>`,
      footer: `${id ? `<button class="adm-btn adm-btn-danger-ghost" onclick="ImperadorAdmin.excluirItem(${jsq(id)})">${I('trash', 16)} Excluir item</button><span class="gm-foot-space"></span>` : ''}
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.salvarItem(${jsq(id || '')})">${I('save', 16)} Salvar</button>`,
    });
    view.cardapioNovoCat = '';
    setTimeout(() => { const el = document.getElementById(id ? 'iePrice' : 'ieName'); if (el) { el.focus(); el.select && el.select(); } }, 50);
  }
  function novoItemNaSecao(catId) { view.cardapioNovoCat = catId; editarItem(''); }

  // Excluir item que não vende mais (some do cardápio, home e tablet)
  async function excluirItem(id) {
    const i = (S().menuItems || []).find(x => x.id === id);
    if (!i) return;
    if (!(await ImperadorUI.ask(`Excluir “${i.name}” do cardápio?\n\nEle some do site, do QR, do tablet e da home. Se só acabou hoje, use o botão liga/desliga em vez de excluir.`))) return;
    act('item_excluir', { id });
  }

  // Seções do cardápio (ex.: Espetos): criar, renomear, excluir
  function editarSecao(id) {
    const c = (S().categories || []).find(x => x.id === id) || { name: '', description: '' };
    openModal({
      title: id ? 'Editar seção' : 'Nova seção do cardápio', icon: 'menu', size: 'sm',
      subtitle: id ? esc(c.name) : 'Ex.: Espetos, Lanches, Sobremesas. Ela entra no cardápio e na home quando tiver itens ligados.',
      body: `<div class="adm-form">
        <label class="adm-field"><span>Nome da seção</span><input id="secName" maxlength="60" value="${esc(c.name)}" placeholder="Ex.: Espetos" /></label>
        <label class="adm-field"><span>Descrição (opcional)</span><input id="secDesc" maxlength="160" value="${esc(c.description || '')}" placeholder="Ex.: Na brasa, servidos com farofa" /></label>
      </div>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.salvarSecao(${jsq(id || '')})">${I('save', 16)} Salvar</button>`,
    });
    setTimeout(() => { const el = document.getElementById('secName'); if (el) el.focus(); }, 50);
  }
  function salvarSecao(id) {
    act('categoria_salvar', { id, name: val('secName'), description: val('secDesc') });
  }
  // Frase da seção no site (ex.: "Todo combo acompanha 5 Red Bull...")
  function editarFrase(id) {
    const c = (S().categories || []).find(x => x.id === id);
    if (!c) return;
    openModal({
      title: 'Frase da seção no site', subtitle: esc(c.name), icon: 'globe', size: 'sm',
      body: `<div class="adm-form">
        <label class="adm-field"><span>Aparece no site e no cardápio, logo abaixo de “${esc(c.name)}”</span>
          <textarea id="fraseTxt" rows="4" maxlength="200" placeholder="Ex.: Todo combo acompanha 5 Red Bull e 5 gelos de coco.">${esc(c.description || '')}</textarea>
          <small>Deixe em branco para não mostrar nenhuma frase.</small></label>
      </div>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.act('categoria_frase',{id:${jsq(id)},description:document.getElementById('fraseTxt').value})">${I('save', 16)} Salvar</button>`,
    });
    setTimeout(() => { const el = document.getElementById('fraseTxt'); if (el) el.focus(); }, 50);
  }
  async function tirarFrase(id) {
    const c = (S().categories || []).find(x => x.id === id);
    if (!c || !(await ImperadorUI.ask(`Tirar do site a frase de “${c.name}”?\n\n“${c.description}”`))) return;
    act('categoria_frase', { id, description: '' }, { close: false });
  }
  async function excluirSecao(id) {
    const st = S();
    const c = (st.categories || []).find(x => x.id === id);
    if (!c) return;
    const n = (st.menuItems || []).filter(i => i.categoryId === id).length;
    const msg = n
      ? `Excluir a seção “${c.name}” e os ${n} item(ns) dela?\n\nTudo some do cardápio, do site e da home. Não dá para desfazer.`
      : `Excluir a seção “${c.name}”?`;
    if (!(await ImperadorUI.ask(msg))) return;
    act('categoria_excluir', { id, withItems: n > 0 }, { close: false });
  }
  function salvarItem(id) {
    const n = (s) => Number(String(s || '').replace(/[^\d,.]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) || 0;
    act('item_editar', { id, name: val('ieName'), price: n(val('iePrice')), oldPrice: n(val('ieOld')),
      description: val('ieDesc'), categoryId: val('ieCat'), badge: val('ieBadge') });
  }

  async function trocarFoto(id) {
    const item = (S().menuItems || []).find(i => i.id === id);
    if (!item || !window.ImperadorHome) return;
    const files = await ImperadorHome.pickFiles(false);
    if (!files.length) return;
    A().showToast(`⏳ Enviando a foto de <strong>${esc(item.name)}</strong>...`);
    try {
      const url = await ImperadorHome.uploadImageFile(files[0], true, { padrao: 'cardapio' });
      await act('item_foto', { menuItemId: id, image: url }, { close: false });
    } catch (e) {
      A().showToast('❌ ' + esc(e.message || 'Não foi possível enviar a foto.'), 'danger');
    }
  }

  // --------------------------------------------------------------------------
  // MÓDULO: PRODUTOS & PREÇOS (ficha técnica e margem)
  // --------------------------------------------------------------------------
  function mProdutos() {
    const st = S();
    const cats = st.categories || [];
    const q = view.produtosQ.toLowerCase();
    const items = (st.menuItems || []).filter(i => (!q || i.name.toLowerCase().includes(q)) && (!view.produtosCat || i.categoryId === view.produtosCat)
      && (view.produtosDisp === 'fora' ? i.available === false : view.produtosDisp === 'esgotado' ? i.soldOut : true));
    const foraCount = (st.menuItems || []).filter(i => i.available === false).length;
    const esgCount = (st.menuItems || []).filter(i => i.soldOut && i.available !== false).length;
    const rows = items.map(i => {
      const cost = itemCost(i);
      const price = Number(i.price) || 0;
      const markup = cost ? (price - cost) / cost * 100 : 0;
      const margin = price ? (price - cost) / price * 100 : 0;
      const target = Number(i.targetMarkup) || 0;
      const sugg = cost * (1 + target / 100);
      return { i, cost, price, markup, margin, target, sugg, below: cost > 0 && markup + 0.5 < target };
    });
    const below = rows.filter(r => r.below).length;
    const avgMargin = rows.length ? rows.reduce((s, r) => s + r.margin, 0) / rows.length : 0;
    return `
      <div class="adm-kpis">
        ${kpi('Itens no cardápio', rows.length, `${rows.filter(r => (r.i.composition || []).length).length} com ficha técnica`, 'tag')}
        ${kpi('Margem média', pct(avgMargin), 'Lucro sobre o preço de venda', 'percent')}
        ${kpi('Abaixo da margem desejada', below, below ? 'Revise o preço desses itens' : 'Todos dentro da meta', 'alert', below ? 'tone-warn' : 'tone-ok')}
      </div>
      <div class="adm-note">${I('info', 16)} <span><strong>No cardápio:</strong> desligue para tirar o item do site, do cardápio QR, do tablet e do chat (volta quando religar). Itens cuja ficha técnica não tem estoque no bar aparecem como <strong>Esgotado</strong> automaticamente. <strong>Como funciona:</strong> monte a ficha técnica (ex.: Caipiroska = 60 ml de vodka + 120 g de limão + 30 g de açúcar). O custo vem do custo médio do estoque. Defina o <strong>lucro desejado sobre o custo</strong>: comprou a garrafa por R$ 100 e quer vender por R$ 200 → 100%.</span></div>
      <div class="adm-toolbar">
        ${tabs('produtosDisp', [['todos', 'Todos'], ['esgotado', 'Esgotados agora', esgCount], ['fora', 'Fora do cardápio', foraCount]])}
        <div class="adm-search">${I('search', 16)}<input placeholder="Buscar item" value="${esc(view.produtosQ)}" onchange="ImperadorAdmin.setView('produtosQ', this.value)" /></div>
        <select class="adm-select" onchange="ImperadorAdmin.setView('produtosCat', this.value)"><option value="">Todas as categorias</option>${cats.map(c => `<option value="${esc(c.id)}" ${c.id === view.produtosCat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      </div>
      <div class="adm-card adm-card-flush"><div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>No cardápio</th><th>Item de venda</th><th>Composição</th><th class="r">Custo</th><th class="r">Preço atual</th><th class="r">Lucro s/ custo</th><th class="r">Margem</th><th class="r">Meta</th><th class="r">Preço sugerido</th><th></th></tr></thead>
        <tbody>${rows.map(r => `<tr class="${r.i.available === false ? 'row-off' : r.below ? 'row-warn' : ''}">
          <td>${can('produtos', 'use') ? `<label class="adm-switch" title="${r.i.available === false ? 'Fora do cardápio' : 'No cardápio'}"><input type="checkbox" ${r.i.available !== false ? 'checked' : ''} onchange="ImperadorAdmin.act('item_disponibilidade',{menuItemId:${jsq(r.i.id)},available:this.checked},{close:false})" /><span></span></label>` : (r.i.available === false ? '<span class="adm-pill bad">Fora</span>' : '<span class="adm-pill ok">Sim</span>')}</td>
          <td><strong>${esc(r.i.name)}</strong>${r.i.soldOut && r.i.available !== false ? ' <span class="adm-pill bad">Esgotado</span>' : ''}<small>${esc((cats.find(c => c.id === r.i.categoryId) || {}).name || '')}</small></td>
          <td>${(r.i.composition || []).length ? `<span class="adm-pill info">${(r.i.composition || []).length} insumo(s)</span>` : '<span class="adm-pill">Custo manual</span>'}</td>
          <td class="r">${brl(r.cost)}</td><td class="r"><strong>${brl(r.price)}</strong></td>
          <td class="r ${r.below ? 'bad' : 'ok'}">${pct(r.markup)}</td><td class="r">${pct(r.margin)}</td>
          <td class="r">${pct(r.target)}</td><td class="r">${brl(r.sugg)}</td>
          <td class="r">${can('produtos', 'edit') ? `<button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.openRecipe(${jsq(r.i.id)})">${I('edit', 15)} Ficha & preço</button>` : `<button class="adm-icon-btn" onclick="ImperadorAdmin.openRecipe(${jsq(r.i.id)})">${I('eye', 16)}</button>`}</td>
        </tr>`).join('')}</tbody></table></div></div>`;
  }

  let recipe = null;
  function openRecipe(id) {
    const item = (S().menuItems || []).find(i => i.id === id);
    if (!item) return;
    recipe = { id, composition: JSON.parse(JSON.stringify(item.composition || [])), extraCost: Number(item.extraCost) || 0,
      costPrice: Number(item.costPrice) || 0, targetMarkup: Number(item.targetMarkup) || 0, price: Number(item.price) || 0 };
    const ro = !can('produtos', 'edit');
    openModal({
      title: 'Ficha técnica e preço', subtitle: esc(item.name), icon: 'tag', size: 'xl',
      body: `
        <div class="adm-recipe ${ro ? 'adm-readonly' : ''}">
          <div>
            <div class="adm-section-title"><h4>Composição (o que sai do estoque a cada venda)</h4>
              <button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.rcAdd()">${I('plus', 15)} Insumo</button></div>
            <div id="rcComp">${recipeRows()}</div>
            <div class="adm-form-grid g2">
              <label class="adm-field"><span>Outros custos por unidade (R$)</span><input type="number" min="0" step="0.01" value="${recipe.extraCost}" oninput="ImperadorAdmin.rcSet('extraCost',this.value)" /><small>Copo, guardanapo, gelo, embalagem...</small></label>
              <label class="adm-field"><span>Custo manual (sem ficha técnica)</span><input type="number" min="0" step="0.01" value="${recipe.costPrice}" oninput="ImperadorAdmin.rcSet('costPrice',this.value)" /><small>Usado só quando não há insumos.</small></label>
            </div>
          </div>
          <aside class="adm-price-box" id="rcPrice">${recipePrice()}</aside>
        </div>`,
      footer: ro ? `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Fechar</button>` : `
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.saveRecipe(true)">${I('sparkles', 16)} Salvar com preço sugerido</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.saveRecipe(false)">${I('save', 16)} Salvar</button>`
    });
  }
  function recipeCost() {
    const pm = productMap();
    if (!recipe.composition.length) return recipe.costPrice;
    return recipe.composition.reduce((s, c) => s + compCost(pm[c.productId], Number(c.qty) || 0, c.from), 0) + (Number(recipe.extraCost) || 0);
  }
  function recipeRows() {
    const prods = products();
    const pm = productMap();
    if (!recipe.composition.length) return `<div class="adm-empty sm">${I('layers', 26)}<p>Sem insumos. Adicione os produtos do estoque que este item consome.</p></div>`;
    return `<div class="adm-table-wrap"><table class="adm-table adm-table-edit">
      <thead><tr><th>Insumo do estoque</th><th>Baixa de</th><th class="r">Quantidade</th><th class="r">Custo</th><th></th></tr></thead>
      <tbody>${recipe.composition.map((c, i) => {
        const p = pm[c.productId];
        const unit = p ? (c.from === 'uso' ? p.contentUnit : p.unit) : '';
        return `<tr>
          <td><select onchange="ImperadorAdmin.rcRow(${i},'productId',this.value,true)">${prods.map(x => `<option value="${esc(x.id)}" ${x.id === c.productId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></td>
          <td><select onchange="ImperadorAdmin.rcRow(${i},'from',this.value,true)">
            <option value="uso" ${c.from === 'uso' ? 'selected' : ''}>Bar (uso) — dose em ${esc(p ? p.contentUnit : 'ml')}</option>
            <option value="bar" ${c.from !== 'uso' ? 'selected' : ''}>Bar (venda) — unidade inteira</option></select></td>
          <td class="r"><div class="adm-input-unit"><input type="number" min="0" step="any" value="${esc(c.qty)}" oninput="ImperadorAdmin.rcRow(${i},'qty',this.value)" /><span>${esc(unit)}</span></div></td>
          <td class="r" id="rcCost${i}">${brl(compCost(p, Number(c.qty) || 0, c.from))}</td>
          <td><button class="adm-icon-btn danger" onclick="ImperadorAdmin.rcDel(${i})">${I('trash', 16)}</button></td></tr>`;
      }).join('')}</tbody></table></div>`;
  }
  function recipePrice() {
    const cost = recipeCost();
    const target = Number(recipe.targetMarkup) || 0;
    const sugg = cost * (1 + target / 100);
    const price = Number(recipe.price) || 0;
    const markup = cost ? (price - cost) / cost * 100 : 0;
    const margin = price ? (price - cost) / price * 100 : 0;
    const ro = !can('produtos', 'edit');
    return `
      <div class="adm-price-row"><small>Custo por unidade vendida</small><strong>${brl(cost)}</strong></div>
      <label class="adm-field"><span>Lucro desejado sobre o custo (%)</span><input type="number" min="0" step="1" value="${target}" ${ro ? 'disabled' : ''} oninput="ImperadorAdmin.rcSet('targetMarkup',this.value)" /></label>
      <div class="adm-price-row hl"><small>Preço sugerido</small><strong>${brl(sugg)}</strong>
        ${ro ? '' : `<button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.rcUseSuggested()">Usar</button>`}</div>
      <label class="adm-field"><span>Preço de venda (R$)</span><input type="number" min="0" step="0.01" id="rcPriceInput" value="${price}" ${ro ? 'disabled' : ''} oninput="ImperadorAdmin.rcSet('price',this.value)" /></label>
      <div class="adm-price-grid">
        <div><small>Lucro por unidade</small><strong class="${price - cost >= 0 ? 'ok' : 'bad'}">${brl(price - cost)}</strong></div>
        <div><small>Lucro s/ custo</small><strong class="${markup + 0.5 >= target ? 'ok' : 'bad'}">${pct(markup)}</strong></div>
        <div><small>Margem s/ venda</small><strong>${pct(margin)}</strong></div>
      </div>`;
  }
  function rcRefresh(rows) {
    if (rows) document.getElementById('rcComp').innerHTML = recipeRows();
    const pb = document.getElementById('rcPrice');
    if (!pb) return;
    const focusId = document.activeElement && document.activeElement.closest('#rcPrice') ? document.activeElement : null;
    const caret = focusId ? [focusId.selectionStart, focusId.oninput && focusId.getAttribute('oninput')] : null;
    pb.innerHTML = recipePrice();
    if (caret) {
      const el = [...pb.querySelectorAll('input')].find(x => x.getAttribute('oninput') === caret[1]);
      if (el) { el.focus(); try { el.setSelectionRange(caret[0], caret[0]); } catch (e) { /* number */ } }
    }
  }
  function rcSet(k, v) { recipe[k] = Number(v) || 0; rcRefresh(false); }
  function rcRow(i, k, v, rerow) {
    recipe.composition[i][k] = k === 'qty' ? Number(v) : v;
    if (!rerow) {
      const p = productMap()[recipe.composition[i].productId];
      const cell = document.getElementById('rcCost' + i);
      if (cell) cell.textContent = brl(compCost(p, Number(recipe.composition[i].qty) || 0, recipe.composition[i].from));
    }
    rcRefresh(!!rerow);
  }
  function rcAdd() {
    const first = products()[0];
    if (!first) { A().showToast('Cadastre produtos no Estoque primeiro.', 'danger'); return; }
    recipe.composition.push({ productId: first.id, qty: Number(first.content) > 1 ? 50 : 1, from: Number(first.content) > 1 ? 'uso' : 'bar' });
    rcRefresh(true);
  }
  function rcDel(i) { recipe.composition.splice(i, 1); rcRefresh(true); }
  function rcUseSuggested() { recipe.price = Math.round(recipeCost() * (1 + (Number(recipe.targetMarkup) || 0) / 100) * 100) / 100; rcRefresh(false); }
  function saveRecipe(applySuggested) {
    act('preco_salvar', { menuItemId: recipe.id, composition: recipe.composition, extraCost: recipe.extraCost, costPrice: recipe.costPrice,
      targetMarkup: recipe.targetMarkup, price: recipe.price, applySuggested: !!applySuggested });
  }

  // --------------------------------------------------------------------------
  // MÓDULO: VENDAS (PDV + pedidos)
  // --------------------------------------------------------------------------
  function mVendas() {
    const st = S();
    const all = validOrders().concat((st.orders || []).filter(o => o.orderStatus === 'cancelado'));
    const ownOnly = can('vendas', 'use') && !can('vendas', 'edit') && !can('comissoes');
    let list = (st.orders || []).filter(o => inPeriod(o, view.vendasPeriodo));
    if (view.vendas === 'abertos') list = list.filter(o => o.orderStatus !== 'cancelado' && (o.paymentStatus !== 'pago' || o.orderStatus !== 'entregue'));
    if (view.vendas === 'cancelados') list = list.filter(o => o.orderStatus === 'cancelado');
    if (view.vendasVendedor) list = list.filter(o => (o.sellerId || '') === (view.vendasVendedor === '_none' ? '' : view.vendasVendedor));
    const valid = list.filter(o => o.orderStatus !== 'cancelado');
    const total = valid.reduce((s, o) => s + (Number(o.total) || 0), 0);
    const calls = (st.waiterCalls || []).filter(c => c.status === 'pendente');
    const sellers = [...new Map(all.filter(o => o.sellerId).map(o => [o.sellerId, o.sellerName])).entries()];
    const mineMonth = me() ? validOrders().filter(o => o.sellerId === me().id && orderDay(o).slice(0, 7) === thisMonth()) : [];
    const mineToday = mineMonth.filter(o => orderDay(o) === today());
    const myPct = me() ? sellerPct(me().id) : 0;
    return `
      ${can('vendas', 'use') && me() ? `<div class="adm-kpis">
        ${kpi('Minhas vendas hoje', brl(mineToday.reduce((s, o) => s + (Number(o.total) || 0), 0)), `${mineToday.length} pedido(s)`, 'cart')}
        ${kpi('Minhas vendas no mês', brl(mineMonth.reduce((s, o) => s + (Number(o.total) || 0), 0)), `${mineMonth.length} pedido(s)`, 'calendar')}
        ${kpi('Minha comissão no mês', brl(mineMonth.reduce((s, o) => s + (Number(o.subtotal) || 0), 0) * myPct / 100), `${pct(myPct)} sobre os itens`, 'percent', 'tone-gold')}
        ${kpi('Total listado', brl(total), `${valid.length} pedido(s) no filtro`, 'receipt')}
      </div>` : ''}
      ${view.vendas !== 'chat' ? chamadosHoje() : ''}
      ${view.vendas === 'chat' ? `<div class="adm-toolbar">${tabs('vendas', [['abertos', 'Em aberto'], ['todos', 'Todos'], ['cancelados', 'Cancelados'], ['chat', 'Chat de pedidos', counts().chats]])}</div>${vendasChat()}` : `
      <div class="adm-toolbar">
        ${tabs('vendas', [['abertos', 'Em aberto'], ['todos', 'Todos'], ['cancelados', 'Cancelados'], ['chat', 'Chat de pedidos', counts().chats]])}
        <div class="adm-toolbar-right">
          <select class="adm-select" onchange="ImperadorAdmin.setView('vendasPeriodo', this.value)">${[['hoje', 'Hoje'], ['7d', 'Últimos 7 dias'], ['mes', 'Este mês'], ['tudo', 'Tudo']].map(([v, l]) => `<option value="${v}" ${view.vendasPeriodo === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          ${!ownOnly && sellers.length ? `<select class="adm-select" onchange="ImperadorAdmin.setView('vendasVendedor', this.value)"><option value="">Todos os vendedores</option><option value="_none" ${view.vendasVendedor === '_none' ? 'selected' : ''}>Administração (site)</option>${sellers.map(([id, n]) => `<option value="${esc(id)}" ${view.vendasVendedor === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : ''}
          ${can('vendas', 'use') ? `<button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.openPdv()">${I('plus', 16)} Nova venda</button>` : ''}
        </div>
      </div>
      <div class="adm-card adm-card-flush">${list.length ? `<div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>Pedido</th><th>Mesa / cliente</th><th>Vendedor</th><th>Itens</th><th class="r">Total</th><th>Pagamento</th><th>Preparo</th><th></th></tr></thead>
        <tbody>${list.map(o => {
          const mine = !o.sellerId || (me() && o.sellerId === me().id);
          const canChange = o.orderStatus !== 'cancelado' && (can('vendas', 'edit') || (can('vendas', 'use') && mine));
          return `<tr class="${o.orderStatus === 'cancelado' ? 'row-off' : ''}">
            <td><strong>${esc(o.id)}</strong><small>${fmtDate(o.ts || o.createdAt)}</small></td>
            <td>${esc(o.tableId || '—')}${o.customerName ? `<small>${esc(o.customerName)}</small>` : ''}</td>
            <td>${o.sellerName ? esc(o.sellerName) : '<span class="muted">Administração</span>'}</td>
            <td><small class="clip">${(o.items || []).map(l => `${l.qty}× ${esc(l.name)}`).join(', ')}</small></td>
            <td class="r"><strong>${brl(o.total)}</strong></td>
            <td>${statusPill(o.paymentStatus)}<small>${esc(o.paymentMethod || '')}</small></td>
            <td>${canChange ? `<select class="adm-select sm" onchange="ImperadorAdmin.act('pedido_atualizar',{id:${jsq(o.id)},orderStatus:this.value},{close:false})">
              ${['recebido', 'preparando', 'pronto', 'entregue'].map(s => `<option value="${s}" ${o.orderStatus === s ? 'selected' : ''}>${s.charAt(0).toUpperCase() + s.slice(1)}</option>`).join('')}</select>` : statusPill(o.orderStatus)}</td>
            <td class="r nowrap">
              <button class="adm-btn adm-btn-ghost adm-btn-sm" title="Ver os itens, valores, data e hora" onclick="ImperadorAdmin.viewOrder(${jsq(o.id)})">${I('eye', 15)} Visualizar</button>
              ${canChange && o.paymentStatus !== 'pago' ? `<button class="adm-btn adm-btn-ok adm-btn-sm" onclick="ImperadorAdmin.openPay(${jsq(o.id)})">${I('money', 15)} Receber</button>` : ''}
            </td></tr>`;
        }).join('')}</tbody></table></div>` : empty('cart', 'Nenhum pedido neste filtro')}</div>`}`;
  }

  function vendasChat() {
    const chats = (S().chats || []).slice().sort((a, b) => (a.status === 'aberto') === (b.status === 'aberto')
      ? String(b.updatedAt).localeCompare(String(a.updatedAt)) : (a.status === 'aberto' ? -1 : 1));
    if (!chats.length) return `<div class="adm-card">${empty('chat', 'Nenhuma conversa ainda', 'Os clientes pedem pelo botão “Pedir pelo chat” no site, no cardápio e no tablet. As conversas aparecem aqui na hora.')}</div>`;
    const sel = chats.find(c => c.id === view.chatSel) || chats[0];
    const orders = (S().orders || []).filter(o => (sel.orderIds || []).includes(o.id));
    const label = { cliente: sel.name, bot: 'Assistente', atendente: '' };
    return `
      <div class="adm-chat">
        <aside class="adm-chat-list">${chats.map(c => {
          const last = (c.messages || []).filter(m => m.from !== 'bot').slice(-1)[0] || (c.messages || []).slice(-1)[0] || {};
          return `<button class="${c.id === sel.id ? 'active' : ''} ${c.status !== 'aberto' ? 'closed' : ''}" onclick="ImperadorAdmin.chatOpen(${jsq(c.id)})">
            <span class="adm-avatar sm">${esc((c.name || '?').charAt(0).toUpperCase())}</span>
            <div><strong>${esc(c.name)} <small>· ${esc(c.table)}</small></strong><p>${esc(last.text || '')}</p></div>
            <span class="adm-chat-meta"><time>${String(c.updatedAt || '').slice(11, 16)}</time>${c.unreadStaff ? `<span class="adm-badge warn">${c.unreadStaff}</span>` : ''}</span>
          </button>`;
        }).join('')}</aside>
        <section class="adm-chat-main">
          <header>
            <div><strong>${esc(sel.name)}</strong><small>${esc(sel.table)} · início ${fmtDate(sel.createdAt)}${sel.status !== 'aberto' ? ' · encerrada' : ''}</small></div>
            ${sel.status === 'aberto' ? `<button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.chatClose(${jsq(sel.id)})">${I('check-circle', 15)} Encerrar atendimento</button>` : ''}
          </header>
          ${orders.length ? `<div class="adm-chat-orders">${orders.map(o => `
            <div class="adm-chat-order"><div><strong>${esc(o.id)}</strong><small>${(o.items || []).map(l => `${l.qty}× ${esc(l.name)}`).join(', ')}</small></div>
              <strong>${brl(o.total)}</strong>${statusPill(o.orderStatus === 'cancelado' ? 'cancelado' : o.paymentStatus)}
              <button class="adm-btn adm-btn-ghost adm-btn-sm" title="Ver os itens, valores, data e hora" onclick="ImperadorAdmin.viewOrder(${jsq(o.id)})">${I('eye', 15)} Visualizar</button>
              ${o.paymentStatus !== 'pago' && o.orderStatus !== 'cancelado' ? `<button class="adm-btn adm-btn-ok adm-btn-sm" onclick="ImperadorAdmin.openPay(${jsq(o.id)})">${I('money', 15)} Cobrar</button>` : ''}
            </div>`).join('')}</div>` : ''}
          <div class="adm-chat-msgs" id="admChatMsgs">${(sel.messages || []).map(m => `
            <div class="adm-cmsg ${m.from}">
              <span>${esc(m.from === 'atendente' ? (m.userName || 'Atendente') : label[m.from])} · ${String(m.at || '').slice(11, 16)}</span>
              <p>${esc(m.text)}${m.orderId ? ` <b>${esc(m.orderId)}</b>` : ''}</p>
              ${m.proposal ? `<small>${m.proposal.map(i => `${i.qty}× ${esc(i.name)}`).join(', ')}</small>` : ''}
            </div>`).join('')}</div>
          ${sel.status === 'aberto' ? `<form class="adm-chat-reply" onsubmit="event.preventDefault(); ImperadorAdmin.chatSend(${jsq(sel.id)})">
            <input id="admChatText" maxlength="400" placeholder="Responder ${esc(sel.name)}... (ex.: Já estou levando!)" autocomplete="off" />
            <button class="adm-btn adm-btn-primary" type="submit">${I('send', 16)} Enviar</button>
          </form>` : ''}
        </section>
      </div>`;
  }
  function chatOpen(id) {
    view.chatSel = id;
    const c = (S().chats || []).find(x => x.id === id);
    if (c && c.unreadStaff) act('chat_responder', { chatId: id, text: '' }, { close: false, silent: true });
    else rerender();
  }
  function chatSend(id) {
    const text = val('admChatText').trim();
    if (!text) return;
    view.chatSel = id;
    act('chat_responder', { chatId: id, text }, { close: false, silent: true });
  }
  async function chatClose(id) {
    if (await ImperadorUI.ask('Encerrar este atendimento? O cliente verá uma mensagem de despedida.')) act('chat_responder', { chatId: id, text: '', close: true }, { close: false });
  }

  function viewOrder(id) {
    const o = (S().orders || []).find(x => x.id === id);
    if (!o) return;
    const showCost = o.costTotal != null;
    const itens = o.items || [];
    const [dia, hora] = fmtDate(String(o.ts || o.createdAt || '').replace(' ', 'T')).split(' ');
    const cardapio = new Map((S().menuItems || []).map(x => [x.id, x]));
    const linha = (l) => {
      const c = cardapio.get(l.itemId) || {}, desc = l.description || c.description || '';
      return `<tr>
        <td><div class="adm-venda-item"><img src="${esc(c.image || '/img/logo-imperador-sm.webp')}" alt="" onerror="this.onerror=null;this.src='/img/logo-imperador-sm.webp'" />
          <div><strong>${esc(l.name)}</strong>${desc ? `<small>${esc(desc)}</small>` : ''}${l.notes ? `<small class="obs">Obs.: ${esc(l.notes)}</small>` : ''}</div></div></td>
        <td class="r">${l.qty}</td><td class="r nowrap">${brl(l.price)}</td>${showCost ? `<td class="r nowrap">${brl((Number(l.costPrice) || 0) * l.qty)}</td>` : ''}<td class="r nowrap"><strong>${brl(l.price * l.qty)}</strong></td></tr>`;
    };
    openModal({
      title: `Pedido ${esc(o.id)}`, subtitle: `${esc(o.tableId || '')} · ${dia}${hora ? ' às ' + hora : ''}`, icon: 'receipt', size: 'lg',
      body: `
        <div class="adm-detail-grid">
          <div><small>Data e hora da compra</small><strong>${dia}</strong><strong>${hora || ''}</strong></div>
          <div><small>Vendedor</small>${can('vendas', 'edit') && o.orderStatus !== 'cancelado' ? `<select class="adm-select sm adm-vend-sel" onchange="ImperadorAdmin.passarVenda(${jsq(o.id)}, this.value)">
            <option value="">Administração</option>${vendedores().map(u => `<option value="${esc(u.id)}" ${o.sellerId === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
            ${o.sellerId && !vendedores().some(u => u.id === o.sellerId) ? `<option value="${esc(o.sellerId)}" selected>${esc(o.sellerName || '')}</option>` : ''}</select>` : `<strong>${esc(o.sellerName || 'Administração')}</strong>`}<small>${esc(o.source || '')}${!o.sellerId && can('vendas', 'edit') ? ' · pode passar para um vendedor' : ''}</small></div>
          <div><small>Pagamento</small>${statusPill(o.paymentStatus)}<small>${esc(o.paymentMethod || '')}</small></div>
          <div><small>Preparo</small>${statusPill(o.orderStatus)}</div>
        </div>
        ${o.delivery ? entregaBloco(o) : ''}
        <div class="adm-section-title"><h4>O que foi vendido <small>${itens.reduce((n, l) => n + (Number(l.qty) || 0), 0)} item(ns)</small></h4></div>
        <div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Item</th><th class="r">Qtd.</th><th class="r">Valor de cada</th>${showCost ? '<th class="r">Custo</th>' : ''}<th class="r">Total</th></tr></thead>
        <tbody>${itens.map(linha).join('')}</tbody></table></div>
        <div class="adm-summary">
          <div><small>Soma dos itens</small><strong>${brl(o.subtotal)}</strong></div>
          <div class="adm-taxa"><small>Taxa de serviço</small><strong>${brl(o.serviceFee)}</strong>${o.orderStatus !== 'cancelado' && o.paymentStatus !== 'pago' && can('vendas', 'use') ? `
            <button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.taxaPedido(${jsq(o.id)}, ${Number(o.serviceFee) > 0 ? 'false' : 'true'})">${Number(o.serviceFee) > 0 ? `${I('x', 14)} Tirar a taxa` : `${I('plus', 14)} Colocar ${Number((S().settings || {}).serviceFeePercent) || 10}%`}</button>` : ''}</div>
          ${o.delivery ? `<div><small>Entrega</small><strong>${o.delivery.status === 'aguardando_taxa' ? '<span class="muted">a definir</span>' : brl(o.deliveryFee)}</strong></div>` : ''}
          <div><small>Total</small><strong>${brl(o.total)}</strong></div>
          ${showCost ? `<div class="ok"><small>Lucro bruto</small><strong>${brl((Number(o.subtotal) || 0) - (Number(o.costTotal) || 0))}</strong></div>` : ''}
        </div>
        ${o.paymentStatus === 'pago' && o.paidBy ? `<div class="adm-note">${I('check-circle', 16)} <span>Recebido por <strong>${esc(o.paidBy)}</strong> em ${fmtDate(String(o.paidAt).slice(0, 16))} · ${esc(o.paymentMethod || '')}</span></div>` : ''}
        ${(o.paymentHistory || []).map(h => `<div class="adm-note warn">${I('refresh', 16)} <span>Pagamento reaberto por ${esc(h.by)} em ${fmtDate(String(h.at).slice(0, 16))}: ${esc(h.reason)}</span></div>`).join('')}
        ${o.cancelReason ? `<div class="adm-note bad">${I('x-circle', 16)} Cancelado por ${esc(o.cancelledBy)}: ${esc(o.cancelReason)}</div>` : ''}`,
      footer: `${can('vendas', 'edit') && o.orderStatus !== 'cancelado' ? `<button class="adm-btn adm-btn-danger-ghost" onclick="ImperadorAdmin.cancelOrder(${jsq(o.id)})">${I('x-circle', 16)} Cancelar pedido</button>${o.paymentStatus === 'pago' ? `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.reopenPay(${jsq(o.id)})">${I('refresh', 16)} Reabrir pagamento</button>` : ''}<span class="gm-foot-space"></span>` : ''}
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Fechar</button>`
    });
  }
  // Entrega: endereço, pagamento, troco, taxa e mensagem pronta para o WhatsApp do cliente
  const brlTxt = (v) => 'R$ ' + (Number(v) || 0).toFixed(2).replace('.', ',');
  function entregaTexto(o) {
    const d = o.delivery || {}, total = Number(o.total) || 0;
    let pag = d.payment || o.paymentMethod || '';
    if (pag === 'Dinheiro') pag += Number(d.changeFor) >= total && total > 0 ? ` (troco para ${brlTxt(d.changeFor)}: levamos ${brlTxt(d.changeFor - total)} de troco)` : Number(d.changeFor) ? ` (troco para ${brlTxt(d.changeFor)})` : ' (sem troco)';
    return `Olá, ${o.customerName || ''}! Aqui é do ${(S().settings || {}).brandName || 'Imperador Lounge Bar'}.\n`
      + `Seu pedido ${o.id}: ${(o.items || []).map(l => `${l.qty}x ${l.name}`).join(', ')}.\n`
      + `Itens ${brlTxt(o.subtotal)} + entrega ${brlTxt(o.deliveryFee)} = total ${brlTxt(total)}.\n`
      + `Pagamento: ${pag}.\nEndereço: ${d.address || ''}${d.reference ? ' (' + d.reference + ')' : ''}.\nJá estamos preparando!`;
  }
  function entregaWa(o) {
    const n = String((o.delivery || {}).phone || '').replace(/\D/g, '');
    return n ? `https://wa.me/${n.length <= 11 ? '55' + n : n}?text=${encodeURIComponent(entregaTexto(o))}` : '';
  }
  function entregaBloco(o) {
    const d = o.delivery, pode = o.orderStatus !== 'cancelado' && o.paymentStatus !== 'pago' && can('vendas', 'use');
    const aguardando = d.status === 'aguardando_taxa', wa = entregaWa(o);
    return `<div class="adm-entrega ${aguardando ? 'aguardando' : ''}">
      <div class="adm-entrega-info">
        <div><small>${I('truck', 14)} Entregar em</small><strong>${esc(d.address || '')}</strong>${d.reference ? `<small>${esc(d.reference)}</small>` : ''}</div>
        <div><small>${I('whatsapp', 14)} WhatsApp</small><strong>${esc(d.phone || '')}</strong></div>
        <div><small>${I('money', 14)} Pagamento</small><strong>${esc(d.payment || '')}</strong>${d.payment === 'Dinheiro' ? `<small>${d.changeFor ? 'Troco para ' + brl(d.changeFor) : 'Não precisa de troco'}</small>` : ''}</div>
      </div>
      ${pode ? `<div class="adm-entrega-taxa">
        <label><span>Taxa de entrega (R$)</span><input id="entTaxa" class="adm-select" type="number" min="0" max="500" step="0.5" value="${aguardando ? '' : esc(o.deliveryFee)}" placeholder="Ex.: 8" /></label>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.entregaTaxa(${jsq(o.id)})">${I('check', 16)} ${aguardando ? 'Definir e avisar o cliente' : 'Atualizar a taxa'}</button>
        ${!aguardando && wa ? `<a class="adm-btn adm-btn-ok" href="${esc(wa)}" target="_blank" rel="noopener">${I('whatsapp', 16)} Enviar no WhatsApp</a>` : ''}
      </div>` : ''}
      ${aguardando ? `<small class="adm-entrega-nota">O cliente está aguardando o valor da entrega. Assim que você definir, ele vê o total no chat${wa ? ' e você pode mandar no WhatsApp dele' : ''}.</small>`
        : `<small class="adm-entrega-nota">${I('check', 13)} Taxa definida por ${esc(d.feeBy || '')}. O cliente já viu o total no chat.</small>`}
    </div>`;
  }
  async function entregaTaxa(id) {
    const v = (document.getElementById('entTaxa') || {}).value;
    if (v === '' || v == null) { A().showToast('Informe a taxa de entrega (pode ser 0).', 'danger'); return; }
    const r = await act('entrega_taxa', { id, fee: Number(String(v).replace(',', '.')) }, { close: false });
    if (r) viewOrder(id);
  }
  async function passarVenda(id, sellerId) {
    await act('pedido_atualizar', { id, sellerId }, { close: false });
    viewOrder(id);
  }
  async function taxaPedido(id, on) {
    await act('pedido_atualizar', { id, serviceFee: on }, { close: false });
    viewOrder(id);
  }
  async function cancelOrder(id) {
    const reason = await ImperadorUI.input('Motivo do cancelamento (o estoque será estornado):');
    if (reason) act('pedido_atualizar', { id, cancel: true, reason });
  }
  function openPay(id) {
    const o = (S().orders || []).find(x => x.id === id);
    openModal({
      title: 'Receber pagamento', subtitle: `${esc(o.id)} · ${brl(o.total)}`, icon: 'money', size: 'md',
      body: `<div class="adm-paygrid">${['PIX', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito'].map((m, i) => `
        <label class="adm-route"><input type="radio" name="payM" value="${m}" ${i === 0 ? 'checked' : ''} /><div><strong>${I(m === 'PIX' ? 'pix' : m === 'Dinheiro' ? 'money' : 'card', 18)} ${m}</strong></div></label>`).join('')}</div>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-ok" onclick="ImperadorAdmin.act('pedido_atualizar',{id:${jsq(o.id)},paymentStatus:'pago',paymentMethod:document.querySelector('input[name=payM]:checked').value})">${I('check', 16)} Confirmar recebimento</button>`
    });
  }

  // PDV
  let pdv = null;
  function openPdv() {
    const st = S();
    pdv = { cart: [], table: (st.tables || [])[0] ? st.tables[0].id : 'Balcão', customer: '', payment: 'PIX', fee: !!(st.settings || {}).enableServiceFeeByDefault, paid: true, cat: '' };
    openModal({
      title: 'Nova venda', subtitle: `Vendedor: ${esc(me().name)}`, icon: 'cart', size: 'xl',
      body: `<div class="adm-pdv">
        <div class="adm-pdv-items">
          <div class="adm-toolbar">
            <div class="adm-search">${I('search', 16)}<input id="pdvQ" placeholder="Buscar item" oninput="ImperadorAdmin.pdvFilter()" /></div>
            <select class="adm-select" id="pdvCat" onchange="ImperadorAdmin.pdvFilter()"><option value="">Todas</option>${(st.categories || []).map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>
          </div>
          <div class="adm-pdv-grid">${(st.menuItems || []).map(i => `
            <button class="adm-pdv-item" data-cat="${esc(i.categoryId)}" data-q="${esc(i.name.toLowerCase())}" onclick="ImperadorAdmin.pdvAdd(${jsq(i.id)})">
              <span class="adm-pdv-img" style="background-image:url(${jsq(i.image || '')})"></span>
              <span class="adm-pdv-name">${esc(i.name)}</span><strong>${brl(i.price)}</strong>
            </button>`).join('')}</div>
        </div>
        <aside class="adm-pdv-cart" id="pdvCart">${pdvCart()}</aside>
      </div>`
    });
  }
  function pdvFilter() {
    const q = val('pdvQ').toLowerCase(); const c = val('pdvCat');
    document.querySelectorAll('.adm-pdv-item').forEach(b => { b.style.display = (!q || b.dataset.q.includes(q)) && (!c || b.dataset.cat === c) ? '' : 'none'; });
  }
  function pdvCart() {
    const st = S();
    const sub = pdv.cart.reduce((s, l) => s + l.price * l.qty, 0);
    const fee = pdv.fee ? sub * (Number((st.settings || {}).serviceFeePercent) || 10) / 100 : 0;
    return `
      <h4>Pedido</h4>
      <div class="adm-pdv-lines">${pdv.cart.length ? pdv.cart.map((l, i) => `
        <div class="adm-pdv-line"><div><strong>${esc(l.name)}</strong><small>${brl(l.price)}</small></div>
          <div class="adm-qty"><button onclick="ImperadorAdmin.pdvQty(${i},-1)">${I('minus', 14)}</button><span>${l.qty}</span><button onclick="ImperadorAdmin.pdvQty(${i},1)">${I('plus', 14)}</button></div></div>`).join('')
        : `<div class="adm-empty sm">${I('cart', 26)}<p>Toque nos itens para adicionar.</p></div>`}</div>
      <div class="adm-form">
        <label class="adm-field"><span>Mesa</span><select onchange="ImperadorAdmin.pdvSet('table',this.value)"><option>Balcão</option>${(st.tables || []).map(t => `<option ${pdv.table === t.id ? 'selected' : ''}>${esc(t.id)}</option>`).join('')}</select></label>
        <label class="adm-field"><span>Cliente (opcional)</span><input value="${esc(pdv.customer)}" oninput="ImperadorAdmin.pdvSet('customer',this.value,true)" /></label>
        <label class="adm-field"><span>Forma de pagamento</span><select onchange="ImperadorAdmin.pdvSet('payment',this.value)">${['PIX', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito'].map(m => `<option ${pdv.payment === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
        <label class="adm-check"><input type="checkbox" ${pdv.fee ? 'checked' : ''} onchange="ImperadorAdmin.pdvSet('fee',this.checked)" /> Taxa de serviço (${(st.settings || {}).serviceFeePercent || 10}%)</label>
        <label class="adm-check"><input type="checkbox" ${pdv.paid ? 'checked' : ''} onchange="ImperadorAdmin.pdvSet('paid',this.checked)" /> Pagamento já recebido</label>
      </div>
      <div class="adm-pdv-total"><div><small>Itens</small><span>${brl(sub)}</span></div><div><small>Serviço</small><span>${brl(fee)}</span></div><div class="big"><small>Total</small><strong>${brl(sub + fee)}</strong></div></div>
      <button class="adm-btn adm-btn-primary adm-btn-block" ${pdv.cart.length ? '' : 'disabled'} onclick="ImperadorAdmin.pdvFinish()">${I('check', 16)} Finalizar venda</button>`;
  }
  function pdvRender() { const c = document.getElementById('pdvCart'); if (c) c.innerHTML = pdvCart(); }
  function pdvAdd(id) {
    const it = (S().menuItems || []).find(i => i.id === id);
    if (!it) return;
    const l = pdv.cart.find(x => x.itemId === id);
    if (l) l.qty++; else pdv.cart.push({ itemId: id, name: it.name, price: Number(it.price) || 0, qty: 1 });
    pdvRender();
  }
  function pdvQty(i, d) { pdv.cart[i].qty += d; if (pdv.cart[i].qty < 1) pdv.cart.splice(i, 1); pdvRender(); }
  function pdvSet(k, v, silent) { pdv[k] = v; if (!silent) pdvRender(); }
  function pdvFinish() {
    act('venda_criar', { tableId: pdv.table, customerName: pdv.customer, paymentMethod: pdv.payment, serviceFee: pdv.fee, paid: pdv.paid,
      items: pdv.cart.map(l => ({ itemId: l.itemId, qty: l.qty })) });
  }

  // --------------------------------------------------------------------------
  // MÓDULO: VENDEDORES & COMISSÕES
  // --------------------------------------------------------------------------
  // quem pode receber uma venda: usuários ativos com acesso a Vendas
  function vendedores() {
    return (meta.users || []).filter(u => u.active && (u.isAdmin || ((u.permissions || {}).vendas && u.permissions.vendas !== 'none' && u.permissions.vendas !== 'view')))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }
  function sellerStats(month, filtro) {
    const map = {};
    validOrders().filter(filtro || (o => orderDay(o).slice(0, 7) === month)).forEach(o => {
      const id = o.sellerId || '';
      const s = map[id] = map[id] || { id, name: o.sellerName || 'Administração (vendas do site)', orders: 0, subtotal: 0, total: 0, items: 0, days: {}, products: {} };
      s.orders++; s.subtotal += Number(o.subtotal) || 0; s.total += Number(o.total) || 0;
      const d = orderDay(o);
      s.days[d] = s.days[d] || { orders: 0, subtotal: 0 };
      s.days[d].orders++; s.days[d].subtotal += Number(o.subtotal) || 0;
      (o.items || []).forEach(l => {
        s.items += Number(l.qty) || 0;
        const k = l.itemId || l.name;
        s.products[k] = s.products[k] || { name: l.name, qty: 0, total: 0 };
        s.products[k].qty += Number(l.qty) || 0; s.products[k].total += (Number(l.price) || 0) * (Number(l.qty) || 0);
      });
    });
    meta.users.filter(u => u.active && (u.permissions || {}).vendas && u.permissions.vendas !== 'none' && !map[u.id]).forEach(u => {
      map[u.id] = { id: u.id, name: u.name, orders: 0, subtotal: 0, total: 0, items: 0, days: {}, products: {} };
    });
    return Object.values(map).map(s => Object.assign(s, { pct: sellerPct(s.id), commission: s.subtotal * sellerPct(s.id) / 100 }))
      .sort((a, b) => b.subtotal - a.subtotal);
  }
  function monthOptions(key) {
    const opts = [];
    const d = new Date();
    for (let i = 0; i < 12; i++) {
      const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
      const ym = `${x.getFullYear()}-${pad(x.getMonth() + 1)}`;
      opts.push(`<option value="${ym}" ${view[key] === ym ? 'selected' : ''}>${monthLabel(ym)}</option>`);
    }
    return `<select class="adm-select" onchange="ImperadorAdmin.setView('${key}', this.value)">${opts.join('')}</select>`;
  }

  // Ranking dos vendedores: hoje, nesta semana (segunda a hoje) e no mês
  function inicioSemana() {
    const d = new Date(), x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7);
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  }
  function rankingVendedores() {
    const per = view.rankPeriodo || 'hoje';
    const filtro = per === 'hoje' ? (o => orderDay(o) === today())
      : per === 'semana' ? (o => { const d = orderDay(o); return d >= inicioSemana() && d <= today(); })
      : (o => orderDay(o).slice(0, 7) === thisMonth());
    const stats = sellerStats(null, filtro).filter(s => s.orders || s.id);
    const vend = stats.filter(s => s.id), adm = stats.find(s => !s.id);
    const top = vend.filter(s => s.subtotal > 0)[0];
    const nome = { hoje: 'do dia', semana: 'da semana', mes: 'do mês' }[per];
    return `<div class="adm-card adm-ranking">
      <div class="adm-card-head"><h3>${I('trophy', 18)} Vendedor que mais vendeu</h3>
        ${tabs('rankPeriodo', [['hoje', 'Hoje'], ['semana', 'Semana'], ['mes', 'Mês']])}</div>
      ${top ? `<div class="adm-rank-top"><span class="adm-rank-medal">${I('trophy', 26)}</span>
        <div><small>Destaque ${nome}</small><strong>${esc(top.name)}</strong></div>
        <div><small>Vendeu</small><strong>${brl(top.subtotal)}</strong><small>${top.orders} pedido(s)</small></div>
        <div class="ok"><small>Comissão</small><strong>${brl(top.commission)}</strong><small>${pct(top.pct)}</small></div></div>`
        : `<p class="adm-muted-txt">Nenhuma venda de vendedor ${nome} ainda.</p>`}
      ${stats.length ? `<div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>#</th><th>Vendedor</th><th class="r">Pedidos</th><th class="r">Vendido</th><th class="r">Comissão</th></tr></thead>
        <tbody>${vend.map((s, i) => `<tr><td>${i + 1}º</td><td><strong>${esc(s.name)}</strong></td><td class="r">${s.orders}</td>
          <td class="r"><strong>${brl(s.subtotal)}</strong></td><td class="r ok">${brl(s.commission)} <small>${pct(s.pct)}</small></td></tr>`).join('')}
          ${adm ? `<tr class="adm-rank-adm"><td>—</td><td><strong>Administração</strong><small>vendas diretas pelo site, sem comissão</small></td><td class="r">${adm.orders}</td>
          <td class="r"><strong>${brl(adm.subtotal)}</strong></td><td class="r">—</td></tr>` : ''}</tbody></table></div>` : ''}
      <small class="adm-rank-nota">Vendido = soma dos itens, sem a taxa de serviço. As vendas do site ficam com a Administração; para passar uma para um vendedor, abra o pedido em Vendas.</small>
    </div>`;
  }

  function mComissoes() {
    const stats = sellerStats(view.comissoesMes);
    const tot = stats.reduce((s, x) => s + x.subtotal, 0);
    const com = stats.reduce((s, x) => s + x.commission, 0);
    const best = stats.filter(s => s.id && s.subtotal > 0)[0];
    const rule = commissionRule();
    const editRule = can('comissoes', 'edit');
    return `
      <div class="adm-card adm-rule">
        <div class="adm-rule-text"><h3>${I('percent', 18)} Regra de comissão</h3>
          <p>${rule.mode === 'unica' ? `Todos os vendedores recebem <strong>${pct(rule.percent)}</strong> sobre os itens vendidos.` : 'Cada vendedor tem o seu próprio percentual, definido em IAM → Usuários.'}</p></div>
        ${editRule ? `<div class="adm-rule-form">
          <label class="adm-route"><input type="radio" name="cmMode" value="unica" ${rule.mode === 'unica' ? 'checked' : ''} onchange="document.getElementById('cmPct').disabled=false" /><div><strong>Igual para todos</strong></div></label>
          <label class="adm-route"><input type="radio" name="cmMode" value="individual" ${rule.mode !== 'unica' ? 'checked' : ''} onchange="document.getElementById('cmPct').disabled=true" /><div><strong>Individual por vendedor</strong></div></label>
          <div class="adm-input-unit"><input id="cmPct" class="adm-select" type="number" min="0" max="100" step="0.1" value="${esc(rule.percent)}" ${rule.mode !== 'unica' ? 'disabled' : ''} style="width:90px" /><span>%</span></div>
          <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.act('comissao_config',{mode:document.querySelector('input[name=cmMode]:checked').value,percent:document.getElementById('cmPct').value},{close:false})">${I('save', 16)} Salvar regra</button>
        </div>` : ''}
      </div>
      ${rankingVendedores()}
      <div class="adm-toolbar"><div class="adm-toolbar-left">${I('calendar', 18)} ${monthOptions('comissoesMes')}</div></div>
      <div class="adm-kpis">
        ${kpi('Vendido no mês', brl(tot), `${stats.reduce((s, x) => s + x.orders, 0)} pedidos`, 'cart')}
        ${kpi('Comissões a pagar', brl(com), 'Calculadas sobre os itens (sem taxa de serviço)', 'percent', 'tone-gold')}
        ${kpi('Destaque do mês', best ? esc(best.name) : '—', best ? brl(best.subtotal) : '', 'trophy')}
      </div>
      <div class="adm-card adm-card-flush">${stats.length ? `<div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>Vendedor</th><th class="r">Pedidos</th><th class="r">Itens</th><th class="r">Vendido (itens)</th><th class="r">Ticket médio</th><th class="r">Comissão %</th><th class="r">Comissão R$</th><th></th></tr></thead>
        <tbody>${stats.map(s => `<tr>
          <td><strong>${esc(s.name)}</strong></td><td class="r">${s.orders}</td><td class="r">${qtyFmt(s.items)}</td>
          <td class="r"><strong>${brl(s.subtotal)}</strong></td><td class="r">${brl(s.orders ? s.subtotal / s.orders : 0)}</td>
          <td class="r">${s.id ? pct(s.pct) : '—'}</td><td class="r ok"><strong>${s.id ? brl(s.commission) : '—'}</strong></td>
          <td class="r"><button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.sellerDetail(${jsq(s.id)})">${I('eye', 15)} Detalhar</button></td></tr>`).join('')}</tbody></table></div>`
        : empty('percent', 'Sem vendas neste mês')}</div>
      ${can('usuarios', 'edit') && rule.mode !== 'unica' ? `<div class="adm-note">${I('info', 16)} O percentual de cada vendedor é definido em <a href="javascript:void(0)" onclick="ImperadorApp.setAdminTab('usuarios')">IAM → Usuários</a>.</div>` : ''}`;
  }

  function sellerDetail(id) {
    const s = sellerStats(view.comissoesMes).find(x => x.id === id);
    if (!s) return;
    const [y, m] = view.comissoesMes.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const days = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${view.comissoesMes}-${pad(d)}`;
      if (s.days[key]) days.push({ key, ...s.days[key] });
    }
    const prods = Object.values(s.products).sort((a, b) => b.total - a.total);
    openModal({
      title: esc(s.name), subtitle: `Vendas de ${monthLabel(view.comissoesMes)}`, icon: 'user', size: 'xl',
      body: `
        <div class="adm-kpis">
          ${kpi('Vendido (itens)', brl(s.subtotal), `${s.orders} pedidos`, 'cart')}
          ${kpi('Itens vendidos', qtyFmt(s.items), '', 'tag')}
          ${kpi('Comissão', s.id ? brl(s.commission) : '—', s.id ? pct(s.pct) : '', 'percent', 'tone-gold')}
        </div>
        <div class="adm-grid-2">
          <div><div class="adm-section-title"><h4>Por dia</h4></div>
            ${days.length ? `<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Dia</th><th class="r">Pedidos</th><th class="r">Vendido</th><th class="r">Comissão</th></tr></thead>
            <tbody>${days.map(d => `<tr><td>${fmtDay(d.key)}</td><td class="r">${d.orders}</td><td class="r">${brl(d.subtotal)}</td><td class="r">${brl(d.subtotal * s.pct / 100)}</td></tr>`).join('')}</tbody></table></div>` : empty('calendar', 'Sem vendas')}</div>
          <div><div class="adm-section-title"><h4>Itens vendidos</h4></div>
            ${prods.length ? `<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Item</th><th class="r">Qtd.</th><th class="r">Total</th></tr></thead>
            <tbody>${prods.map(p => `<tr><td>${esc(p.name)}</td><td class="r">${qtyFmt(p.qty)}</td><td class="r">${brl(p.total)}</td></tr>`).join('')}</tbody></table></div>` : empty('tag', 'Sem itens')}</div>
        </div>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="window.print()">${I('printer', 16)} Imprimir</button><button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.closeModal()">Fechar</button>`
    });
  }

  // --------------------------------------------------------------------------
  // MÓDULO: FINANCEIRO
  // --------------------------------------------------------------------------
  function dre(month) {
    const st = S();
    const orders = validOrders().filter(o => orderDay(o).slice(0, 7) === month);
    const revenue = orders.reduce((s, o) => s + (Number(o.subtotal) || 0), 0);
    const fees = orders.reduce((s, o) => s + (Number(o.serviceFee) || 0), 0);
    const cmv = orders.reduce((s, o) => s + (Number(o.costTotal) || 0), 0);
    const fixed = despesasMes(month).reduce((s, r) => s + r.amount, 0);
    const payroll = folhaMes(month).reduce((s, r) => s + (Number(r.base) || 0) + (Number(r.bonus) || 0), 0);
    const commissions = orders.reduce((s, o) => s + (o.sellerId ? (Number(o.subtotal) || 0) * sellerPct(o.sellerId) / 100 : 0), 0);
    const purchases = ((st.erp || {}).receipts || []).filter(n => n.status === 'aprovada' && String(n.reviewedAt || '').slice(0, 7) === month).reduce((s, n) => s + (Number(n.noteValue) || 0), 0);
    const gross = revenue - cmv;
    const net = gross - fixed - payroll - commissions;
    return { orders: orders.length, revenue, fees, cmv, gross, fixed, payroll, commissions, purchases, net };
  }

  function mFinanceiro() {
    const st = S();
    const edit = can('financeiro', 'edit');
    const t = tabs('financeiro', [['resumo', 'Resultado do mês'], ['despesas', 'Despesas fixas'], ['folha', 'Folha de pagamento'], ['compras', 'Compras aprovadas']]);
    if (view.financeiro === 'despesas') return finDespesas(t, edit);
    if (view.financeiro === 'folha') return finFolha(t, edit);
    if (view.financeiro === 'compras') {
      const list = ((st.erp || {}).receipts || []).filter(n => n.status === 'aprovada' && String(n.reviewedAt || '').slice(0, 7) === view.financeiroMes);
      return `<div class="adm-toolbar">${t}<div class="adm-toolbar-right">${monthOptions('financeiroMes')}</div></div>
        <div class="adm-card adm-card-flush">${receiptsTable(list, 'compras')}</div>`;
    }
    const d = dre(view.financeiroMes);
    const line = (label, value, cls = '', note = '') => `<div class="adm-dre-line ${cls}"><span>${label}${note ? `<small>${note}</small>` : ''}</span><strong>${value}</strong></div>`;
    return `
      <div class="adm-toolbar">${t}<div class="adm-toolbar-right">${monthOptions('financeiroMes')}</div></div>
      <div class="adm-kpis">
        ${kpi('Faturamento (itens)', brl(d.revenue), `${d.orders} pedidos`, 'cart')}
        ${kpi('Custo das mercadorias (CMV)', brl(d.cmv), `${pct(d.revenue ? d.cmv / d.revenue * 100 : 0)} do faturamento`, 'box')}
        ${kpi('Lucro bruto', brl(d.gross), `Margem ${pct(d.revenue ? d.gross / d.revenue * 100 : 0)}`, 'chart')}
        ${kpi('Resultado líquido', brl(d.net), `Margem ${pct(d.revenue ? d.net / d.revenue * 100 : 0)}`, 'wallet', d.net >= 0 ? 'tone-ok' : 'tone-bad')}
      </div>
      <div class="adm-grid-2">
        <div class="adm-card"><div class="adm-card-head"><h3>Demonstrativo — ${monthLabel(view.financeiroMes)}</h3></div>
          ${line('Faturamento dos itens', brl(d.revenue))}
          ${line('(−) Custo das mercadorias vendidas', brl(-d.cmv), 'neg', 'pela ficha técnica e custo médio')}
          ${line('= Lucro bruto', brl(d.gross), 'sub')}
          ${line('(−) Despesas fixas', brl(-d.fixed), 'neg')}
          ${line('(−) Folha de pagamento', brl(-d.payroll), 'neg')}
          ${line('(−) Comissões de vendedores', brl(-d.commissions), 'neg')}
          ${line('= Resultado líquido', brl(d.net), 'total ' + (d.net >= 0 ? 'ok' : 'bad'))}
        </div>
        <div class="adm-card"><div class="adm-card-head"><h3>Caixa e informações</h3></div>
          ${line('Taxa de serviço recebida', brl(d.fees), '', 'repassada à equipe, fora do resultado')}
          ${line('Compras aprovadas no mês', brl(d.purchases), '', 'saída de caixa com fornecedores')}
          ${line('Ticket médio', brl(d.orders ? (d.revenue + d.fees) / d.orders : 0))}
          ${line('Ponto de equilíbrio', brl(d.revenue && d.gross > 0 ? (d.fixed + d.payroll) / (d.gross / d.revenue) : 0), '', 'faturamento mínimo para cobrir os custos fixos')}
        </div>
      </div>`;
  }

  function openExpense(id) {
    const e = id ? (S().fixedExpenses || []).find(x => x.id === id) : null;
    openModal({
      title: e ? 'Editar despesa fixa' : 'Nova despesa fixa', icon: 'wallet', size: 'md',
      body: `<div class="adm-form-grid g2">
        <label class="adm-field span2"><span>Descrição *</span><input id="exName" value="${esc(e ? e.name : '')}" /></label>
        <label class="adm-field"><span>Categoria</span><input id="exCat" value="${esc(e ? e.category : '')}" placeholder="Infraestrutura" /></label>
        <label class="adm-field"><span>Vencimento</span><input id="exDue" value="${esc(e ? e.dueDate : '')}" placeholder="Dia 10" /></label>
        <label class="adm-field"><span>Valor mensal (R$)</span><input id="exAmt" type="number" min="0" step="0.01" value="${esc(e ? e.amount : '')}" /></label>
        <label class="adm-field span2"><span>Observação</span><input id="exNotes" value="${esc(e ? e.notes || '' : '')}" /></label></div>`,
      footer: `${e ? `<button class="adm-btn adm-btn-danger-ghost" onclick="ImperadorUI.ask('Excluir despesa?').then(function(ok){if(ok){ImperadorAdmin.act('despesa_excluir',{id:${jsq(e.id)}})}})">${I('trash', 16)} Excluir</button><span class="gm-foot-space"></span>` : ''}
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.act('despesa_salvar',{id:'${e ? esc(e.id) : ''}',name:document.getElementById('exName').value,category:document.getElementById('exCat').value,dueDate:document.getElementById('exDue').value,amount:document.getElementById('exAmt').value,notes:document.getElementById('exNotes').value})">${I('save', 16)} Salvar</button>`
    });
  }

  function openEmployee(id) {
    const e = id ? (S().employees || []).find(x => x.id === id) : null;
    openModal({
      title: e ? 'Editar funcionário' : 'Novo funcionário', icon: 'users', size: 'lg',
      body: `<div class="adm-form-grid g3">
        <label class="adm-field span2"><span>Nome *</span><input id="emName" value="${esc(e ? e.name : '')}" /></label>
        <label class="adm-field"><span>Função</span><input id="emRole" value="${esc(e ? e.role : '')}" /></label>
        <label class="adm-field"><span>Turno</span><input id="emShift" value="${esc(e ? e.shift || '' : '')}" /></label>
        <label class="adm-field"><span>Telefone</span><input id="emPhone" value="${esc(e ? e.phone || '' : '')}" /></label>
        <label class="adm-field"><span>Tipo</span><select id="emType">${['Mensalista', 'Diarista', 'Freelancer'].map(t => `<option ${e && e.paymentType === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="adm-field"><span>Salário base (R$)</span><input id="emSal" type="number" min="0" step="0.01" value="${esc(e ? e.baseSalary : '')}" /></label>
        <label class="adm-field"><span>Bônus (R$)</span><input id="emBon" type="number" min="0" step="0.01" value="${esc(e ? e.bonuses : 0)}" /></label>
        <label class="adm-field"><span>Desconto fixo mensal (R$)</span><input id="emAdv" type="number" min="0" step="0.01" value="${esc(e ? e.advances : 0)}" /></label>
        <label class="adm-field span2"><span>Usuário do sistema (para somar comissão)</span><select id="emUser"><option value="">Não vinculado</option>${(meta.users || []).map(u => `<option value="${esc(u.id)}" ${e && e.userId === u.id ? 'selected' : ''}>${esc(u.name)} (@${esc(u.username)})</option>`).join('')}</select></label>
        <label class="adm-check"><input type="checkbox" id="emActive" ${!e || e.status !== 'inativo' ? 'checked' : ''} /> Ativo</label></div>`,
      footer: `${e ? `<button class="adm-btn adm-btn-danger-ghost" onclick="ImperadorUI.ask('Excluir funcionário?').then(function(ok){if(ok){ImperadorAdmin.act('funcionario_excluir',{id:${jsq(e.id)}})}})">${I('trash', 16)} Excluir</button><span class="gm-foot-space"></span>` : ''}
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.saveEmployee('${e ? esc(e.id) : ''}')">${I('save', 16)} Salvar</button>`
    });
  }
  function saveEmployee(id) {
    act('funcionario_salvar', { id, name: val('emName'), role: val('emRole'), shift: val('emShift'), phone: val('emPhone'), paymentType: val('emType'),
      baseSalary: val('emSal'), bonuses: val('emBon'), advances: val('emAdv'), userId: val('emUser'), status: checked('emActive') ? 'ativo' : 'inativo' });
  }

  // --------------------------------------------------------------------------
  // MÓDULO: USUÁRIOS & PERMISSÕES
  // --------------------------------------------------------------------------
  function permSummary(u) {
    if (u.isAdmin) return '<span class="adm-pill info">Acesso total</span>';
    const p = u.permissions || {};
    const on = MODULES.filter(m => p[m.id] && p[m.id] !== 'none');
    return on.map(m => `<span class="adm-perm-dot lv-${p[m.id]}" title="${esc(m.label)}: ${LEVEL_LABEL[p[m.id]]}">${I(m.icon, 14)}</span>`).join('') || '<span class="muted">Nenhum módulo</span>';
  }

  function onlineDot(ts) {
    return ts && Date.now() - ts < 5 * 60000 ? '<span class="adm-online" title="Online agora"></span>' : '';
  }

  function mUsuarios() {
    const users = meta.users || [];
    const devices = ((S().iam || {}).devices || []);
    const online = devices.filter(d => { const p = (meta.devicesOnline || {})[d.id]; return p && Date.now() - p.lastSeen < 90000; }).length;
    const t = tabs('iam', [['usuarios', 'Usuários', 0], ['perfis', 'Perfis'], ['tablets', `Tablets${devices.length ? ` (${online}/${devices.length} online)` : ''}`, devices.filter(d => d.status === 'pendente').length], ['sessoes', 'Sessões ativas'], ['atividades', 'Registro de atividades']]);
    if (view.iam === 'atividades') return t + iamAuditoria();
    if (view.iam === 'perfis') return t + iamPerfis();
    if (view.iam === 'tablets') return t + iamTablets();
    if (view.iam === 'sessoes') return t + iamSessoes();
    const edit = can('usuarios', 'edit');
    const rule = commissionRule();
    return `
      <div class="adm-toolbar">${t}
        ${edit ? `<button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.openUser()">${I('plus', 16)} Novo usuário</button>` : ''}</div>
      <div class="adm-card adm-card-flush"><div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>Usuário</th><th>Perfil</th><th>Módulos liberados</th><th class="r">Comissão</th><th>Status</th><th></th></tr></thead>
        <tbody>${users.map(u => `<tr class="${u.active ? '' : 'row-off'}">
          <td><div class="adm-usercell"><span class="adm-avatar sm">${esc(u.name.charAt(0).toUpperCase())}${onlineDot(u.lastSeen)}</span><div><strong>${esc(u.name)}</strong><small>@${esc(u.username)}</small></div></div></td>
          <td>${esc(u.roleLabel)}</td><td><div class="adm-perm-dots">${permSummary(u)}</div></td>
          <td class="r">${rule.mode === 'unica' ? `${pct(rule.percent)} <small>regra única</small>` : pct(u.commissionPercent)}</td>
          <td>${u.active ? (u.mustChange ? '<span class="adm-pill warn">Senha provisória</span>' : '<span class="adm-pill ok">Ativo</span>') : '<span class="adm-pill bad">Inativo</span>'}</td>
          <td class="r">${edit ? `<button class="adm-icon-btn" onclick="ImperadorAdmin.openUser(${jsq(u.id)})">${I('edit', 16)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="adm-legend"><span class="adm-perm-dot lv-view">${I('eye', 14)}</span> Ver <span class="adm-perm-dot lv-use">${I('check', 14)}</span> Usar <span class="adm-perm-dot lv-edit">${I('edit', 14)}</span> Editar</div>`;
  }

  function iamPerfis() {
    const roles = Object.entries(meta.roles || {});
    const edit = can('usuarios', 'edit');
    return `
      <div class="adm-toolbar"><div class="adm-toolbar-left"><span class="muted">Perfis são modelos de permissão. Ao criar um usuário, ele recebe as permissões do perfil.</span></div>
        ${edit ? `<button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.openRole()">${I('plus', 16)} Novo perfil</button>` : ''}</div>
      <div class="adm-cards">${roles.map(([k, r]) => `
        <div class="adm-card adm-role">
          <div class="adm-role-top"><div><strong>${esc(r.label)}</strong><small>${r.builtin ? 'Perfil padrão' : 'Perfil personalizado'} · ${r.users || 0} usuário(s)</small></div>
            ${edit && k !== 'admin' ? `<button class="adm-icon-btn" onclick="ImperadorAdmin.openRole(${jsq(k)})">${I('edit', 16)}</button>` : ''}</div>
          <div class="adm-perm-dots">${k === 'admin' ? '<span class="adm-pill info">Acesso total</span>' : permSummary({ permissions: r.permissions })}</div>
        </div>`).join('')}</div>`;
  }

  let roleDraft = null;
  function openRole(key) {
    const r = key ? (meta.roles || {})[key] : null;
    roleDraft = { key: key || '', label: r ? r.label : '', permissions: Object.assign({}, r ? r.permissions : { dashboard: 'view' }), builtin: r ? r.builtin : false };
    openModal({
      title: r ? `Perfil · ${esc(r.label)}` : 'Novo perfil', icon: 'lock', size: 'xl',
      subtitle: 'Defina o que este perfil pode ver, usar ou editar em cada módulo.',
      body: `
        <div class="adm-form-grid g2">
          <label class="adm-field"><span>Nome do perfil</span><input id="rlLabel" value="${esc(roleDraft.label)}" placeholder="Ex.: Caixa, Barman, Gerente de turno" /></label>
          ${r ? `<label class="adm-check" style="align-self:end"><input type="checkbox" id="rlApply" checked /> Aplicar também aos ${r.users || 0} usuário(s) deste perfil</label>` : ''}
        </div>
        <div class="adm-section-title"><h4>Permissões por módulo</h4></div>
        <div id="rlPerms">${permMatrixFor(roleDraft, 'rolePerm', false)}</div>`,
      footer: `${r && !r.builtin ? `<button class="adm-btn adm-btn-danger-ghost" onclick="ImperadorAdmin.deleteRole(${jsq(key)})">${I('trash', 16)} Excluir</button><span class="gm-foot-space"></span>` : ''}
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.saveRole()">${I('save', 16)} Salvar perfil</button>`
    });
  }
  function rolePerm(mod, lv) { roleDraft.permissions[mod] = lv; }
  async function saveRole() {
    try {
      const data = await api('/api/roles/save', { key: roleDraft.key, label: val('rlLabel'), permissions: roleDraft.permissions, applyToUsers: checked('rlApply') });
      applyServer(data); closeModal(); A().showToast(esc(data.message), 'emerald'); rerender();
    } catch (e) { A().showToast(esc(e.message), 'danger'); }
  }
  async function deleteRole(key) {
    if (!(await ImperadorUI.ask('Excluir este perfil?'))) return;
    try {
      const data = await api('/api/roles/delete', { key });
      applyServer(data); closeModal(); A().showToast(esc(data.message), 'emerald'); rerender();
    } catch (e) { A().showToast(esc(e.message), 'danger'); }
  }

  const MODE_LABEL = { mesa: 'Autoatendimento na mesa', garcom: 'Atendente / garçom', caixa: 'Caixa / balcão' };
  const VIEW_LABEL = { tablet: 'Tablet da mesa', menu: 'Cardápio', home: 'Site', category: 'Cardápio', precos: 'Preços', admin: 'Painel' };
  function ago(ts) {
    if (!ts) return 'nunca';
    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 60) return 'agora';
    if (s < 3600) return `há ${Math.round(s / 60)} min`;
    if (s < 86400) return `há ${Math.round(s / 3600)} h`;
    return `há ${Math.round(s / 86400)} dia(s)`;
  }

  function iamTablets() {
    const devices = ((S().iam || {}).devices || []);
    const pres = meta.devicesOnline || {};
    const edit = can('usuarios', 'edit');
    if (!devices.length) {
      return `<div class="adm-card">${empty('tablet', 'Nenhum tablet cadastrado', 'No tablet, abra “Tablet da mesa” e toque na engrenagem no canto da tela para cadastrar. Ele aparece aqui para você liberar e escolher a mesa.')}</div>`;
    }
    return `
      <div class="adm-note">${I('info', 16)} Para cadastrar um tablet novo: abra o <strong>Tablet da mesa</strong> no aparelho e toque na engrenagem no canto da tela. Depois libere aqui e escolha a mesa.</div>
      <div class="adm-cards">${devices.map(d => {
        const p = pres[d.id];
        const isOn = p && Date.now() - p.lastSeen < 90000;
        const who = !isOn ? '—' : p.userName ? `${esc(p.userName)} <small>(atendente logado)</small>` : (p.view === 'tablet' ? `Clientes da ${esc(p.table || d.table || 'mesa')}` : 'Visitante');
        const st = d.blocked ? ['bad', 'Bloqueado'] : d.status === 'pendente' ? ['warn', 'Aguardando liberação'] : isOn ? ['ok', 'Online'] : ['', 'Offline'];
        return `<div class="adm-card adm-device ${isOn ? 'on' : ''}">
          <div class="adm-device-top"><span class="adm-device-icon">${I('tablet', 22)}</span>
            <div><strong>${esc(d.name)}</strong><small>${esc(MODE_LABEL[d.mode] || d.mode)}</small></div>
            <span class="adm-pill ${st[0]}">${st[1]}</span></div>
          <dl class="adm-device-info">
            <div><dt>Mesa</dt><dd>${esc(d.table || 'Livre')}</dd></div>
            <div><dt>Quem está usando</dt><dd>${who}</dd></div>
            <div><dt>Tela aberta</dt><dd>${isOn ? esc(VIEW_LABEL[p.view] || p.view) : '—'}</dd></div>
            <div><dt>Itens no carrinho</dt><dd>${isOn ? p.cart : '—'}</dd></div>
            <div><dt>Último sinal</dt><dd>${ago(p && p.lastSeen)}</dd></div>
            <div><dt>Endereço</dt><dd>${esc((p && p.ip) || d.registeredIp || '—')}</dd></div>
          </dl>
          ${edit ? `<label class="adm-ads-liga"><span class="adm-switch"><input type="checkbox" aria-label="Liberar ${esc(d.name)}" ${d.status === 'ativo' && !d.blocked ? 'checked' : ''} onchange="ImperadorAdmin.act('dispositivo_liberar',{id:${jsq(d.id)},on:this.checked},{close:false})" /><span></span></span>
            <span><strong>${d.status === 'ativo' && !d.blocked ? 'Acesso aceito' : d.blocked ? 'Acesso revogado' : 'Aceitar este tablet'}</strong><small>Ligado: pode usar. Desligado: fica bloqueado.</small></span></label>
          <div class="adm-device-actions">
            ${d.status === 'pendente' ? `<button class="adm-btn adm-btn-ok adm-btn-sm" onclick="ImperadorAdmin.openDevice(${jsq(d.id)}, true)">${I('check', 15)} Liberar</button>` : ''}
            <button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.openDevice(${jsq(d.id)})">${I('settings', 15)} Configurar</button>
          </div>` : ''}
        </div>`;
      }).join('')}</div>`;
  }

  function openDevice(id, approve) {
    const d = ((S().iam || {}).devices || []).find(x => x.id === id);
    if (!d) return;
    const tables = S().tables || [];
    openModal({
      title: approve ? 'Liberar tablet' : 'Configurar tablet', subtitle: esc(d.name), icon: 'tablet', size: 'md',
      body: `<div class="adm-form">
        <label class="adm-field"><span>Nome</span><input id="dvN" value="${esc(d.name)}" /></label>
        <label class="adm-field"><span>Uso do tablet</span><select id="dvM">${Object.entries(MODE_LABEL).map(([k, l]) => `<option value="${k}" ${d.mode === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <small>“Autoatendimento na mesa” trava o tablet na mesa escolhida e esconde o acesso ao painel.</small></label>
        <label class="adm-field"><span>Mesa</span><select id="dvT"><option value="">— Livre —</option>${tables.map(t => `<option ${d.table === t.id ? 'selected' : ''}>${esc(t.id)}</option>`).join('')}</select></label>
        <label class="adm-check"><input type="checkbox" id="dvB" ${d.blocked ? 'checked' : ''} /> Bloquear este tablet</label>
      </div>`,
      footer: `<button class="adm-btn adm-btn-danger-ghost" onclick="ImperadorUI.ask('Remover este tablet?').then(function(ok){if(ok){ImperadorAdmin.act('dispositivo_excluir',{id:${jsq(d.id)}})}})">${I('trash', 16)} Remover</button><span class="gm-foot-space"></span>
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.act('dispositivo_salvar',{id:${jsq(d.id)},name:document.getElementById('dvN').value,mode:document.getElementById('dvM').value,table:document.getElementById('dvT').value,blocked:document.getElementById('dvB').checked,approve:true})">${I('check', 16)} ${approve ? 'Liberar tablet' : 'Salvar'}</button>`
    });
  }

  function iamSessoes() {
    const list = meta.sessions || [];
    const devs = Object.fromEntries(((S().iam || {}).devices || []).map(d => [d.id, d.name]));
    const edit = can('usuarios', 'edit');
    if (!list.length) return `<div class="adm-card">${empty('user', 'Nenhuma sessão ativa')}</div>`;
    return `<div class="adm-card adm-card-flush"><div class="adm-table-wrap"><table class="adm-table">
      <thead><tr><th>Usuário</th><th>Aparelho</th><th>Endereço</th><th>Entrou</th><th>Última atividade</th><th></th></tr></thead>
      <tbody>${list.map(x => `<tr>
        <td><strong>${esc(x.userName)}</strong>${me() && x.userId === me().id ? '<small>você</small>' : ''}</td>
        <td>${x.device ? esc(devs[x.device] || x.device) : '<span class="muted">Navegador</span>'}</td>
        <td>${esc(x.ip)}</td><td>${fmtDate(new Date(x.since - new Date().getTimezoneOffset() * 60000).toISOString())}</td><td>${ago(x.lastSeen)}</td>
        <td class="r">${edit && !(me() && x.userId === me().id) ? `<button class="adm-btn adm-btn-danger-ghost adm-btn-sm" onclick="ImperadorAdmin.endSessions(${jsq(x.userId)})">${I('logout', 15)} Encerrar</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
  async function endSessions(userId) {
    if (!(await ImperadorUI.ask('Encerrar todas as sessões deste usuário? Ele precisará entrar de novo.'))) return;
    try { const data = await api('/api/sessions/end', { userId }); applyServer(data); A().showToast(esc(data.message), 'emerald'); rerender(); }
    catch (e) { A().showToast(esc(e.message), 'danger'); }
  }

  let userDraft = null;
  function openUser(id) {
    const u = id ? meta.users.find(x => x.id === id) : null;
    const roles = meta.roles || {};
    userDraft = u ? JSON.parse(JSON.stringify(u)) : { username: '', name: '', role: 'vendedor', commissionPercent: 0, active: true, permissions: Object.assign({}, (roles.vendedor || {}).permissions) };
    openModal({
      title: u ? `Editar usuário · ${esc(u.name)}` : 'Novo usuário', icon: 'user', size: 'xl',
      subtitle: 'Escolha um perfil e ajuste, módulo a módulo, o que essa pessoa pode ver, usar ou editar.',
      body: `
        <div class="adm-form-grid g4">
          <label class="adm-field"><span>Nome *</span><input id="usName" value="${esc(userDraft.name)}" /></label>
          <label class="adm-field"><span>Usuário (login) *</span><input id="usLogin" value="${esc(userDraft.username)}" autocapitalize="none" spellcheck="false" /></label>
          <label class="adm-field"><span>${u ? 'Nova senha (opcional)' : 'Senha provisória *'}</span><input id="usPass" type="text" autocomplete="new-password" placeholder="mín. 8 caracteres" /><small>A pessoa troca no primeiro acesso.</small></label>
          <label class="adm-field"><span>Comissão sobre vendas (%)</span><input id="usCom" type="number" min="0" max="100" step="0.1" value="${esc(userDraft.commissionPercent)}" />${commissionRule().mode === 'unica' ? `<small>Regra única ativa: todos recebem ${pct(commissionRule().percent)} (mude em Vendedores).</small>` : ''}</label>
          <label class="adm-field span2"><span>Perfil</span><select id="usRole" onchange="ImperadorAdmin.userRole(this.value)">${Object.entries(roles).map(([k, r]) => `<option value="${k}" ${userDraft.role === k ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select></label>
          <label class="adm-check span2"><input type="checkbox" id="usActive" ${userDraft.active ? 'checked' : ''} /> Usuário ativo (pode entrar no sistema)</label>
        </div>
        <div class="adm-section-title"><h4>Permissões por módulo</h4></div>
        <div id="usPerms">${permMatrix()}</div>`,
      footer: `${u ? `<button class="adm-btn adm-btn-danger-ghost" onclick="ImperadorAdmin.deleteUser(${jsq(u.id)})">${I('trash', 16)} Excluir</button><span class="gm-foot-space"></span>` : ''}
        <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.saveUser()">${I('save', 16)} Salvar usuário</button>`
    });
  }
  function permMatrixFor(draft, setter, admin) {
    return `<div class="adm-perm-table ${admin ? 'adm-readonly' : ''}">
      <div class="adm-perm-head"><span>Módulo</span>${Object.keys(LEVEL).map(l => `<span>${LEVEL_LABEL[l]}</span>`).join('')}</div>
      ${MODULES.filter(m => !m.perm).map(m => `<div class="adm-perm-row">
        <span class="adm-perm-mod">${I(m.icon, 16)} <span><strong>${esc(m.label)}</strong><small>${esc(m.desc)}</small></span></span>
        ${Object.keys(LEVEL).map(l => `<label class="adm-radio"><input type="radio" name="${setter}_${m.id}" value="${l}" ${(admin ? 'edit' : (draft.permissions[m.id] || 'none')) === l ? 'checked' : ''} onchange="ImperadorAdmin.${setter}('${m.id}','${l}')" /><span></span></label>`).join('')}
      </div>`).join('')}
    </div>${admin ? `<div class="adm-note">${I('info', 16)} Administradores têm acesso total a todos os módulos.</div>` : ''}`;
  }
  function permMatrix() { return permMatrixFor(userDraft, 'userPerm', userDraft.role === 'admin'); }
  function userRole(role) {
    userDraft.role = role;
    userDraft.permissions = Object.assign({}, ((meta.roles || {})[role] || {}).permissions);
    document.getElementById('usPerms').innerHTML = permMatrix();
  }
  function userPerm(mod, lv) { userDraft.permissions[mod] = lv; }
  async function saveUser() {
    const body = Object.assign({}, userDraft, { name: val('usName'), username: val('usLogin'), password: val('usPass'), commissionPercent: val('usCom'), role: val('usRole'), active: checked('usActive') });
    try {
      const data = await api('/api/users/save', body);
      applyServer(data);
      closeModal();
      A().showToast('Usuário salvo.', 'emerald');
      rerender();
    } catch (e) { A().showToast(esc(e.message), 'danger'); }
  }
  async function deleteUser(id) {
    if (!(await ImperadorUI.ask('Excluir este usuário? As vendas dele continuam no histórico.'))) return;
    try {
      const data = await api('/api/users/delete', { id });
      applyServer(data);
      closeModal();
      A().showToast('Usuário excluído.', 'emerald');
      rerender();
    } catch (e) { A().showToast(esc(e.message), 'danger'); }
  }

  // --------------------------------------------------------------------------
  // MÓDULO: SITE & CARDÁPIO
  // --------------------------------------------------------------------------
  function mSite() {
    const t = tabs('site', [['home', 'Página inicial'], ['cardapio', 'Itens do cardápio']]);
    const html = view.site === 'cardapio' ? A().renderAdminCatalogTab() : (window.ImperadorHome ? ImperadorHome.renderAdminSiteTab() : '');
    return t + legacy('site', html);
  }

  function afterRender() {
    const box = document.getElementById('admChatMsgs');
    if (box) box.scrollTop = box.scrollHeight;
  }


  // --------------------------------------------------------------------------
  // GESTÃO: folha e despesas por mês, caixa, estratégia e registro de atividades
  // --------------------------------------------------------------------------
  const erpL = (k) => (((S().erp || {})[k]) || []);
  const PAY_FORMS = [['dinheiro', 'Dinheiro', 'money'], ['pix', 'PIX', 'pix'], ['debito', 'Cartão de débito', 'card'], ['credito', 'Cartão de crédito', 'card'], ['outros', 'Outros', 'wallet']];
  function payForm(m) {
    const s = String(m || '').toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
    if (s.includes('pix')) return 'pix';
    if (s.includes('dinheiro') || s.includes('especie')) return 'dinheiro';
    if (s.includes('debito')) return 'debito';
    if (s.includes('credito') || s.includes('cartao')) return 'credito';
    return 'outros';
  }
  const methodRadios = (name, value = 'PIX') => `<div class="adm-paygrid">${['PIX', 'Dinheiro', 'Transferência', 'Cartão de débito'].map(m => `
    <label class="adm-route"><input type="radio" name="${name}" value="${m}" ${m === value ? 'checked' : ''} /><div><strong>${I(m === 'PIX' ? 'pix' : m === 'Dinheiro' ? 'money' : m === 'Transferência' ? 'transfer' : 'card', 18)} ${m}</strong></div></label>`).join('')}</div>`;
  const radioVal = (name) => { const r = document.querySelector(`input[name=${name}]:checked`); return r ? r.value : ''; };
  const whoWhen = (by, at) => `${esc(by || '—')} · ${fmtDate(String(at || '').slice(0, 16))}`;

  function commissionOf(userId, month) {
    if (!userId) return 0;
    const sold = validOrders().filter(o => o.sellerId === userId && orderDay(o).slice(0, 7) === month).reduce((s, o) => s + (Number(o.subtotal) || 0), 0);
    return Math.round(sold * sellerPct(userId)) / 100;
  }
  // Espelho do cálculo do servidor (gestao.folha_do_mes)
  function folhaMes(month) {
    const paid = {};
    erpL('payroll').filter(p => p.month === month && p.status !== 'estornado').forEach(p => { paid[p.employeeId] = p; });
    const vales = erpL('advances').filter(v => v.month === month);
    return (S().employees || []).filter(f => f.status !== 'inativo' || paid[f.id]).map(f => {
      const p = paid[f.id];
      if (p) return { emp: f, base: p.base, bonus: p.bonus, commission: p.commission, advances: p.advances, net: p.net, paid: p, vales: vales.filter(v => v.employeeId === f.id) };
      const base = Number(f.baseSalary) || 0, bonus = Number(f.bonuses) || 0;
      const commission = commissionOf(f.userId, month);
      const adv = vales.filter(v => v.employeeId === f.id).reduce((s, v) => s + (Number(v.amount) || 0), 0) + (Number(f.advances) || 0);
      return { emp: f, base, bonus, commission, advances: adv, net: base + bonus + commission - adv, paid: null, vales: vales.filter(v => v.employeeId === f.id) };
    });
  }
  function despesasMes(month) {
    const pays = erpL('expensePayments').filter(p => p.month === month && p.status !== 'estornado');
    return (S().fixedExpenses || []).map(e => {
      const p = pays.find(x => x.expenseId === e.id) || null;
      return { exp: e, amount: p ? Number(p.amount) || 0 : Number(e.amount) || 0, paid: p };
    });
  }

  // ---------------------------------------------------------------- Folha
  function finFolha(t, edit) {
    const m = view.financeiroMes;
    const rows = folhaMes(m);
    const total = rows.reduce((s, r) => s + r.net, 0);
    const pago = rows.filter(r => r.paid).reduce((s, r) => s + r.net, 0);
    const reversed = erpL('payroll').filter(p => p.month === m && p.status === 'estornado');
    return `<div class="adm-toolbar">${t}<div class="adm-toolbar-right">${monthOptions('financeiroMes')}${edit ? `<button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.openEmployee()">${I('plus', 16)} Novo funcionário</button>` : ''}</div></div>
      <div class="adm-kpis">
        ${kpi('Folha do mês', brl(total), `${rows.length} funcionário(s)`, 'users')}
        ${kpi('Já pago', brl(pago), `${rows.filter(r => r.paid).length} pagamento(s)`, 'check-circle', 'tone-ok')}
        ${kpi('Falta pagar', brl(total - pago), `${rows.filter(r => !r.paid).length} pendente(s)`, 'clock', total - pago > 0.009 ? 'tone-warn' : '')}
      </div>
      <div class="adm-card adm-card-flush">${rows.length ? `<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Funcionário</th><th class="r">Salário</th><th class="r">Bônus</th><th class="r">Comissão</th><th class="r">Vales/descontos</th><th class="r">Líquido</th><th>${esc(monthLabel(m))}</th><th></th></tr></thead>
      <tbody>${rows.map(r => `<tr class="${r.emp.status === 'inativo' ? 'row-off' : ''}"><td><strong>${esc(r.emp.name)}</strong><small>${esc(r.emp.role || '')}${r.emp.userId ? ' · vendedor vinculado' : ''}</small></td>
        <td class="r">${brl(r.base)}</td><td class="r">${brl(r.bonus)}</td><td class="r">${r.commission ? brl(r.commission) : '—'}</td>
        <td class="r">${r.advances ? `<span class="bad">−${brl(r.advances)}</span>` : '—'}${r.vales.length ? `<small>${r.vales.length} vale(s)</small>` : ''}</td>
        <td class="r"><strong>${brl(r.net)}</strong></td>
        <td>${r.paid ? `${statusPill('pago')}<small>${whoWhen(r.paid.paidBy, r.paid.paidAt)} · ${esc(r.paid.method)}</small>` : statusPill('pendente')}</td>
        <td class="r adm-nowrap">${edit ? (r.paid
          ? `<button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.folhaEstornar(${jsq(r.paid.id)})">${I('refresh', 14)} Estornar</button>`
          : `<button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.folhaVale(${jsq(r.emp.id)})">${I('minus', 14)} Vale</button>
             <button class="adm-btn adm-btn-ok adm-btn-sm" onclick="ImperadorAdmin.folhaPagar(${jsq(r.emp.id)})">${I('money', 14)} Pagar</button>`)
          + `<button class="adm-icon-btn" title="Editar cadastro" onclick="ImperadorAdmin.openEmployee(${jsq(r.emp.id)})">${I('edit', 16)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : empty('users', 'Nenhum funcionário cadastrado')}</div>
      ${rows.some(r => r.vales.length) ? `<div class="adm-card"><div class="adm-card-head"><h3>${I('minus', 18)} Vales lançados em ${esc(monthLabel(m))}</h3></div>
        <ul class="adm-list">${rows.flatMap(r => r.vales.map(v => `<li><span><strong>${esc(r.emp.name)}</strong> · ${brl(v.amount)}${v.note ? ` · ${esc(v.note)}` : ''}</span>
          <small>${whoWhen(v.by, v.at)} ${edit && !r.paid ? `<button class="adm-icon-btn" title="Excluir vale" onclick="ImperadorAdmin.folhaValeExcluir(${jsq(v.id)})">${I('trash', 15)}</button>` : ''}</small></li>`)).join('')}</ul></div>` : ''}
      ${reversed.length ? `<div class="adm-note">${I('info', 16)} <span>Estornos neste mês: ${reversed.map(p => `${esc(p.name)} (${brl(p.net)}) por ${esc(p.reversedBy)} — ${esc(p.reverseReason || '')}`).join('; ')}</span></div>` : ''}
      <div class="adm-note">${I('info', 16)} <span>Comissão entra automaticamente quando o funcionário está vinculado a um usuário vendedor. Depois de pago, o valor fica congelado e só muda com estorno (fica registrado quem estornou e por quê).</span></div>`;
  }
  function folhaPagar(empId) {
    const r = folhaMes(view.financeiroMes).find(x => x.emp.id === empId);
    if (!r) return;
    const line = (l, v, cls = '') => `<div class="adm-dre-line ${cls}"><span>${l}</span><strong>${v}</strong></div>`;
    openModal({
      title: `Pagar ${esc(r.emp.name)}`, subtitle: monthLabel(view.financeiroMes), icon: 'money', size: 'md',
      body: `${line('Salário base', brl(r.base))}${line('(+) Bônus', brl(r.bonus))}${line('(+) Comissão do mês', brl(r.commission))}${line('(−) Vales e descontos', brl(-r.advances), 'neg')}${line('= Líquido a pagar', brl(r.net), 'total ok')}
        <div class="adm-section-title"><h4>Forma de pagamento</h4></div>${methodRadios('fpM')}
        <label class="adm-field"><span>Observação (opcional)</span><input id="fpNote" maxlength="160" placeholder="Ex.: comprovante 1234" /></label>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-ok" onclick="ImperadorAdmin.act('folha_pagar',{employeeId:${jsq(empId)},month:${jsq(view.financeiroMes)},method:ImperadorAdmin.radioVal('fpM'),note:document.getElementById('fpNote').value})">${I('check', 16)} Confirmar pagamento</button>`
    });
  }
  async function folhaEstornar(id) {
    const reason = await ImperadorUI.input('Motivo do estorno do salário:');
    if (reason) act('folha_estornar', { id, reason }, { close: false });
  }
  function folhaVale(empId) {
    const f = (S().employees || []).find(x => x.id === empId);
    openModal({
      title: `Vale para ${esc(f ? f.name : '')}`, subtitle: `Desconta no salário de ${monthLabel(view.financeiroMes)}`, icon: 'minus', size: 'sm',
      body: `<div class="adm-form"><label class="adm-field"><span>Valor (R$)</span><input id="vlAmt" type="number" min="0" step="0.01" /></label>
        <label class="adm-field"><span>Observação</span><input id="vlNote" maxlength="120" placeholder="Ex.: adiantamento dia 15" /></label></div>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.act('folha_vale',{employeeId:${jsq(empId)},month:${jsq(view.financeiroMes)},amount:document.getElementById('vlAmt').value,note:document.getElementById('vlNote').value})">${I('save', 16)} Lançar vale</button>`
    });
  }
  async function folhaValeExcluir(id) {
    if (await ImperadorUI.ask('Excluir este vale?')) act('folha_vale_excluir', { id }, { close: false });
  }

  // ---------------------------------------------------------------- Despesas
  function finDespesas(t, edit) {
    const m = view.financeiroMes;
    const rows = despesasMes(m);
    const total = rows.reduce((s, r) => s + r.amount, 0);
    const pago = rows.filter(r => r.paid).reduce((s, r) => s + r.amount, 0);
    return `<div class="adm-toolbar">${t}<div class="adm-toolbar-right">${monthOptions('financeiroMes')}${edit ? `<button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.openExpense()">${I('plus', 16)} Nova despesa</button>` : ''}</div></div>
      <div class="adm-kpis">
        ${kpi('Despesas do mês', brl(total), `${rows.length} conta(s)`, 'wallet')}
        ${kpi('Pagas', brl(pago), `${rows.filter(r => r.paid).length} conta(s)`, 'check-circle', 'tone-ok')}
        ${kpi('A pagar', brl(total - pago), `${rows.filter(r => !r.paid).length} conta(s)`, 'clock', total - pago > 0.009 ? 'tone-warn' : '')}
      </div>
      <div class="adm-card adm-card-flush">${rows.length ? `<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Despesa</th><th>Categoria</th><th>Vencimento</th><th class="r">Valor</th><th>${esc(monthLabel(m))}</th><th></th></tr></thead>
      <tbody>${rows.map(r => `<tr><td><strong>${esc(r.exp.name)}</strong>${r.exp.notes ? `<small>${esc(r.exp.notes)}</small>` : ''}</td><td>${esc(r.exp.category)}</td><td>${esc(r.exp.dueDate)}</td><td class="r">${brl(r.amount)}</td>
        <td>${r.paid ? `${statusPill('pago')}<small>${whoWhen(r.paid.paidBy, r.paid.paidAt)} · ${esc(r.paid.method)}</small>` : statusPill('pendente')}</td>
        <td class="r adm-nowrap">${edit ? (r.paid
          ? `<button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.despesaEstornar(${jsq(r.paid.id)})">${I('refresh', 14)} Estornar</button>`
          : `<button class="adm-btn adm-btn-ok adm-btn-sm" onclick="ImperadorAdmin.despesaPagar(${jsq(r.exp.id)})">${I('money', 14)} Pagar</button>`)
          + `<button class="adm-icon-btn" onclick="ImperadorAdmin.openExpense(${jsq(r.exp.id)})">${I('edit', 16)}</button>` : ''}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="3">Total do mês</td><td class="r"><strong>${brl(total)}</strong></td><td colspan="2"></td></tr></tfoot></table></div>` : empty('wallet', 'Nenhuma despesa cadastrada')}</div>
      <div class="adm-note">${I('info', 16)} <span>Cada mês tem o seu pagamento: pagar a luz de ${esc(monthLabel(m))} não marca os outros meses como pagos.</span></div>`;
  }
  function despesaPagar(expId) {
    const e = (S().fixedExpenses || []).find(x => x.id === expId);
    if (!e) return;
    openModal({
      title: `Pagar ${esc(e.name)}`, subtitle: monthLabel(view.financeiroMes), icon: 'money', size: 'md',
      body: `<label class="adm-field"><span>Valor pago (R$)</span><input id="dpAmt" type="number" min="0" step="0.01" value="${esc(e.amount)}" /></label>
        <div class="adm-section-title"><h4>Forma de pagamento</h4></div>${methodRadios('dpM')}`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-ok" onclick="ImperadorAdmin.act('despesa_pagar',{expenseId:${jsq(expId)},month:${jsq(view.financeiroMes)},amount:document.getElementById('dpAmt').value,method:ImperadorAdmin.radioVal('dpM')})">${I('check', 16)} Confirmar pagamento</button>`
    });
  }
  async function despesaEstornar(id) {
    if (await ImperadorUI.ask('Estornar este pagamento? A conta volta a ficar pendente no mês.')) act('despesa_estornar', { id }, { close: false });
  }

  // ---------------------------------------------------------------- Caixa
  function cashSummary(cx, until) {
    const from = String(cx.openedAt || '').slice(0, 19);
    const to = String(until || new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString()).slice(0, 19);
    const sys = Object.fromEntries(PAY_FORMS.map(([k]) => [k, 0]));
    let count = 0;
    validOrders().filter(o => o.paymentStatus === 'pago').forEach(o => {
      const at = String(o.paidAt || o.ts || '').slice(0, 19);
      if (at >= from && at <= to) { sys[payForm(o.paymentMethod)] += Number(o.total) || 0; count++; }
    });
    const wd = (cx.withdrawals || []).reduce((s, w) => s + (Number(w.amount) || 0), 0);
    const exp = Object.assign({}, sys, { dinheiro: (Number(cx.openingFloat) || 0) + sys.dinheiro - wd });
    return { sys, exp, wd, count, sales: Object.values(sys).reduce((a, b) => a + b, 0) };
  }
  function mCaixa() {
    const sessions = erpL('cashSessions');
    const open = sessions.find(c => c.status === 'aberto');
    const use = can('caixa', 'use');
    const manager = can('caixa', 'edit') || can('financeiro');
    const closed = sessions.filter(c => c.status === 'fechado').slice(0, 30);
    let head = '';
    if (!open) {
      head = `<div class="adm-card adm-cash-open"><div class="adm-card-head"><h3>${I('lock', 18)} Caixa fechado</h3></div>
        ${use ? `<p class="adm-muted-p">Conte o dinheiro da gaveta (fundo de troco) e abra o caixa para começar a receber.</p>
        <div class="adm-inline-add"><div class="adm-input-unit"><span>R$</span><input id="cxFloat" type="number" min="0" step="0.01" placeholder="Fundo de troco" /></div>
          <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.act('caixa_abrir',{openingFloat:document.getElementById('cxFloat').value},{close:false})">${I('check', 16)} Abrir caixa</button></div>` : '<p class="adm-muted-p">Nenhum caixa aberto no momento.</p>'}</div>`;
    } else {
      const r = cashSummary(open);
      head = `<div class="adm-card adm-cash-live"><div class="adm-card-head"><h3>${I('money', 18)} Caixa aberto</h3><span class="adm-pill ok">desde ${fmtDate(String(open.openedAt).slice(0, 16))}</span></div>
        <p class="adm-muted-p">Aberto por <strong>${esc(open.openedBy)}</strong> com fundo de troco de <strong>${brl(open.openingFloat)}</strong>.</p>
        ${manager ? `<div class="adm-kpis">${PAY_FORMS.filter(([k]) => k !== 'outros' || r.sys.outros).map(([k, l, ic]) => kpi(l, brl(r.sys[k]), k === 'dinheiro' ? `Na gaveta: ${brl(r.exp.dinheiro)}` : '', ic)).join('')}
          ${kpi('Total recebido', brl(r.sales), `${r.count} pagamento(s)`, 'chart', 'tone-gold')}</div>` : `<div class="adm-note">${I('eye-off', 16)} <span>Fechamento às cegas: conte o que tem em cada forma de pagamento sem ver o valor do sistema. A conferência aparece depois de fechar.</span></div>`}
        ${(open.withdrawals || []).length ? `<div class="adm-section-title"><h4>Sangrias</h4></div><ul class="adm-list">${open.withdrawals.map(w => `<li><span>${brl(w.amount)} · ${esc(w.reason)}</span><small>${whoWhen(w.by, w.at)}</small></li>`).join('')}</ul>` : ''}
        ${use ? `<div class="adm-cash-actions">
          <button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.caixaSangria()">${I('download', 16)} Sangria</button>
          <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.caixaFechar()">${I('lock', 16)} Fechar caixa</button></div>` : ''}
      </div>`;
    }
    const hist = closed.length ? `<div class="adm-card adm-card-flush"><div class="adm-card-head pad"><h3>${I('clock', 18)} Fechamentos</h3></div><div class="adm-table-wrap"><table class="adm-table">
      <thead><tr><th>Período</th><th>Abriu / fechou</th><th class="r">Recebido</th><th class="r">Sangrias</th><th class="r">Diferença</th><th></th></tr></thead>
      <tbody>${closed.map(c => `<tr><td>${fmtDate(String(c.openedAt).slice(0, 16))}<small>até ${fmtDate(String(c.closedAt).slice(0, 16))}</small></td><td>${esc(c.openedBy)}<small>${esc(c.closedBy)}</small></td>
        <td class="r">${brl(c.sales)}</td><td class="r">${brl(c.withdrawalsTotal)}</td>
        <td class="r ${Math.abs(c.totalDiff) < 0.01 ? 'ok' : 'bad'}"><strong>${Math.abs(c.totalDiff) < 0.01 ? 'Sem diferença' : (c.totalDiff > 0 ? 'Sobra ' : 'Falta ') + brl(Math.abs(c.totalDiff))}</strong>${c.note ? `<small>${esc(c.note)}</small>` : ''}</td>
        <td class="r"><button class="adm-btn adm-btn-ghost adm-btn-sm" onclick="ImperadorAdmin.caixaDetalhe(${jsq(c.id)})">${I('eye', 15)} Ver</button></td></tr>`).join('')}</tbody></table></div></div>` : '';
    return head + hist;
  }
  function caixaSangria() {
    openModal({
      title: 'Sangria do caixa', subtitle: 'Retirada de dinheiro da gaveta', icon: 'download', size: 'sm',
      body: `<div class="adm-form"><label class="adm-field"><span>Valor (R$)</span><input id="sgAmt" type="number" min="0" step="0.01" /></label>
        <label class="adm-field"><span>Motivo *</span><input id="sgWhy" maxlength="120" placeholder="Ex.: depósito no banco, pagamento de gelo" /></label></div>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.act('caixa_sangria',{amount:document.getElementById('sgAmt').value,reason:document.getElementById('sgWhy').value})">${I('save', 16)} Registrar</button>`
    });
  }
  function caixaFechar() {
    openModal({
      title: 'Fechar caixa', subtitle: 'Informe o que foi contado em cada forma de pagamento', icon: 'lock', size: 'md',
      body: `<div class="adm-form-grid g2">${PAY_FORMS.map(([k, l]) => `<label class="adm-field"><span>${l}${k === 'dinheiro' ? ' (gaveta, com o troco)' : ''}</span><input id="cf_${k}" type="number" min="0" step="0.01" value="0" /></label>`).join('')}
        <label class="adm-field span2"><span>Observação (obrigatória se houver diferença)</span><input id="cfNote" maxlength="300" /></label></div>`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="ImperadorAdmin.closeModal()">Cancelar</button>
        <button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.caixaFecharOk()">${I('lock', 16)} Fechar caixa</button>`
    });
  }
  async function caixaFecharOk() {
    const counted = Object.fromEntries(PAY_FORMS.map(([k]) => [k, document.getElementById('cf_' + k).value]));
    const note = document.getElementById('cfNote').value;
    if (!await ImperadorUI.ask('Confirmar o fechamento do caixa? Depois de fechado não é possível alterar.')) return;
    const before = new Set(erpL('cashSessions').filter(c => c.status === 'fechado').map(c => c.id));
    await act('caixa_fechar', { counted, note });
    const novo = erpL('cashSessions').find(c => c.status === 'fechado' && !before.has(c.id));
    if (novo) caixaDetalhe(novo.id);
  }
  function caixaDetalhe(id) {
    const c = erpL('cashSessions').find(x => x.id === id);
    if (!c) return;
    openModal({
      title: 'Conferência do caixa', subtitle: `${fmtDate(String(c.openedAt).slice(0, 16))} até ${fmtDate(String(c.closedAt).slice(0, 16))}`, icon: 'receipt', size: 'lg',
      body: `<div class="adm-detail-grid"><div><small>Abriu</small><strong>${esc(c.openedBy)}</strong></div><div><small>Fechou</small><strong>${esc(c.closedBy)}</strong></div>
        <div><small>Fundo de troco</small><strong>${brl(c.openingFloat)}</strong></div><div><small>Sangrias</small><strong>${brl(c.withdrawalsTotal)}</strong></div></div>
        <div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Forma</th><th class="r">Sistema</th><th class="r">Esperado</th><th class="r">Contado</th><th class="r">Diferença</th></tr></thead>
        <tbody>${PAY_FORMS.map(([k, l]) => { const d = Number((c.diff || {})[k]) || 0; return `<tr><td>${l}</td><td class="r">${brl((c.system || {})[k])}</td><td class="r">${brl((c.expected || {})[k])}</td><td class="r">${brl((c.counted || {})[k])}</td><td class="r ${Math.abs(d) < 0.01 ? '' : 'bad'}"><strong>${Math.abs(d) < 0.01 ? '—' : (d > 0 ? '+' : '') + brl(d)}</strong></td></tr>`; }).join('')}</tbody>
        <tfoot><tr><td colspan="4">Diferença total</td><td class="r ${Math.abs(c.totalDiff) < 0.01 ? 'ok' : 'bad'}"><strong>${brl(c.totalDiff)}</strong></td></tr></tfoot></table></div>
        ${c.note ? `<div class="adm-note">${I('note', 16)} <span>${esc(c.note)}</span></div>` : ''}`,
      footer: `<button class="adm-btn adm-btn-ghost" onclick="window.print()">${I('printer', 16)} Imprimir</button><button class="adm-btn adm-btn-primary" onclick="ImperadorAdmin.closeModal()">Fechar</button>`
    });
  }

  // ---------------------------------------------------------------- Pagamento de pedido
  async function reopenPay(id) {
    const reason = await ImperadorUI.input('Motivo para reabrir o pagamento (fica registrado):');
    if (reason) act('pedido_atualizar', { id, paymentStatus: 'pendente', reason });
  }

  // ---------------------------------------------------------------- Estratégia
  function monthShift(ym, n) { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
  function trend(cur, prev) {
    if (!prev) return cur ? 'sem base no mês anterior' : '';
    const v = (cur - prev) / Math.abs(prev) * 100;
    return `<span class="${v >= 0 ? 'ok' : 'bad'}">${v >= 0 ? '▲' : '▼'} ${pct(Math.abs(v))}</span> vs mês anterior`;
  }
  function hbars(rows, fmt = brl) {
    const max = Math.max(1, ...rows.map(r => r.value));
    return `<div class="adm-hbars">${rows.map(r => `<div class="adm-hbar"><span>${esc(r.label)}</span><div><i style="width:${Math.max(2, r.value / max * 100)}%"></i></div><strong>${fmt(r.value)}</strong></div>`).join('')}</div>`;
  }
  function mEstrategia() {
    const m = view.estrategiaMes || thisMonth();
    const d = dre(m), p = dre(monthShift(m, -1));
    const orders = validOrders().filter(o => orderDay(o).slice(0, 7) === m);
    const fixedCosts = d.fixed + d.payroll;
    const marginRate = d.revenue ? (d.gross - d.commissions) / d.revenue : 0;
    const breakEven = marginRate > 0 ? fixedCosts / marginRate : 0;
    const isCurrent = m === thisMonth();
    const [y, mo] = m.split('-').map(Number);
    const daysInMonth = new Date(y, mo, 0).getDate();
    const daysGone = isCurrent ? new Date().getDate() : daysInMonth;
    const projection = daysGone ? d.revenue / daysGone * daysInMonth : 0;
    const projNet = projection * marginRate - fixedCosts;
    const reached = breakEven ? Math.min(100, d.revenue / breakEven * 100) : 0;

    // Curva ABC e margem por item
    const items = {};
    orders.forEach(o => (o.items || []).forEach(l => {
      const k = l.itemId || l.name;
      const it = items[k] = items[k] || { name: l.name, qty: 0, revenue: 0, cost: 0 };
      it.qty += Number(l.qty) || 0; it.revenue += (Number(l.price) || 0) * (Number(l.qty) || 0); it.cost += (Number(l.costPrice) || 0) * (Number(l.qty) || 0);
    }));
    const list = Object.values(items).sort((a, b) => b.revenue - a.revenue);
    const totalRev = list.reduce((s, x) => s + x.revenue, 0) || 1;
    let acc = 0;
    list.forEach(x => { acc += x.revenue; x.share = x.revenue / totalRev * 100; x.cls = acc / totalRev <= 0.8 ? 'A' : acc / totalRev <= 0.95 ? 'B' : 'C'; x.margin = x.revenue ? (x.revenue - x.cost) / x.revenue * 100 : 0; });
    const lowMargin = list.filter(x => x.revenue > 0 && x.cost > 0 && x.margin < 50).sort((a, b) => a.margin - b.margin).slice(0, 6);

    // Dia da semana e horário
    const wd = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(l => ({ label: l, value: 0 }));
    const hours = {};
    orders.forEach(o => {
      const day = orderDay(o);
      if (day) wd[new Date(day + 'T12:00:00').getDay()].value += Number(o.subtotal) || 0;
      const h = String(o.ts || '').slice(11, 13) || String(o.createdAt || '').slice(11, 13);
      if (h) hours[h] = (hours[h] || 0) + (Number(o.subtotal) || 0);
    });
    const hourRows = Object.keys(hours).sort().map(h => ({ label: `${h}h`, value: hours[h] }));
    const sellers = sellerStats(m).filter(s => s.subtotal > 0).slice(0, 6);

    // Estoque parado: produtos com saldo e sem saída nos últimos 30 dias
    const lim = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const moved = new Set(erpL('movements').filter(x => String(x.at || x.ts || '').slice(0, 10) >= lim && /venda|saida|baixa|consumo/i.test(String(x.type || x.kind || ''))).map(x => x.productId));
    const stale = products().filter(pr => pr.active !== false && totalUnits(pr) > 0 && !moved.has(pr.id))
      .map(pr => ({ name: pr.name, value: totalUnits(pr) * (Number(pr.avgCost) || 0) })).filter(x => x.value > 0).sort((a, b) => b.value - a.value).slice(0, 6);

    const months = [];
    for (let i = 5; i >= 0; i--) { const k = monthShift(m, -i); const x = dre(k); months.push({ key: k, label: monthLabel(k).replace(/ de \d{4}$/, '').slice(0, 3), total: x.revenue, net: x.net }); }
    const tips = [];
    if (d.revenue && d.cmv / d.revenue > 0.4) tips.push(`O CMV está em ${pct(d.cmv / d.revenue * 100)} do faturamento. Para bar, o ideal fica entre 25% e 35%: revise preços ou fichas técnicas dos itens de margem baixa.`);
    if (d.revenue && d.payroll / d.revenue > 0.3) tips.push(`A folha consome ${pct(d.payroll / d.revenue * 100)} do faturamento. Acima de 30% aperta o resultado.`);
    if (breakEven && isCurrent && projection < breakEven) tips.push(`No ritmo atual o mês fecha em ${brl(projection)}, abaixo do ponto de equilíbrio (${brl(breakEven)}). Faltam ${brl(Math.max(0, breakEven - d.revenue))} em vendas.`);
    if (lowMargin.length) tips.push(`${lowMargin.length} item(ns) vendem com margem abaixo de 50%. Veja a lista abaixo.`);
    if (stale.length) tips.push(`Há ${brl(stale.reduce((s, x) => s + x.value, 0))} parados em estoque sem saída há 30 dias. Faça promoção ou pare de comprar.`);
    const pendFix = despesasMes(m).filter(r => !r.paid).length, pendFolha = folhaMes(m).filter(r => !r.paid).length;
    if (pendFix || pendFolha) tips.push(`Pendências do mês: ${pendFix} despesa(s) e ${pendFolha} salário(s) ainda não pagos.`);

    return `
      <div class="adm-toolbar"><div class="adm-toolbar-left">${I('calendar', 18)} ${monthOptions('estrategiaMes')}</div></div>
      <div class="adm-kpis">
        ${kpi('Faturamento', brl(d.revenue), trend(d.revenue, p.revenue), 'cart')}
        ${kpi('Lucro bruto', brl(d.gross), `Margem ${pct(d.revenue ? d.gross / d.revenue * 100 : 0)}`, 'chart')}
        ${kpi('Lucro líquido', brl(d.net), trend(d.net, p.net), 'wallet', d.net >= 0 ? 'tone-ok' : 'tone-bad')}
        ${kpi('Ticket médio', brl(d.orders ? d.revenue / d.orders : 0), `${d.orders} pedidos`, 'receipt')}
      </div>
      <div class="adm-grid-2">
        <div class="adm-card"><div class="adm-card-head"><h3>${I('bolt', 18)} Ponto de equilíbrio</h3></div>
          <div class="adm-meter"><div class="adm-meter-bar"><i style="width:${reached}%" class="${reached >= 100 ? 'ok' : ''}"></i></div>
            <div class="adm-meter-legend"><span>${brl(d.revenue)} vendidos</span><span>meta ${brl(breakEven)}</span></div></div>
          <div class="adm-dre-line"><span>Custos fixos do mês<small>despesas + folha</small></span><strong>${brl(fixedCosts)}</strong></div>
          <div class="adm-dre-line"><span>Margem de contribuição<small>após CMV e comissões</small></span><strong>${pct(marginRate * 100)}</strong></div>
          ${isCurrent ? `<div class="adm-dre-line sub"><span>Projeção do mês<small>ritmo de ${daysGone} dia(s)</small></span><strong>${brl(projection)}</strong></div>
          <div class="adm-dre-line total ${projNet >= 0 ? 'ok' : 'bad'}"><span>Resultado projetado</span><strong>${brl(projNet)}</strong></div>` : ''}
        </div>
        <div class="adm-card"><div class="adm-card-head"><h3>${I('chart', 18)} Indicadores</h3></div>
          <div class="adm-dre-line"><span>CMV<small>custo das mercadorias / faturamento</small></span><strong class="${d.revenue && d.cmv / d.revenue > 0.4 ? 'bad' : ''}">${pct(d.revenue ? d.cmv / d.revenue * 100 : 0)}</strong></div>
          <div class="adm-dre-line"><span>Folha<small>salários e bônus / faturamento</small></span><strong>${pct(d.revenue ? d.payroll / d.revenue * 100 : 0)}</strong></div>
          <div class="adm-dre-line"><span>Despesas fixas<small>/ faturamento</small></span><strong>${pct(d.revenue ? d.fixed / d.revenue * 100 : 0)}</strong></div>
          <div class="adm-dre-line"><span>Comissões<small>/ faturamento</small></span><strong>${pct(d.revenue ? d.commissions / d.revenue * 100 : 0)}</strong></div>
          <div class="adm-dre-line"><span>Compras × CMV<small>comprado no mês ÷ consumido</small></span><strong>${d.cmv ? pct(d.purchases / d.cmv * 100) : '—'}</strong></div>
        </div>
      </div>
      ${tips.length ? `<div class="adm-card adm-insights"><div class="adm-card-head"><h3>${I('sparkles', 18)} O que olhar agora</h3></div><ul>${tips.map(t => `<li>${t}</li>`).join('')}</ul></div>` : ''}
      <div class="adm-grid-2">
        <div class="adm-card"><div class="adm-card-head"><h3>Faturamento dos últimos 6 meses</h3></div>${barChart(months)}</div>
        <div class="adm-card"><div class="adm-card-head"><h3>Vendas por dia da semana</h3></div>${hbars(wd)}</div>
      </div>
      <div class="adm-grid-2">
        <div class="adm-card"><div class="adm-card-head"><h3>Horários de pico</h3></div>${hourRows.length ? hbars(hourRows) : empty('clock', 'Sem vendas no mês')}</div>
        <div class="adm-card"><div class="adm-card-head"><h3>${I('trophy', 18)} Vendedores</h3></div>${sellers.length ? hbars(sellers.map(s => ({ label: s.name, value: s.subtotal }))) : empty('users', 'Sem vendas no mês')}</div>
      </div>
      <div class="adm-card adm-card-flush"><div class="adm-card-head pad"><h3>Curva ABC dos itens</h3><span class="muted">A = 80% do faturamento</span></div>${list.length ? `<div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>Classe</th><th>Item</th><th class="r">Qtd.</th><th class="r">Faturamento</th><th class="r">% do total</th><th class="r">Lucro bruto</th><th class="r">Margem</th></tr></thead>
        <tbody>${list.slice(0, 25).map(x => `<tr><td><span class="adm-abc abc-${x.cls}">${x.cls}</span></td><td>${esc(x.name)}</td><td class="r">${qtyFmt(x.qty)}</td><td class="r">${brl(x.revenue)}</td><td class="r">${pct(x.share)}</td><td class="r">${brl(x.revenue - x.cost)}</td><td class="r ${x.cost && x.margin < 50 ? 'bad' : 'ok'}">${x.cost ? pct(x.margin) : '—'}</td></tr>`).join('')}</tbody></table></div>` : empty('tag', 'Sem vendas no mês')}</div>
      ${stale.length ? `<div class="adm-card"><div class="adm-card-head"><h3>${I('box', 18)} Dinheiro parado no estoque (sem saída há 30 dias)</h3></div>${hbars(stale)}</div>` : ''}`;
  }

  // ---------------------------------------------------------------- Registro de atividades
  function iamAuditoria() {
    const q = (view.auditQ || '').toLowerCase();
    const who = view.auditUser || '';
    const all = erpL('audit');
    const users = [...new Set(all.map(a => a.user).filter(Boolean))].sort();
    const list = all.filter(a => (!who || a.user === who) && (!q || `${a.label} ${a.detail} ${a.ref}`.toLowerCase().includes(q))).slice(0, 300);
    return `<div class="adm-toolbar"><div class="adm-toolbar-left">
        <div class="adm-search">${I('search', 16)}<input placeholder="Buscar ação, pedido, produto…" value="${esc(view.auditQ || '')}" onchange="ImperadorAdmin.setView('auditQ', this.value)" /></div>
        <select class="adm-select" onchange="ImperadorAdmin.setView('auditUser', this.value)"><option value="">Todos os usuários</option>${users.map(u => `<option ${u === who ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></div>
        <span class="muted">${all.length} registro(s) guardados</span></div>
      <div class="adm-card adm-card-flush">${list.length ? `<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Quando</th><th>Quem</th><th>O que fez</th><th>Detalhe</th></tr></thead>
        <tbody>${list.map(a => `<tr><td class="adm-nowrap">${fmtDate(String(a.at).slice(0, 16))}</td><td><strong>${esc(a.user || '—')}</strong></td><td>${esc(a.label)}</td><td><small>${esc(a.detail || '')}${a.ref ? ` · ${esc(a.ref)}` : ''}</small></td></tr>`).join('')}</tbody></table></div>` : empty('clock', 'Nenhuma atividade encontrada')}</div>`;
  }

  // ---------------------------------------------------------------- Tema claro / escuro
  function themeToggle() {
    const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    if (window.ImperadorTheme) window.ImperadorTheme.set(cur);
    rerender();
  }

  return {
    trocarFoto, salvarPreco, editarItem, salvarItem, novoItemNaSecao, excluirItem, editarSecao, salvarSecao, editarFrase, tirarFrase, excluirSecao, render, afterRender, isLoggedIn, me, can, level, applyServer, refresh, sessionInvalid: expire, setView, act, closeModal, openModal,
    doLogin, logout, togglePass, openPasswordModal, savePassword,
    openReceipt, dSet, rowSet, rowNP, rowProduct, rowAdd, rowDel, saveReceipt, deleteReceipt, viewReceipt, reviewReceipt,
    openProduct, saveProduct, openTransfer, trRoute, trPreview, doTransfer, openAdjust,
    openRecipe, rcSet, rcRow, rcAdd, rcDel, rcUseSuggested, saveRecipe,
    openPdv, pdvFilter, pdvAdd, pdvQty, pdvSet, pdvFinish, viewOrder, taxaPedido, passarVenda, chamadoPara, entregaTaxa, cancelOrder, openPay,
    sellerDetail, openExpense, openEmployee, saveEmployee,
    openUser, userRole, userPerm, saveUser, deleteUser,
    tvPromoAdd, tvPromoToggle, tvPromoDel, tvCall, tvBirthday, tvRei, reiBebida, reiEnviarFoto, tvConectar, tvAdsTexto, tvAdsImagem, bebidaNova, bebidaPreco, bebidaExcluir, openSellItem, siPreview,
    invSet, invSave, invFinish, invCsv, invPrint, reportCsv,
    chatOpen, chatSend, chatClose, readNote, readNoteText, noteTextToggle, noteManual, openNoteFile, safetyApplyAll, musAdmSearch, musAdmAdd, musGeoHere, musGeoToggle, musGeoPaste,
    folhaPagar, folhaEstornar, folhaVale, folhaValeExcluir, despesaPagar, despesaEstornar, caixaSangria, caixaFechar, caixaFecharOk, caixaDetalhe, reopenPay, radioVal, themeToggle,
    restockToggle, openPO, poSet, poFillContact, poRow, poRowAdd, poRowDel, savePO, poFromSupplier, poFromSelection, sendPO, poMark, printPO, receiptFromPO, openRole, rolePerm, saveRole, deleteRole, openDevice, endSessions
  };
})();
window.ImperadorAdmin = ImperadorAdmin;
