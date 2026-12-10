/* Tema claro / escuro de todo o sistema. Carregado no <head> para não piscar. */
(function () {
  var KEY = 'IMPERADOR_THEME';
  function get() { try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch (e) { return 'dark'; } }
  function apply(t) {
    document.documentElement.setAttribute('data-theme', t);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#f6f1e7' : '#0f0e0c');
  }
  apply(get());
  window.ImperadorTheme = {
    get: get,
    set: function (t) { try { localStorage.setItem(KEY, t); } catch (e) { /* ignora */ } apply(t); },
    toggle: function () { var t = get() === 'light' ? 'dark' : 'light'; this.set(t); return t; }
  };
})();
