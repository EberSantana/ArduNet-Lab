/* Uso offline do ArduNet Lab · Prof. Eber Santana
 * Tenta a internet primeiro (sempre a versão mais nova) e, sem rede, usa a cópia guardada.
 * O download completo é feito pelo portal (Ajustes > Uso offline); sem baixar, o que o aluno já abriu também fica guardado. */
var RUN = "ardunet-runtime-v1";
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
function comTempo(p, ms) { return new Promise(function (ok, no) { var t = setTimeout(function () { no(new Error("tempo")); }, ms); p.then(function (r) { clearTimeout(t); ok(r); }, function (er) { clearTimeout(t); no(er); }); }); }
async function internetPrimeiro(req) {
  try {
    var res = await comTempo(fetch(req), 6000);
    if (res && res.ok) { var c = await caches.open(RUN); c.put(req, res.clone()); }
    return res;
  } catch (err) {
    var g = await caches.match(req, { ignoreSearch: true });
    if (g) return g;
    if (req.mode === "navigate") { var i = await caches.match(new URL("./", self.registration.scope).href, { ignoreSearch: true }) || await caches.match(new URL("index.html", self.registration.scope).href, { ignoreSearch: true }); if (i) return i; }
    return Response.error();
  }
}
self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var u = new URL(req.url);
  if (u.origin === self.location.origin && (u.pathname.indexOf("/ArduNet-Lab/") === 0 || u.pathname.indexOf("/disciplinas/") === 0)) e.respondWith(internetPrimeiro(req));
});
