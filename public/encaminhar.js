// Roda antes de tudo na abertura (/). As rotas do laboratório moraram em "/" até a v0.1, e há
// links por aí (o atestado verificável #/conferir/..., #/estrategia/..., #/banco, #/agentes):
// eles seguem para /app.html com o mesmo fragmento, sem piscar a abertura no meio.
(function () {
  var h = location.hash || "";
  if (/^#\/(conferir|estrategia|banco|agentes|experimento)(\/|\?|$)/.test(h) || h === "#/") {
    location.replace("app.html" + (h === "#/" ? "" : h));
  }
})();
