/* ==========================================================================
   IMPERADOR — Diálogos do sistema (no lugar do confirm/prompt do navegador)
   Vidro fosco (glassmorphism), teclado (Enter / Esc), foco preso no diálogo.
     ImperadorUI.ask('Excluir este produto?')            -> Promise<boolean>
     ImperadorUI.ask('Texto', { danger, ok, cancel, title })
     ImperadorUI.input('Motivo do cancelamento:')        -> Promise<string|null>
   ========================================================================== */
const ImperadorUI = (() => {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const icon = (n, s = 22) => (window.ImperadorIcons ? ImperadorIcons.svg(n, s) : '');
  let open = null;

  // Ação perigosa? Escolhe cor, ícone e o texto do botão a partir da pergunta
  const VERBOS = [
    [/^\s*(excluir|apagar)/i, 'Excluir'], [/^\s*remover/i, 'Remover'], [/^\s*cancelar/i, 'Cancelar'],
    [/^\s*encerrar/i, 'Encerrar'], [/^\s*limpar/i, 'Limpar'], [/^\s*desvincular/i, 'Desvincular'],
    [/^\s*finalizar/i, 'Finalizar'], [/^\s*iniciar/i, 'Iniciar'], [/^\s*liberar/i, 'Liberar'],
    [/^\s*(criar|gerar)/i, 'Criar'], [/^\s*trocar/i, 'Trocar'], [/^\s*restaurar/i, 'Restaurar'],
  ];
  const PERIGO = /^\s*(excluir|apagar|remover|cancelar|encerrar|limpar|desvincular|restaurar)/i;

  function split(msg) {
    const txt = String(msg || '').trim();
    const parts = txt.split(/\n\s*\n/);
    let title = parts.shift();
    let body = parts.join('\n\n');
    // Pergunta longa numa linha só: título até o "?" e o resto no corpo
    if (!body) {
      const m = title.match(/^(.{6,140}?\?)\s+(.+)$/s);
      if (m) { title = m[1]; body = m[2]; }
    }
    return { title, body };
  }

  function show({ msg, danger, ok, cancel, title, inputLabel, value, placeholder, required }) {
    if (open) open.finish(null);
    const s = split(msg);
    const heading = title || s.title;
    const body = title ? msg : s.body;
    const verbo = String(heading).replace(/^\s*(tem certeza que\s+)?deseja\s+/i, '');
    const isDanger = danger != null ? danger : PERIGO.test(verbo);
    const okText = ok || (VERBOS.find(([re]) => re.test(verbo)) || [0, 'Confirmar'])[1];
    return new Promise((resolve) => {
      const prevFocus = document.activeElement;
      const root = document.createElement('div');
      root.className = 'iui-root';
      root.innerHTML = `
        <div class="iui-backdrop"></div>
        <div class="iui-card ${isDanger ? 'danger' : ''}" role="alertdialog" aria-modal="true" aria-labelledby="iuiTitle" aria-describedby="iuiBody">
          <div class="iui-icon">${icon(isDanger ? 'trash' : inputLabel != null ? 'edit' : 'info', 24)}</div>
          <h3 id="iuiTitle">${esc(heading)}</h3>
          ${body ? `<p id="iuiBody">${esc(body).replace(/\n/g, '<br>')}</p>` : ''}
          ${inputLabel != null ? `<textarea class="iui-input" rows="3" placeholder="${esc(placeholder || '')}">${esc(value || '')}</textarea>` : ''}
          <div class="iui-actions">
            <button type="button" class="iui-btn ghost" data-r="0">${esc(cancel || 'Voltar')}</button>
            <button type="button" class="iui-btn ${isDanger ? 'danger' : 'primary'}" data-r="1">${esc(okText)}</button>
          </div>
        </div>`;
      document.body.appendChild(root);
      document.body.classList.add('iui-lock');
      const input = root.querySelector('.iui-input');
      const okBtn = root.querySelector('[data-r="1"]');
      requestAnimationFrame(() => root.classList.add('in'));
      setTimeout(() => (input || (isDanger ? root.querySelector('[data-r="0"]') : okBtn)).focus(), 30);

      const finish = (r) => {
        if (!open || open.root !== root) return;
        open = null;
        document.removeEventListener('keydown', onKey, true);
        root.classList.remove('in');
        root.classList.add('out');
        setTimeout(() => { root.remove(); if (!open) document.body.classList.remove('iui-lock'); }, 180);
        try { if (prevFocus && prevFocus.focus) prevFocus.focus(); } catch (e) { /* ignora */ }
        resolve(r);
      };
      const accept = () => {
        if (input) {
          const v = input.value.trim();
          if (required && !v) { input.classList.add('err'); input.focus(); return; }
          finish(v);
        } else finish(true);
      };
      const decline = () => finish(input ? null : false);
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); decline(); }
        else if (e.key === 'Enter' && !(input && e.shiftKey) && !(document.activeElement && document.activeElement.dataset.r === '0')) { e.preventDefault(); e.stopPropagation(); accept(); }
        else if (e.key === 'Tab') {
          const f = [...root.querySelectorAll('textarea, button')];
          const i = f.indexOf(document.activeElement);
          e.preventDefault();
          f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
        }
      };
      document.addEventListener('keydown', onKey, true);
      root.querySelector('.iui-backdrop').addEventListener('click', decline);
      root.querySelector('[data-r="0"]').addEventListener('click', decline);
      okBtn.addEventListener('click', accept);
      if (input) input.addEventListener('input', () => input.classList.remove('err'));
      open = { root, finish };
    });
  }

  function ask(msg, opts = {}) { return show(Object.assign({ msg }, opts)).then(r => r === true); }
  function input(msg, opts = {}) { return show(Object.assign({ msg, inputLabel: '', required: true, danger: false }, opts)); }

  return { ask, input };
})();
window.ImperadorUI = ImperadorUI;
