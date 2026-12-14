/* Mapa 3D animado da rede do ArduNet Lab · Prof. Eber Santana
 * Carregado só quando o aluno vê a Visão geral (import dinâmico). Usa three.js (MIT, em vendor/).
 * Funciona offline. Se o navegador não abrir WebGL, o mapa 2D continua na tela. */
import * as THREE from "./vendor/three.module.min.js";

let atual = null;

export function desmontar() {
  if (!atual) return;
  atual.parar();
  atual = null;
}

/* nos: [{id,t,s,d}] com ids pc, sw, rt, m0..m7. opc.aoAbrir(id): chamada pelo botão "Abrir módulo". */
export function montar(raiz, nos, opc) {
  desmontar();
  const cv = document.createElement("canvas");
  let gl = null;
  try { gl = cv.getContext("webgl2") || cv.getContext("webgl"); } catch (e) { gl = null; }
  if (!gl) return false;
  atual = new Mapa(raiz, nos, opc || {}, cv);
  return true;
}

/* ---------- utilidades ---------- */
function mat(c, o) { return new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.55, metalness: 0.08 }, o || {})); }
function caixa(w, h, d, c, o) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c, o)); }
function cil(rt, rb, h, c, seg, o) { return new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 20), mat(c, o)); }

function rotulo(txt, sub, cor) {
  const c = document.createElement("canvas"), x = c.getContext("2d");
  const W = 512, H = sub ? 150 : 100;
  c.width = W; c.height = H;
  x.fillStyle = "rgba(255,255,255,0.95)";
  const r = 22;
  x.beginPath(); x.moveTo(r, 0); x.lineTo(W - r, 0); x.quadraticCurveTo(W, 0, W, r); x.lineTo(W, H - r); x.quadraticCurveTo(W, H, W - r, H); x.lineTo(r, H); x.quadraticCurveTo(0, H, 0, H - r); x.lineTo(0, r); x.quadraticCurveTo(0, 0, r, 0); x.closePath(); x.fill();
  x.lineWidth = 6; x.strokeStyle = cor || "#0B1F3B"; x.stroke();
  x.fillStyle = "#0B1F3B"; x.textAlign = "center"; x.font = "700 46px system-ui, sans-serif";
  x.fillText(txt, W / 2, sub ? 62 : 66);
  if (sub) { x.fillStyle = "#1F4F33"; x.font = "500 34px ui-monospace, monospace"; x.fillText(sub, W / 2, 118); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  const esc = 0.024;
  s.scale.set(W * esc, H * esc, 1);
  s.renderOrder = 10;
  return s;
}

const COR_PED = 0x16a34a, COR_RESP = 0x2563eb, COR_BC = 0xea580c;
const QUIETO = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

class Mapa {
  constructor(raiz, nos, opc, cv) {
    this.raiz = raiz; this.cv = cv; this.opc = opc;
    this.info = {}; nos.forEach(n => { this.info[n.id] = n; });
    this.clicaveis = []; this.pacotes = []; this.cabos = {}; this.no = {}; this.portas = {}; this.vivo = true; this.visivel = true;
    this.auto = !QUIETO; this.trafegoAuto = !QUIETO; this.proximoAuto = 0.6; this.pausaGiro = 0;
    raiz.innerHTML = "";
    raiz.classList.add("b3d");
    raiz.appendChild(cv);
    cv.setAttribute("role", "img");
    cv.setAttribute("aria-label", "Mapa 3D da rede do laboratório: as portas LAN do roteador no centro, ligadas ao PC, ao roteador e a oito módulos Arduino. Arraste para girar, use a roda ou dois dedos para aproximar e toque em um equipamento para ver um ping.");
    this.ui();
    this.r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
    this.r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.05;
    this.cena = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(40, 1, 0.5, 2000);
    this.alvo = new THREE.Vector3(0, 0, -6);
    this.orb = { th: 0.5, ph: 0.95, raio: 175 };
    this.orbAlvo = Object.assign({}, this.orb);
    this.luzes(); this.piso(); this.switch(); this.pc(); this.roteador(); this.modulos(); this.selecao();
    this.controles();
    this.ajusta();
    this.ro = new ResizeObserver(() => this.ajusta()); this.ro.observe(raiz);
    if (typeof IntersectionObserver === "function") { this.io = new IntersectionObserver(es => { this.visivel = es[0].isIntersecting; }); this.io.observe(raiz); }
    this.relogio = new THREE.Clock();
    const laco = () => { if (!this.vivo) return; this.quadro = requestAnimationFrame(laco); if (this.visivel && !document.hidden) this.passo(); else this.relogio.getDelta(); };
    laco();
  }

  parar() {
    this.vivo = false;
    cancelAnimationFrame(this.quadro);
    if (this.ro) this.ro.disconnect();
    if (this.io) this.io.disconnect();
    this.cena.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    this.r.dispose();
  }

  /* ---------- interface por cima do canvas ---------- */
  ui() {
    const bar = document.createElement("div"); bar.className = "b3d-bar";
    bar.innerHTML = '<button type="button" data-m3="ping">▶ Ping do PC ao módulo 0</button><button type="button" data-m3="auto" aria-pressed="true">Tráfego: ligado</button><button type="button" data-m3="giro" aria-pressed="true">Girar sozinho: ligado</button><button type="button" data-m3="v-cima">Vista de cima</button><button type="button" data-m3="v-frente">Vista de frente</button>';
    const info = document.createElement("div"); info.className = "b3d-info"; info.hidden = true; info.setAttribute("role", "status"); info.setAttribute("aria-live", "polite");
    const leg = document.createElement("div"); leg.className = "b3d-leg"; leg.setAttribute("aria-live", "polite");
    leg.innerHTML = 'Arraste para girar · <b>toque em um equipamento</b> para ver um ping. <span class="m3-k"><i style="background:#16a34a"></i>pedido <i style="background:#2563eb"></i>resposta <i style="background:#ea580c"></i>broadcast</span>';
    this.raiz.appendChild(bar); this.raiz.appendChild(info); this.raiz.appendChild(leg);
    this.elBar = bar; this.elInfo = info; this.elLeg = leg;
    bar.addEventListener("click", e => {
      const b = e.target.closest("[data-m3]"); if (!b) return;
      const a = b.getAttribute("data-m3");
      if (a === "ping") this.ping("pc", "m0", true);
      else if (a === "auto") { this.trafegoAuto = !this.trafegoAuto; b.setAttribute("aria-pressed", String(this.trafegoAuto)); b.textContent = "Tráfego: " + (this.trafegoAuto ? "ligado" : "desligado"); }
      else if (a === "giro") { this.auto = !this.auto; b.setAttribute("aria-pressed", String(this.auto)); b.textContent = "Girar sozinho: " + (this.auto ? "ligado" : "desligado"); }
      else if (a === "v-cima") { this.orbAlvo.ph = 0.3; this.orbAlvo.raio = 175; this.pausa(); }
      else if (a === "v-frente") { this.orbAlvo.ph = 1.25; this.orbAlvo.th = 0; this.orbAlvo.raio = 165; this.pausa(); }
    });
    info.addEventListener("click", e => {
      if (e.target.closest(".b3d-x")) { info.hidden = true; this.limpaSel(); return; }
      const ab = e.target.closest("[data-abrir]");
      if (ab && this.opc.aoAbrir) this.opc.aoAbrir(ab.getAttribute("data-abrir"));
    });
  }

  mostra(n, extra) {
    const abrir = /^m\d$/.test(n.id) && this.opc.aoAbrir ? '<button type="button" class="b3d-abrir" data-abrir="' + n.id + '">Abrir este módulo</button>' : "";
    this.elInfo.hidden = false;
    this.elInfo.innerHTML = '<button type="button" class="b3d-x" aria-label="Fechar">×</button><b></b><div class="m3-ip"></div><div class="m3-d"></div><div class="m3-e"></div>' + abrir;
    this.elInfo.querySelector("b").textContent = n.t;
    this.elInfo.querySelector(".m3-ip").textContent = n.s;
    this.elInfo.querySelector(".m3-d").textContent = n.d;
    this.elInfo.querySelector(".m3-e").innerHTML = extra || "";
  }

  /* ---------- cena ---------- */
  luzes() {
    this.cena.add(new THREE.HemisphereLight(0xffffff, 0x9ca3af, 1.5));
    const d = new THREE.DirectionalLight(0xffffff, 1.5); d.position.set(60, 120, 80); d.castShadow = true; d.shadow.mapSize.set(2048, 2048); { const sc = d.shadow.camera; sc.left = -110; sc.right = 110; sc.top = 110; sc.bottom = -110; sc.near = 10; sc.far = 400; } d.shadow.bias = -0.0004; d.shadow.radius = 3; this.cena.add(d);
    const d2 = new THREE.DirectionalLight(0xffffff, 0.5); d2.position.set(-80, 60, -40); this.cena.add(d2);
  }

  piso() {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(82, 82, 1.5, 72), mat(0xf3f6fa, { roughness: 0.9 }));
    p.position.y = -0.8; this.cena.add(p);
    const g = new THREE.GridHelper(160, 16, 0xb8c4d4, 0xd6dde7); g.position.y = 0.02; this.cena.add(g);
    const an = new THREE.Mesh(new THREE.RingGeometry(80.5, 82, 72), new THREE.MeshBasicMaterial({ color: 0x1f7a45, side: THREE.DoubleSide }));
    an.rotation.x = -Math.PI / 2; an.position.y = 0.05; this.cena.add(an);
  }

  registra(id, grupo, brilhos) {
    this.no[id] = { g: grupo, mats: brilhos, flash: 0, pos: grupo.position.clone() };
    grupo.traverse(o => { if (o.isMesh) { o.userData.id = id; this.clicaveis.push(o); } });
    this.cena.add(grupo);
    const inf = this.info[id];
    if (inf) { const r = rotulo(inf.t, inf.s.replace("192.168.50", "…50"), id === "sw" ? "#374151" : "#1F7A45"); r.position.set(grupo.position.x, id === "sw" ? 12 : id === "pc" || id === "rt" ? 22 : 9, grupo.position.z); this.cena.add(r); }
  }

  switch() {
    const g = new THREE.Group();
    const corpo = caixa(30, 5.5, 11, 0x374151, { emissive: 0x22c55e, emissiveIntensity: 0 });
    corpo.position.y = 2.75; g.add(corpo);
    const faixa = caixa(30.2, 0.6, 11.2, 0x1f2937); faixa.position.y = 5.3; g.add(faixa);
    this.ledsSw = [];
    for (let i = 0; i < 10; i++) {
      const m = mat(0x14532d, { emissive: 0x22c55e, emissiveIntensity: 0.15 });
      const l = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1, 0.5), m);
      l.position.set(-12.5 + i * 2.8, 3.4, 5.75); g.add(l);
      const porta = caixa(2.2, 1.6, 0.4, 0x0b0f14); porta.position.set(-12.5 + i * 2.8, 1.5, 5.62); g.add(porta);
      this.ledsSw.push({ m, flash: 0, base: 0.15 });
    }
    g.position.set(0, 0, 0);
    this.registra("sw", g, [corpo.material]);
  }

  pc() {
    const g = new THREE.Group();
    const base = caixa(18, 1, 11, 0x14532d); base.position.y = 0.5; g.add(base);
    const hastes = cil(1, 1.4, 6, 0x374151, 16); hastes.position.y = 4; g.add(hastes);
    const tela = caixa(20, 12.5, 1.4, 0x111827, { emissive: 0x0b5d4e, emissiveIntensity: 0.25 }); tela.position.y = 11.5; g.add(tela);
    const vidro = new THREE.Mesh(new THREE.PlaneGeometry(18, 10.6), mat(0x0e7490, { emissive: 0x22d3ee, emissiveIntensity: 0.55, roughness: 0.3 }));
    vidro.position.set(0, 11.5, 0.74); g.add(vidro);
    this.telaPC = vidro.material;
    const tec = caixa(14, 0.8, 4.4, 0x9ca3af); tec.position.set(0, 1.4, 4.2); g.add(tec);
    g.position.set(-38, 0, -46); g.rotation.y = 0.35;
    this.registra("pc", g, [tela.material, vidro.material]);
  }

  roteador() {
    const g = new THREE.Group();
    const corpo = caixa(20, 3.4, 11, 0x2f9e41, { emissive: 0x22c55e, emissiveIntensity: 0 }); corpo.position.y = 1.7; g.add(corpo);
    [-7, 7].forEach(x => { const a = cil(0.45, 0.45, 12, 0x1f2937, 10); a.position.set(x, 9, -3.5); g.add(a); const b = cil(0.9, 0.9, 1, 0x1f2937, 10); b.position.set(x, 3.4, -3.5); g.add(b); });
    this.ledsRt = [];
    for (let i = 0; i < 4; i++) { const m = mat(0x14532d, { emissive: 0x22c55e, emissiveIntensity: 0.2 }); const l = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.7, 0.5), m); l.position.set(-6 + i * 2.2, 2.6, 5.55); g.add(l); this.ledsRt.push({ m, flash: 0, base: 0.2 }); }
    g.position.set(38, 0, -46); g.rotation.y = -0.35;
    this.registra("rt", g, [corpo.material]);
  }

  modulos() {
    const n = 8, R = 62;
    for (let i = 0; i < n; i++) {
      const ang = (-70 + i * 20) * Math.PI / 180;
      const x = R * Math.sin(ang), z = R * Math.cos(ang) - 4;
      const g = new THREE.Group();
      const placa = caixa(13, 1, 9, 0x0e6b8a, { emissive: 0x22c55e, emissiveIntensity: 0 }); placa.position.y = 0.9; g.add(placa);
      const shield = caixa(12.4, 1.1, 8.4, 0x14532d); shield.position.y = 2.0; g.add(shield);
      const rj = caixa(4.4, 3.2, 4.6, 0xcbd5e1, { metalness: 0.5, roughness: 0.4 }); rj.position.set(-4.4, 3.6, 0); g.add(rj);
      const usb = caixa(3.4, 2.4, 3.6, 0x9ca3af, { metalness: 0.5, roughness: 0.4 }); usb.position.set(-5.4, 2.1, -3.4); usb.visible = false; g.add(usb);
      const chip = caixa(4, 0.7, 2, 0x111827); chip.position.set(2, 2.9, 0); g.add(chip);
      const lm = mat(0x14532d, { emissive: 0x22c55e, emissiveIntensity: 0.2 });
      const led = new THREE.Mesh(new THREE.BoxGeometry(1, 0.6, 0.7), lm); led.position.set(4.6, 2.9, -2.4); g.add(led);
      for (let k = 0; k < 6; k++) { const p = caixa(0.5, 1.4, 0.5, 0x111827); p.position.set(-1.5 + k * 1.1, 2.2, 3.7); g.add(p); }
      g.position.set(x, 0, z);
      g.rotation.y = Math.atan2(-z, x); /* o RJ45 (lado -x da placa) aponta para o switch */
      this.registra("m" + i, g, [placa.material, lm]);
      this.no["m" + i].led = { m: lm, base: 0.2 };
      this.cabo("m" + i, i);
    }
    this.cabo("pc", -1); this.cabo("rt", -2);
  }

  /* cabo: curva do equipamento até uma porta do switch (a curva sempre é "nó → switch") */
  cabo(id, porta) {
    const no = this.no[id].g.position;
    let ini, fim;
    if (id === "pc") { ini = new THREE.Vector3(no.x + 6, 0.5, no.z + 4); fim = new THREE.Vector3(-9, 0.6, -5.6); }
    else if (id === "rt") { ini = new THREE.Vector3(no.x - 6, 0.5, no.z + 4); fim = new THREE.Vector3(9, 0.6, -5.6); }
    else {
      const px = -12.5 + (porta + 1) * 2.8;
      const dir = new THREE.Vector3(-no.x, 0, -no.z).normalize();
      ini = new THREE.Vector3(no.x + dir.x * 7.2, 0.7, no.z + dir.z * 7.2);
      fim = new THREE.Vector3(px, 1.5, 6.0);
    }
    const meio = ini.clone().lerp(fim, 0.5); meio.y = 0.5;
    const pts = id === "pc" || id === "rt" ? [ini, new THREE.Vector3(ini.x * 0.6 + fim.x * 0.4, 0.5, ini.z * 0.5 + fim.z * 0.5), fim] : [ini, meio, new THREE.Vector3(fim.x, 0.8, fim.z + 4), fim];
    const curva = new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.3);
    const tubo = new THREE.Mesh(new THREE.TubeGeometry(curva, 48, 0.32, 8, false), mat(id === "pc" || id === "rt" ? 0x16a34a : 0x6b7280, { roughness: 0.45 }));
    this.cena.add(tubo);
    this.cabos[id] = curva;
    this.portas[id] = porta >= 0 ? porta : (id === "pc" ? 1 : 8);
  }

  selecao() {
    const anel = new THREE.Mesh(new THREE.TorusGeometry(10, 0.5, 8, 40), new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.9 }));
    anel.rotation.x = Math.PI / 2; anel.visible = false; this.anel = anel; this.cena.add(anel);
  }

  limpaSel() { this.sel = null; if (this.anel) this.anel.visible = false; }

  /* ---------- tráfego ---------- */
  /* envia um pacote de a para b passando pelo switch; devolve a duração total */
  envia(a, b, cor, aoChegar) {
    const mk = new THREE.Mesh(new THREE.SphereGeometry(1.3, 14, 10), mat(cor, { emissive: cor, emissiveIntensity: 1.1, roughness: 0.3 }));
    mk.renderOrder = 5; this.cena.add(mk);
    const p = { m: mk, a, b, t: 0, dur: 1.5 + Math.random() * 0.2, cor, fim: aoChegar, passou: false };
    this.pacotes.push(p);
    this.acende(a, 0.8);
    return p;
  }

  acende(id, v) {
    const n = this.no[id]; if (n) n.flash = Math.max(n.flash, v);
    const pt = this.portas[id];
    if (pt !== undefined && this.ledsSw) { const l = pt >= 0 && pt < this.ledsSw.length ? this.ledsSw[pt] : null; if (l) l.flash = 1; }
    if (id === "rt") this.ledsRt.forEach(l => { l.flash = 1; });
    if (id === "pc") this.telaFlash = 1;
  }

  ping(origem, destino, abrePainel) {
    const rotulo = (this.info[origem] ? this.info[origem].t : origem) + " → " + (this.info[destino] ? this.info[destino].t : destino);
    if (abrePainel) {
      this.mostra(this.info[destino] || { id: destino, t: destino, s: "", d: "" }, "<b>Ping (ICMP):</b> " + rotulo + ". Verde = <i>echo request</i>; azul = <i>echo reply</i>. O switch aprende o MAC de cada porta e entrega só ao destino.");
    }
    this.envia(origem, destino, COR_PED, () => { this.acende(destino, 1); this.envia(destino, origem, COR_RESP, () => this.acende(origem, 0.8)); });
  }

  broadcast() {
    this.acende("sw", 1);
    for (let i = 0; i < 8; i++) { const p = this.envia("sw", "m" + i, COR_BC, () => this.acende("m" + i, 0.8)); p.dur = 1.1; }
    this.envia("sw", "pc", COR_BC, () => this.acende("pc", 0.8)).dur = 1.1;
    this.envia("sw", "rt", COR_BC, () => this.acende("rt", 0.8)).dur = 1.1;
  }

  trafegoAleatorio() {
    const m = "m" + Math.floor(Math.random() * 8), r = Math.random();
    if (r < 0.55) { this.envia(m, "pc", COR_PED, () => { this.acende("pc", 0.5); this.envia("pc", m, COR_RESP, () => this.acende(m, 0.5)); }); }
    else if (r < 0.8) { this.envia("pc", m, COR_PED, () => { this.acende(m, 0.7); this.envia(m, "pc", COR_RESP, () => this.acende("pc", 0.5)); }); }
    else { this.envia(m, "rt", COR_PED, () => { this.acende("rt", 0.6); this.envia("rt", m, COR_RESP, () => this.acende(m, 0.5)); }); }
  }

  /* ---------- controles ---------- */
  pausa() { this.pausaGiro = 5; }

  controles() {
    const cv = this.cv, ptrs = new Map();
    let arrastou = 0, dist0 = 0, raio0 = 0;
    cv.style.touchAction = "none";
    cv.addEventListener("pointerdown", e => {
      cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); arrastou = 0; this.pausa();
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; dist0 = Math.hypot(a.x - b.x, a.y - b.y); raio0 = this.orbAlvo.raio; }
    });
    cv.addEventListener("pointermove", e => {
      const p = ptrs.get(e.pointerId);
      if (!p) { this.sobre(e); return; }
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (ptrs.size === 1) { arrastou += Math.abs(dx) + Math.abs(dy); this.orbAlvo.th -= dx * 0.008; this.orbAlvo.ph = Math.min(1.45, Math.max(0.22, this.orbAlvo.ph - dy * 0.006)); this.pausa(); }
      else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (dist0) this.orbAlvo.raio = Math.min(280, Math.max(50, raio0 * dist0 / d)); arrastou += 10; }
    });
    const fim = e => { const era = ptrs.size; ptrs.delete(e.pointerId); if (era === 1 && arrastou < 6 && e.type === "pointerup") this.clique(e); if (ptrs.size < 2) dist0 = 0; };
    cv.addEventListener("pointerup", fim); cv.addEventListener("pointercancel", fim);
    cv.addEventListener("wheel", e => { e.preventDefault(); this.orbAlvo.raio = Math.min(280, Math.max(50, this.orbAlvo.raio * (1 + Math.sign(e.deltaY) * 0.1))); this.pausa(); }, { passive: false });
    cv.tabIndex = 0;
    cv.addEventListener("keydown", e => {
      const k = e.key;
      if (k === "ArrowLeft") this.orbAlvo.th += 0.12; else if (k === "ArrowRight") this.orbAlvo.th -= 0.12;
      else if (k === "ArrowUp") this.orbAlvo.ph = Math.max(0.22, this.orbAlvo.ph - 0.08); else if (k === "ArrowDown") this.orbAlvo.ph = Math.min(1.45, this.orbAlvo.ph + 0.08);
      else if (k === "+" || k === "=") this.orbAlvo.raio = Math.max(50, this.orbAlvo.raio * 0.9); else if (k === "-") this.orbAlvo.raio = Math.min(280, this.orbAlvo.raio * 1.1);
      else return;
      this.pausa(); e.preventDefault();
    });
  }

  acerto(e) {
    const r = this.cv.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(v, this.cam);
    const hit = ray.intersectObjects(this.clicaveis, false)[0];
    return hit ? hit.object.userData.id : null;
  }

  sobre(e) {
    if (e.pointerType === "touch") return;
    const agora = performance.now(); if (agora - (this.ultSobre || 0) < 60) return; this.ultSobre = agora;
    this.cv.style.cursor = this.acerto(e) ? "pointer" : "grab";
  }

  clique(e) {
    const id = this.acerto(e);
    if (!id) { this.elInfo.hidden = true; this.limpaSel(); return; }
    this.sel = id;
    const n = this.info[id];
    if (id === "sw") { this.mostra(n, "<b>Broadcast:</b> o switch repete o quadro (laranja) para todas as portas. Já o tráfego normal (ping) só sai pela porta do destino."); this.broadcast(); }
    else if (id === "pc") { this.mostra(n, "<b>Resposta ao ping:</b> o PC responde a quem perguntar. Veja o módulo 0 ser consultado."); this.ping("m0", "pc", false); }
    else this.ping("pc", id, true);
  }

  ajusta() {
    const w = this.raiz.clientWidth || 600, h = this.raiz.clientHeight || 420;
    this.r.setSize(w, h, false);
    this.cam.aspect = w / h;
    const hf = 2 * Math.atan(Math.tan(20 * Math.PI / 180) * 1.7);
    this.cam.fov = Math.max(40, Math.min(88, 2 * Math.atan(Math.tan(hf / 2) / this.cam.aspect) * 180 / Math.PI));
    this.cam.updateProjectionMatrix();
  }

  passo() {
    const dt = Math.min(0.05, this.relogio.getDelta()), t = this.relogio.elapsedTime;
    if (this.pausaGiro > 0) this.pausaGiro -= dt;
    else if (this.auto) this.orbAlvo.th += dt * 0.12;
    const o = this.orb, a = this.orbAlvo, k = 1 - Math.pow(0.001, dt);
    o.th += (a.th - o.th) * k; o.ph += (a.ph - o.ph) * k; o.raio += (a.raio - o.raio) * k;
    this.cam.position.set(this.alvo.x + o.raio * Math.sin(o.ph) * Math.sin(o.th), this.alvo.y + o.raio * Math.cos(o.ph), this.alvo.z + o.raio * Math.sin(o.ph) * Math.cos(o.th));
    this.cam.lookAt(this.alvo);
    /* tráfego automático */
    if (this.trafegoAuto) { this.proximoAuto -= dt; if (this.proximoAuto <= 0) { this.proximoAuto = 0.9 + Math.random() * 1.1; if (this.pacotes.length < 6) this.trafegoAleatorio(); } }
    /* pacotes: sobem pelo cabo de origem até o switch e descem pelo cabo do destino */
    for (let i = this.pacotes.length - 1; i >= 0; i--) {
      const p = this.pacotes[i]; p.t += dt / p.dur;
      if (p.t >= 1) { this.cena.remove(p.m); p.m.geometry.dispose(); p.m.material.dispose(); this.pacotes.splice(i, 1); if (p.fim) p.fim(); continue; }
      const ca = this.cabos[p.a], cb = this.cabos[p.b];
      if (p.t < 0.5) { if (ca) ca.getPointAt(1 - (p.t * 2), p.m.position); else p.m.position.set(0, 4, 0); }
      else { if (!p.passou) { p.passou = true; this.acende(p.b, 0.0); if (this.portas[p.b] !== undefined && this.ledsSw) { const l = this.ledsSw[this.portas[p.b]]; if (l) l.flash = 1; } this.no.sw.flash = Math.max(this.no.sw.flash, 0.5); } if (cb) cb.getPointAt((p.t - 0.5) * 2, p.m.position); else p.m.position.set(0, 4, 0); }
      p.m.position.y += 1.2;
      p.m.scale.setScalar(1 + 0.2 * Math.sin(t * 14));
    }
    /* brilhos e LEDs */
    Object.keys(this.no).forEach(id => {
      const n = this.no[id]; n.flash = Math.max(0, n.flash - dt * 1.6);
      n.mats.forEach(m => { if (m.emissive && id !== "pc") { m.emissive.setHex(0x22c55e); m.emissiveIntensity = n.flash * 0.9; } });
      if (n.led) n.led.m.emissiveIntensity = n.led.base + n.flash * 1.4 + (Math.sin(t * 3 + id.charCodeAt(1)) > 0.92 ? 0.7 : 0);
    });
    if (this.telaFlash) { this.telaFlash = Math.max(0, this.telaFlash - dt * 1.5); this.telaPC.emissiveIntensity = 0.55 + this.telaFlash * 0.5; }
    this.ledsSw.forEach((l, i) => { l.flash = Math.max(0, l.flash - dt * 2.5); l.m.emissiveIntensity = l.base + l.flash * 1.6 + (Math.sin(t * 2.2 + i * 1.7) > 0.8 ? 0.5 : 0); });
    this.ledsRt.forEach((l, i) => { l.flash = Math.max(0, l.flash - dt * 2.5); l.m.emissiveIntensity = l.base + l.flash * 1.4 + (Math.sin(t * 2 + i) > 0.7 ? 0.5 : 0); });
    /* anel de seleção */
    if (this.sel && this.no[this.sel]) {
      const p = this.no[this.sel].g.position;
      this.anel.visible = true; this.anel.position.set(p.x, 0.4, p.z);
      const e = this.sel === "sw" ? 1.7 : this.sel === "pc" || this.sel === "rt" ? 1.5 : 1.1;
      this.anel.scale.setScalar(e * (1 + 0.08 * Math.sin(t * 5)));
    }
    if (!this._sombras) { this._sombras = true; this.cena.traverse(function (o) { if (o.isMesh && !(o.material && o.material.isMeshBasicMaterial)) { o.castShadow = true; o.receiveShadow = true; } }); }
    this.r.render(this.cena, this.cam);
  }
}
