/* Só o que o código da TV usa e pode faltar em navegador antigo.
   fetch, Promise e URLSearchParams não entram: o código da TV usa XMLHttpRequest e callbacks. */
(function () {
  var E = window.Element && Element.prototype;
  if (E && !E.matches) E.matches = E.webkitMatchesSelector || E.msMatchesSelector || function () { return false; };
  if (E && !E.closest) E.closest = function (s) { var n = this; while (n && n.nodeType === 1) { if (n.matches(s)) return n; n = n.parentNode; } return null; };
  if (!Date.now) Date.now = function () { return new Date().getTime(); };
  if (!window.console) window.console = { log: function () {}, warn: function () {}, error: function () {} };
})();
