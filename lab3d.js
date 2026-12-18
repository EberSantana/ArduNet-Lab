/* Bancada 3D interativa do ArduNet Lab · Prof. Eber Santana
 * Carregado só quando o aluno abre a aba "Bancada 3D" (import dinâmico).
 * Usa three.js (MIT, em vendor/). Sem dependências externas: funciona offline. */
import * as THREE from "./vendor/three.module.min.js";

let atual = null;

export function desmontar() {
  if (!atual) return;
  atual.parar();
  atual = null;
}

export function montar(raiz, spec) {
  desmontar();
  const cv = document.createElement("canvas");
  let gl = null;
  try { gl = cv.getContext("webgl2") || cv.getContext("webgl"); } catch (e) { gl = null; }
  if (!gl) {
    raiz.innerHTML = '<div class="b3d-aviso">Este navegador não conseguiu abrir gráficos 3D. Use a aba <b>Diagrama da rede</b>, que mostra as mesmas informações.</div>';
    return;
  }
  atual = new Bancada(raiz, spec, cv);
}

/* ---------- utilidades ---------- */
const COR = { navy: 0x0b1f3b, verde: 0x1f7a45, teal: 0x0e7490, cinza: 0x374151, claro: 0xe5e7eb, branco: 0xf8fafc, preto: 0x111827 };
const COR_FLUXO = [0x1f7a45, 0x2563eb, 0xc2410c];

function mat(c, o) { return new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.6, metalness: 0.05 }, o || {})); }
function caixa(w, h, d, c, o) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c, o)); }
function cil(rt, rb, h, c, seg, o) { return new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 20), mat(c, o)); }

function rotulo(txt, sub, cor) {
  const c = document.createElement("canvas"), x = c.getContext("2d");
  const W = 512, H = sub ? 150 : 100;
  c.width = W; c.height = H;
  x.fillStyle = "rgba(255,255,255,0.94)";
  const r = 22;
  x.beginPath(); x.moveTo(r, 0); x.lineTo(W - r, 0); x.quadraticCurveTo(W, 0, W, r); x.lineTo(W, H - r); x.quadraticCurveTo(W, H, W - r, H); x.lineTo(r, H); x.quadraticCurveTo(0, H, 0, H - r); x.lineTo(0, r); x.quadraticCurveTo(0, 0, r, 0); x.fill();
  x.lineWidth = 6; x.strokeStyle = cor || "#0B1F3B"; x.stroke();
  x.fillStyle = "#0B1F3B"; x.textAlign = "center"; x.font = "700 46px system-ui, sans-serif";
  x.fillText(txt, W / 2, sub ? 62 : 66);
  if (sub) { x.fillStyle = "#1F4F33"; x.font = "500 36px ui-monospace, monospace"; x.fillText(sub, W / 2, 118); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  const esc = 0.048;
  s.scale.set(W * esc, H * esc, 1);
  s.renderOrder = 10;
  return s;
}

function tubo(pts, cor, raio) {
  const curva = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2])), false, "catmullrom", 0.3);
  const m = new THREE.Mesh(new THREE.TubeGeometry(curva, 64, raio || 0.35, 8, false), mat(cor, { roughness: 0.45 }));
  m.userData.curva = curva;
  return m;
}

function tipoComp(nome) {
  const n = nome.toLowerCase();
  if (n.indexOf("leds") === 0) return "leds";
  if (n.indexOf("led verde") === 0) return "led-verde";
  if (n.indexOf("led vermelho") === 0) return "led-vermelho";
  if (n.indexOf("led") === 0) return "led-vermelho";
  if (n.indexOf("buzzer") === 0) return "buzzer";
  if (n.indexOf("lm35") === 0) return "lm35";
  if (n.indexOf("reed") === 0) return "reed";
  if (n.indexOf("rc522") === 0) return "rc522";
  if (n.indexOf("botão") === 0 || n.indexOf("botao") === 0) return "botao";
  return null;
}
const PAPEL = {
  "led-verde": "Indicador visual: acende quando está tudo certo.",
  "led-vermelho": "Indicador visual de alerta ou falha.",
  "leds": "LED verde = acesso liberado; LED vermelho = acesso negado.",
  "buzzer": "Alarme sonoro: o Arduino gera o som com tone().",
  "lm35": "Sensor de temperatura: 10 mV por °C na entrada analógica.",
  "reed": "Sensor magnético de porta: fecha o contato quando o ímã se aproxima.",
  "rc522": "Leitor RFID de 13,56 MHz. Atenção: alimentação de 3,3 V.",
  "botao": "Botão que simula o cabo sendo ligado e desligado."
};

/* ---------- cena ---------- */
class Bancada {
  constructor(raiz, spec, cv) {
    this.raiz = raiz; this.spec = spec; this.cv = cv;
    this.clicaveis = []; this.pacotes = []; this.leds = []; this.vivo = true;
    raiz.innerHTML = "";
    raiz.classList.add("b3d");
    raiz.appendChild(cv);
    cv.setAttribute("aria-label", "Bancada 3D do módulo " + spec.n + ". Arraste para girar, use a roda ou dois dedos para aproximar e toque nos equipamentos.");
    cv.setAttribute("role", "img");
    this.ui();
    this.r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
    this.r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.05;
    this.cena = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(40, 1, 0.5, 2000);
    this.alvo = new THREE.Vector3(-2, 4, 0);
    this.orb = { th: -0.45, ph: 0.95, raio: 185 };
    this.orbAlvo = Object.assign({}, this.orb);
    this.luzes(); this.mesa(); this.equipamentos(); this.componentes(); this.cabos();
    this.controles();
    this.ajusta();
    this.ro = new ResizeObserver(() => this.ajusta()); this.ro.observe(raiz);
    this.relogio = new THREE.Clock();
    const laco = () => { if (!this.vivo) return; this.quadro = requestAnimationFrame(laco); this.passo(); };
    laco();
  }

  parar() {
    this.vivo = false;
    if (this.elRev) { this.elRev.remove(); this.elRev = null; }
    cancelAnimationFrame(this.quadro);
    if (this.ro) this.ro.disconnect();
    this.cena.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    this.r.dispose();
  }

  ui() {
    const s = this.spec;
    const bar = document.createElement("div"); bar.className = "b3d-bar";
    bar.innerHTML = '<button type="button" data-b3="trafego">▶ Ver o tráfego</button><button type="button" data-b3="desafio">Desafio</button><button type="button" data-b3="vista" data-v="geral">Visão geral</button><button type="button" data-b3="vista" data-v="bancada">Aproximar do Arduino</button>';
    const info = document.createElement("div"); info.className = "b3d-info"; info.hidden = true; info.setAttribute("role", "status"); info.setAttribute("aria-live", "polite");
    const leg = document.createElement("div"); leg.className = "b3d-leg"; leg.setAttribute("aria-live", "polite");
    leg.textContent = "Arraste para girar · roda do mouse ou dois dedos para aproximar · toque em um equipamento.";
    this.raiz.appendChild(bar); this.raiz.appendChild(info); this.raiz.appendChild(leg);
    this.elInfo = info; this.elLeg = leg;
    bar.addEventListener("click", e => {
      const b = e.target.closest("[data-b3]"); if (!b) return;
      const a = b.getAttribute("data-b3");
      if (a === "trafego") this.trafego();
      else if (a === "desafio") this.desafio();
      else if (a === "vista") this.vista(b.getAttribute("data-v"));
    });
    void s;
  }

  mostra(t, d) {
    this.elInfo.hidden = false;
    this.elInfo.innerHTML = '<button type="button" class="b3d-x" aria-label="Fechar">×</button><b>' + t + "</b><div>" + d + "</div>";
    this.elInfo.querySelector(".b3d-x").onclick = () => { this.elInfo.hidden = true; };
  }

  luzes() {
    this.cena.add(new THREE.HemisphereLight(0xffffff, 0x9ca3af, 1.6));
    const d = new THREE.DirectionalLight(0xffffff, 1.6); d.position.set(60, 120, 80); d.castShadow = true; d.shadow.mapSize.set(2048, 2048); { const sc = d.shadow.camera; sc.left = -110; sc.right = 110; sc.top = 110; sc.bottom = -110; sc.near = 10; sc.far = 400; } d.shadow.bias = -0.0004; d.shadow.radius = 3; this.cena.add(d);
    const d2 = new THREE.DirectionalLight(0xffffff, 0.5); d2.position.set(-80, 60, -40); this.cena.add(d2);
  }

  mesa() {
    const m = caixa(170, 2, 90, 0xd9c7a8, { roughness: 0.85 }); m.position.set(0, -1, 0); this.cena.add(m);
    [[-80, -40], [80, -40], [-80, 40], [80, 40]].forEach(p => { const p1 = caixa(3, 40, 3, 0x8b7355); p1.position.set(p[0], -22, p[1]); this.cena.add(p1); });
  }

  add(obj, info) { this.cena.add(obj); if (info) { obj.traverse(o => { if (o.isMesh) { o.userData.info = info; this.clicaveis.push(o); } }); } return obj; }

  equipamentos() {
    const s = this.spec, eq = s.eq;
    /* PC */
    const pc = new THREE.Group();
    const mon = caixa(34, 22, 1.6, COR.preto); mon.position.set(0, 20, 0); pc.add(mon);
    const tela = caixa(31.5, 19.5, 0.2, 0x2f6fb0, { emissive: 0x1d4f86, emissiveIntensity: 0.6 }); tela.position.set(0, 20, 0.9); pc.add(tela);
    const pe = caixa(3, 8, 3, COR.preto); pe.position.set(0, 5, -0.5); pc.add(pe);
    const base = caixa(12, 0.8, 8, COR.preto); base.position.set(0, 0.4, 0); pc.add(base);
    const tec = caixa(30, 1, 10, 0x1f2937); tec.position.set(0, 0.5, 13); pc.add(tec);
    const tor = caixa(12, 30, 28, COR.cinza); tor.position.set(-26, 15, -2); pc.add(tor);
    const led = caixa(0.8, 0.8, 0.3, 0x5fd08a, { emissive: 0x5fd08a, emissiveIntensity: 1 }); led.position.set(-22, 26, 12.1); pc.add(led);
    pc.position.set(-52, 0, -8); pc.rotation.y = 0.25;
    this.add(pc, { t: "PC da bancada", d: "IP <code>" + s.pc + "</code><br>" + s.pcSvc.map(x => "• " + x).join("<br>") });
    this.pc = pc;
    const lpc = rotulo("PC", s.pc); lpc.position.set(-56, 42, -8); this.cena.add(lpc);
    this.pNic = new THREE.Vector3(-74, 6, -10);

    /* roteador */
    const rt = new THREE.Group();
    const corpo = caixa(20, 3.5, 13, COR.navy); corpo.position.y = 1.75; rt.add(corpo);
    [-7, 7].forEach(x => { const a = cil(0.5, 0.6, 14, COR.navy, 10); a.position.set(x, 9, -6); rt.add(a); });
    for (let i = 0; i < 4; i++) { const l = caixa(0.7, 0.4, 0.4, i < 2 ? 0x5fd08a : 0x9ca3af, i < 2 ? { emissive: 0x5fd08a, emissiveIntensity: 0.9 } : {}); l.position.set(-6 + i * 2.2, 2.4, 6.6); rt.add(l); }
    rt.position.set(0, 0, -30);
    this.add(rt, { t: "Roteador TP-Link TL-WR829N", d: "IP <code>192.168.50.1</code>: gateway e DNS da rede.<br>2 portas LAN e 1 WAN (Internet). A WAN " + (s.wan ? "<b>está em uso neste módulo</b> (NTP)." : "só é ligada no módulo 4.") + (eq ? "<br>Também é o ponto de acesso Wi-Fi dos PCs das equipes." : "") });
    this.rt = rt;
    const lrt = rotulo("Roteador", "192.168.50.1"); lrt.position.set(0, 22, -30); this.cena.add(lrt);
    this.pRt = new THREE.Vector3(0, 3, -24);

    /* Internet */
    const net = new THREE.Group();
    const mn = mat(0xdcebfa, { transparent: true, opacity: s.wan ? 0.95 : 0.45, roughness: 0.9 });
    [[0, 0, 0, 7], [-7, -2, 0, 5], [7, -2, 0, 5.5], [3, 3, -1, 5], [-4, 3, -1, 4.5]].forEach(b => { const e = new THREE.Mesh(new THREE.SphereGeometry(b[3], 20, 14), mn); e.position.set(b[0], b[1], b[2]); net.add(e); });
    net.position.set(52, 16, -42);
    this.add(net, { t: "Internet", d: s.wan ? "Neste módulo o Arduino consulta o servidor de hora <code>" + (s.net || "NTP") + "</code> pela porta WAN do roteador." : "Não é usada neste módulo: a rede da bancada é isolada." });
    const lnet = rotulo("Internet", s.net || "porta WAN", "#2563EB"); lnet.position.set(52, 31, -42); this.cena.add(lnet);
    this.pNet = new THREE.Vector3(52, 9, -41);

    /* switch */
    if (!eq) {
      const sw = new THREE.Group();
      const c = caixa(24, 3, 10, COR.cinza); c.position.y = 1.5; sw.add(c);
      for (let i = 0; i < 8; i++) { const p = caixa(1.6, 1.2, 0.3, 0x9ca3af); p.position.set(-8.4 + i * 2.4, 1.6, 5.1); sw.add(p); }
      sw.position.set(0, 0, -8);
      this.add(sw, { t: "Switch da bancada", d: "Camada 2: encaminha os quadros pela tabela de MACs. Liga o PC, o Arduino e a LAN1 do roteador." });
      const lsw = rotulo("Switch", "camada 2"); lsw.position.set(0, 12, -8); this.cena.add(lsw);
      this.pSw = new THREE.Vector3(0, 3, -3);
    }

    /* Arduino + shield */
    const ard = new THREE.Group();
    const placaA = caixa(17, 0.4, 13, COR.teal); placaA.position.y = 1.2; ard.add(placaA);
    const shield = caixa(17, 0.35, 13, 0x1e5a6b); shield.position.y = 3.4; ard.add(shield);
    [[-6, 1], [6, 1], [-6, 12], [6, 12]].forEach(() => {});
    const rj = caixa(4, 3.4, 4.2, 0xc0c6cc, { metalness: 0.5, roughness: 0.3 }); rj.position.set(-7.2, 5.2, -3); ard.add(rj);
    const usb = caixa(3.4, 2.6, 3.4, 0xc0c6cc, { metalness: 0.5, roughness: 0.3 }); usb.position.set(-7.6, 2.2, 3.5); ard.add(usb);
    const chip = caixa(7, 0.7, 2, COR.preto); chip.position.set(2, 3.9, 2); ard.add(chip);
    /* barras de pinos (no shield) */
    const hdD = caixa(13.5, 1, 0.9, COR.preto); hdD.position.set(1.4, 4.1, -5.7); ard.add(hdD);
    const hdA = caixa(11, 1, 0.9, COR.preto); hdA.position.set(1.8, 4.1, 5.7); ard.add(hdA);
    [0, 1].forEach(() => {});
    ard.position.set(30, 0, 14);
    this.add(ard, { t: "Arduino Uno + Ethernet Shield", d: "IP <code>" + s.ip + "</code> · MAC <code>" + s.mac + "</code><br>" + s.ardSvc.map(x => "• " + x).join("<br>") + "<br>O shield usa D10 a D13 (SPI) e D4 (cartão SD)." });
    this.ard = ard;
    const la = rotulo("Arduino", s.ip); la.position.set(30, 17, 14); this.cena.add(la);
    this.pRj = new THREE.Vector3(30 - 7.2, 5.2, 14 - 3);
    this.pinoPos = (p) => {
      const m = /^D(\d+)/.exec(p); if (m) { const n = +m[1]; const x = 7.6 - n * 0.98 - (n >= 8 ? 0.5 : 0); return new THREE.Vector3(30 + x, 4.7, 14 - 5.7); }
      const a = /^A(\d)/.exec(p); if (a) { return new THREE.Vector3(30 + 6.8 - (+a[1]) * 0.98, 4.7, 14 + 5.7); }
      if (/3,3/.test(p)) return new THREE.Vector3(30 - 3.2, 4.7, 14 + 5.7);
      return new THREE.Vector3(30 - 1.2, 4.7, 14 + 5.7);
    };

    /* protoboard */
    const pb = caixa(34, 1.2, 12, 0xf3f4f6, { roughness: 0.8 }); pb.position.set(62, 0.6, 14); this.cena.add(pb);
    const trilhoA = caixa(34, 0.05, 0.25, 0x2563eb); trilhoA.position.set(62, 1.25, 8.6); this.cena.add(trilhoA);
    const trilhoV = caixa(34, 0.05, 0.25, 0xdc2626); trilhoV.position.set(62, 1.25, 19.4); this.cena.add(trilhoV);
    this.clicaveis.push(pb); pb.userData.info = { t: "Protoboard", d: "Liga os componentes sem solda. O trilho azul (−) recebe o GND do Arduino." };
  }

  componentes() {
    const s = this.spec;
    const lista = [];
    s.comp.forEach(c => {
      const t = tipoComp(c[0]); if (!t) return;
      if (t === "leds") { const p = c[1].split("/").map(x => x.trim()); lista.push(["LED verde", p[0] || "D6", "led-verde"]); lista.push(["LED vermelho", p[1] || "D7", "led-vermelho"]); }
      else lista.push([c[0], c[1], t]);
    });
    this.nComp = lista.length;
    const passo = lista.length > 1 ? 26 / (lista.length - 1) : 0;
    const coresFio = [0xf97316, 0xeab308, 0x2563eb, 0x16a34a, 0x9333ea];
    this.alvosPino = [];
    lista.forEach((c, i) => {
      const x = lista.length > 1 ? 49 + i * passo : 62, z = 14;
      const g = new THREE.Group(); g.position.set(x, 1.2, z);
      const t = c[2];
      if (t === "led-verde" || t === "led-vermelho") {
        const cor = t === "led-verde" ? 0x22c55e : 0xef4444;
        const corpo = cil(0.9, 0.9, 1.6, cor, 20, { transparent: true, opacity: 0.85, emissive: cor, emissiveIntensity: 0.15 }); corpo.position.y = 2.2; g.add(corpo);
        const dom = new THREE.Mesh(new THREE.SphereGeometry(0.9, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), corpo.material); dom.position.y = 3; g.add(dom);
        [-0.35, 0.35].forEach(dx => { const l = cil(0.08, 0.08, 1.6, 0x9ca3af, 6); l.position.set(dx, 0.8, 0); g.add(l); });
        this.leds.push({ m: corpo.material, base: 0.15, cor: t });
      } else if (t === "buzzer") {
        const b = cil(1.6, 1.6, 1.6, COR.preto, 24); b.position.y = 1.2; g.add(b);
        const fu = cil(0.3, 0.3, 0.1, 0x6b7280, 10); fu.position.y = 2.05; g.add(fu);
        this.buzzer = b;
      } else if (t === "lm35") {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 1.8, 20, 1, false, 0, Math.PI), mat(COR.preto)); b.position.y = 2.4; g.add(b);
        [-0.5, 0, 0.5].forEach(dx => { const l = cil(0.08, 0.08, 1.6, 0x9ca3af, 6); l.position.set(dx, 0.8, 0); g.add(l); });
      } else if (t === "reed") {
        const v = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 3, 6, 12), mat(0xbfdbfe, { transparent: true, opacity: 0.6, roughness: 0.1 })); v.rotation.z = Math.PI / 2; v.position.y = 1.2; g.add(v);
        const im = caixa(3, 1, 1.2, 0x6b7280, { metalness: 0.6 }); im.position.set(0, 1.2, 3.2); g.add(im);
      } else if (t === "rc522") {
        const p = caixa(6, 0.3, 4.4, 0x1d4ed8); p.position.y = 1.6; g.add(p);
        const bob = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.12, 6, 30), mat(0xfacc15, { metalness: 0.4 })); bob.rotation.x = Math.PI / 2; bob.position.set(0, 1.8, 0); g.add(bob);
        const cartao = caixa(5.4, 0.15, 3.4, 0xffffff); cartao.position.set(0, 4.2, 0); cartao.rotation.z = 0.12; g.add(cartao);
        this.cartao = cartao;
      } else if (t === "botao") {
        const b = caixa(2.4, 1, 2.4, COR.preto); b.position.y = 1; g.add(b);
        const t2 = cil(0.8, 0.8, 0.8, 0x6b7280, 16); t2.position.y = 1.8; g.add(t2);
      }
      this.add(g, { t: c[0], d: (PAPEL[t] || "") + "<br>Ligado ao <b>pino " + c[1] + "</b> do Arduino." });
      g.traverse(o => { if (o.isMesh) o.userData.pino = c[1]; });
      const lr = rotulo(c[0], c[1], "#1F7A45"); lr.scale.multiplyScalar(0.45); lr.position.set(x, 10.5, z); this.cena.add(lr);
      /* fio do pino até o componente */
      const p0 = this.pinoPos(String(c[1]).replace(/\s/g, ""));
      const p1 = new THREE.Vector3(x - 0.4, 1.4, z - 2.6);
      const meio = p0.clone().lerp(p1, 0.5); meio.y = 10 + i * 1.2;
      const fio = tubo([[p0.x, p0.y, p0.z], [p0.x, p0.y + 3, p0.z], [meio.x, meio.y, meio.z], [p1.x, p1.y + 3, p1.z], [p1.x, p1.y, p1.z]], coresFio[i % coresFio.length], 0.22);
      this.cena.add(fio);
      this.alvosPino.push({ pino: c[1], nome: c[0] });
    });
    if (lista.length) {
      const g0 = this.pinoPos("GND"), g1 = new THREE.Vector3(47, 1.3, 8.6);
      this.cena.add(tubo([[g0.x, g0.y, g0.z], [g0.x, g0.y + 2, g0.z + 1], [40, 7, 9], [g1.x, g1.y + 2, g1.z], [g1.x, g1.y, g1.z]], 0x111827, 0.22));
    }
  }

  cabos() {
    const s = this.spec, azul = 0x2563eb, cinza = 0x6b7280;
    this.caminho = {};
    const v = (a) => [a.x, a.y, a.z];
    if (!s.eq) {
      this.cena.add(tubo([v(this.pRt), [0, 1, -20], [0, 1, -10], v(this.pSw)], azul, 0.4));
      this.cena.add(tubo([v(this.pSw), [-10, 1, 0], [-50, 1, 4], [-72, 1, -4], v(this.pNic)], azul, 0.4));
      this.cena.add(tubo([v(this.pSw), [8, 1, 0], [18, 1, 8], [21, 2, 11], v(this.pRj)], azul, 0.4));
      this.caminho.pc = [this.pNic, new THREE.Vector3(-50, 2, 4), this.pSw];
      this.caminho.ard = [this.pRj, new THREE.Vector3(18, 2, 8), this.pSw];
      this.caminho.rt = [this.pRt, new THREE.Vector3(0, 2, -15), this.pSw];
    } else {
      this.cena.add(tubo([v(this.pRt), [6, 1, -20], [16, 1, 0], [21, 2, 9], v(this.pRj)], azul, 0.4));
      /* Wi-Fi: anéis no roteador e no PC */
      this.ondas = [];
      [this.pRt.clone().add(new THREE.Vector3(0, 6, 0)), new THREE.Vector3(-56, 34, -8)].forEach(c => {
        for (let k = 0; k < 3; k++) { const anel = new THREE.Mesh(new THREE.TorusGeometry(2 + k * 2, 0.15, 6, 40), new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.5 })); anel.position.copy(c); anel.rotation.x = Math.PI / 2; this.cena.add(anel); this.ondas.push({ m: anel, k }); }
      });
      const meioW = new THREE.Vector3(-28, 24, -20);
      this.caminho.pc = [new THREE.Vector3(-56, 30, -8), meioW, this.pRt.clone().add(new THREE.Vector3(0, 5, 0))];
      this.caminho.ard = [this.pRj, new THREE.Vector3(16, 2, 0), this.pRt];
      this.caminho.rt = [this.pRt];
      const lw = rotulo("Wi-Fi", "PCs das equipes", "#2563EB"); lw.scale.multiplyScalar(0.75); lw.position.copy(meioW).add(new THREE.Vector3(0, 6, 0)); this.cena.add(lw);
    }
    this.cena.add(tubo([v(this.pRt), [10, 1, -34], [40, 1, -40], v(this.pNet)], s.wan ? 0x16a34a : cinza, s.wan ? 0.4 : 0.25));
    this.caminho.net = [this.pNet, new THREE.Vector3(40, 2, -40), this.pRt];
  }

  rota(de, para) {
    const meio = this.spec.eq ? this.pRt : this.pSw;
    const ida = (k) => (this.caminho[k] || [meio]).slice();
    if (de === para) return null;
    const A = ida(de), B = ida(para).reverse();
    let pts;
    if (de === "net" || para === "net") {
      const outro = de === "net" ? para : de;
      const sub = ida(outro);
      if (outro === "rt") pts = this.caminho.net.slice().reverse();
      else { pts = sub.concat(this.spec.eq ? [] : this.caminho.rt.slice().reverse()).concat(this.caminho.net.slice().reverse()); }
      if (de === "net") pts.reverse();
    } else if (de === "rt" || para === "rt") {
      const outro = de === "rt" ? para : de;
      pts = ida(outro).concat(this.spec.eq ? [] : this.caminho.rt.slice().reverse());
      if (de === "rt") pts.reverse();
    } else {
      pts = A.concat(B.slice(this.spec.eq ? 1 : 1));
    }
    const limpo = [];
    pts.forEach(p => { if (!limpo.length || limpo[limpo.length - 1].distanceTo(p) > 0.5) limpo.push(p.clone().setY(p.y + 1.2)); });
    return limpo.length > 1 ? new THREE.CatmullRomCurve3(limpo, false, "catmullrom", 0.2) : null;
  }

  trafego() {
    const f = this.spec.fluxos;
    this.pacotes.forEach(p => this.cena.remove(p.m));
    this.pacotes = [];
    this.fila = f.map((x, i) => i);
    this.proximo();
  }

  proximo() {
    if (!this.fila || !this.fila.length) { this.elLeg.innerHTML = "Fim da sequência. Toque em <b>▶ Ver o tráfego</b> para repetir ou em <b>Desafio</b> para testar o que aprendeu."; return; }
    const i = this.fila.shift(), f = this.spec.fluxos[i], cor = COR_FLUXO[i % 3];
    this.elLeg.innerHTML = '<span class="b3d-n" style="background:#' + cor.toString(16).padStart(6, "0") + '">' + (i + 1) + "</span><b>" + f[2] + "</b> — " + f[3];
    const alvos = f[1] === "*" ? ["ard", "rt"] : [f[1]];
    let algum = false;
    alvos.forEach(a => {
      const c = this.rota(f[0], a);
      if (!c) return;
      algum = true;
      const m = new THREE.Mesh(new THREE.SphereGeometry(1.4, 18, 12), new THREE.MeshStandardMaterial({ color: cor, emissive: cor, emissiveIntensity: 0.9 }));
      this.cena.add(m);
      this.pacotes.push({ m, c, t: 0, dur: Math.max(1.6, c.getLength() / 45), para: a });
    });
    if (!algum) { this.pulsoPC = 1.5; setTimeout(() => this.proximo(), 2600); }
  }

  chegou(p) {
    if (p.para === "ard") { this.flash = 1; if (this.cartao) this.cartaoT = 1; }
    if (!this.pacotes.length) setTimeout(() => this.proximo(), 1300);
  }

  desafio() {
    const s = this.spec, q = [];
    (this.alvosPino || []).forEach(a => q.push({ p: "Toque no componente ligado ao pino <b>" + a.pino + "</b>.", certo: "o componente ligado ao pino " + a.pino + (a.nome ? " (" + a.nome + ")" : ""), pq: "Siga o fio que sai do pino <b>" + a.pino + "</b> do Arduino até a protoboard: o componente nessa trilha é o que o código lê ou controla por esse pino. Confira também a Folha de bancada.", ok: o => o.userData.pino === a.pino }));
    q.push({ p: "Toque no equipamento que tem o IP <b>" + s.pc + "</b>.", certo: "PC da bancada", pq: "O IP " + s.pc + " é do <b>PC da bancada</b>, que roda o painel e o broker. O roteador é o gateway (.1) e o Arduino tem o IP " + s.ip + ", fixo no código.", ok: o => o.userData.info && o.userData.info.t === "PC da bancada" });
    q.push({ p: "Toque no <b>gateway</b> da rede (192.168.50.1).", certo: "Roteador", pq: "Gateway é a saída da rede local: o <b>roteador</b>. Quando o destino não está na rede 192.168.50.0/24, o pacote vai para ele (192.168.50.1).", ok: o => o.userData.info && o.userData.info.t.indexOf("Roteador") === 0 });
    q.push({ p: "Toque no equipamento que tem o IP <b>" + s.ip + "</b>.", certo: "Arduino Uno com o shield Ethernet", pq: "O IP " + s.ip + " está no código do Arduino (<code>Ethernet.begin(mac, ip)</code>). Ele é fixo para o PC sempre achar a placa no mesmo endereço.", ok: o => o.userData.info && o.userData.info.t.indexOf("Arduino Uno") === 0 });
    if (!s.eq) q.push({ p: "Toque no equipamento de <b>camada 2</b> que encaminha pelo MAC.", certo: "Switch", pq: "O <b>switch</b> trabalha na camada 2 (enlace): aprende o MAC de quem está em cada porta e manda o quadro só para a porta certa. O roteador trabalha na camada 3, com endereços IP.", ok: o => o.userData.info && o.userData.info.t.indexOf("Switch") === 0 });
    for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = q[i]; q[i] = q[j]; q[j] = t; }
    this.des = { q, i: 0, acertos: 0, erros: 0 };
    this.elInfo.hidden = true;
    if (this.elRev) { this.elRev.remove(); this.elRev = null; }
    this.pergunta();
  }

  pergunta() {
    const d = this.des;
    if (d.i >= d.q.length) {
      const errs = d.q.filter(x => x.errou);
      this.elLeg.innerHTML = "<b>Desafio concluído:</b> " + d.acertos + " de " + d.q.length + " na primeira tentativa." + (errs.length ? " Veja abaixo da bancada o porquê de cada erro." : " Sem erros!");
      this.revisao(errs); this.des = null; return;
    }
    this.elLeg.innerHTML = '<span class="b3d-n" style="background:#0B1F3B">' + (d.i + 1) + "/" + d.q.length + "</span>" + d.q[d.i].p;
  }

  responde(o) {
    const d = this.des, q = d.q[d.i];
    if (q.ok(o)) {
      if (!q.errou) d.acertos++;
      this.mostra("✓ Isso mesmo!", o.userData.info ? o.userData.info.t : "");
      d.i++; setTimeout(() => this.pergunta(), 700);
    } else {
      q.errou = true; d.erros++;
      const nome = o.userData.info ? o.userData.info.t : "outro objeto";
      q.voce = q.voce || []; if (q.voce.indexOf(nome) < 0) q.voce.push(nome);
      this.mostra("Ainda não", "Isso é: <b>" + (o.userData.info ? o.userData.info.t : "outro objeto") + "</b>. Tente de novo.");
    }
  }

  revisao(errs) {
    if (this.elRev) this.elRev.remove();
    const r = document.createElement("div"); r.className = "b3d-rev"; r.setAttribute("role", "status");
    const tira = s => String(s).replace(/<[^>]+>/g, "");
    r.innerHTML = !errs.length ? "<p><b>Desafio sem nenhum erro. Excelente!</b></p>" :
      "<h4>Revise seus erros no desafio</h4><p class=\"b3d-rev-sub\">Leia o porquê de cada um e tente o desafio de novo.</p><ol>" + errs.map(q =>
        "<li><p class=\"q\">" + tira(q.p) + "</p><p><span class=\"v\"><b>Você tocou:</b> " + (q.voce || []).join(", ") + "</span> <span class=\"c\"><b>Certo:</b> " + q.certo + "</span></p><p class=\"pq\"><b>Por quê?</b> " + q.pq + "</p></li>").join("") + "</ol>";
    this.raiz.parentNode.insertBefore(r, this.raiz.nextSibling);
    this.elRev = r;
  }

  vista(v) {
    if (v === "bancada") { this.alvoDest = new THREE.Vector3(46, 3, 14); Object.assign(this.orbAlvo, { th: -0.2, ph: 0.85, raio: 62 }); }
    else { this.alvoDest = new THREE.Vector3(-2, 4, 0); Object.assign(this.orbAlvo, { th: -0.45, ph: 0.95, raio: 185 }); }
  }

  controles() {
    const cv = this.cv, ptrs = new Map();
    let arrastou = 0, dist0 = 0, raio0 = 0;
    cv.style.touchAction = "none";
    cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); arrastou = 0; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; dist0 = Math.hypot(a.x - b.x, a.y - b.y); raio0 = this.orbAlvo.raio; } });
    cv.addEventListener("pointermove", e => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (ptrs.size === 1) { arrastou += Math.abs(dx) + Math.abs(dy); this.orbAlvo.th -= dx * 0.008; this.orbAlvo.ph = Math.min(1.45, Math.max(0.25, this.orbAlvo.ph - dy * 0.006)); }
      else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (dist0) this.orbAlvo.raio = Math.min(260, Math.max(35, raio0 * dist0 / d)); arrastou = 99; }
    });
    const fim = e => { const era = ptrs.size; ptrs.delete(e.pointerId); if (era === 1 && arrastou < 6 && e.type === "pointerup") this.clique(e); };
    cv.addEventListener("pointerup", fim); cv.addEventListener("pointercancel", fim);
    cv.addEventListener("wheel", e => { e.preventDefault(); this.orbAlvo.raio = Math.min(260, Math.max(35, this.orbAlvo.raio * (1 + Math.sign(e.deltaY) * 0.1))); }, { passive: false });
    cv.tabIndex = 0;
    cv.addEventListener("keydown", e => {
      const k = e.key;
      if (k === "ArrowLeft") this.orbAlvo.th += 0.12; else if (k === "ArrowRight") this.orbAlvo.th -= 0.12;
      else if (k === "ArrowUp") this.orbAlvo.ph = Math.max(0.25, this.orbAlvo.ph - 0.08); else if (k === "ArrowDown") this.orbAlvo.ph = Math.min(1.45, this.orbAlvo.ph + 0.08);
      else if (k === "+" || k === "=") this.orbAlvo.raio = Math.max(35, this.orbAlvo.raio * 0.9); else if (k === "-") this.orbAlvo.raio = Math.min(260, this.orbAlvo.raio * 1.1);
      else return;
      e.preventDefault();
    });
  }

  clique(e) {
    const r = this.cv.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(v, this.cam);
    const hit = ray.intersectObjects(this.clicaveis, false)[0];
    if (!hit) { if (!this.des) this.elInfo.hidden = true; return; }
    const o = hit.object;
    if (this.des) { this.responde(o); return; }
    const inf = o.userData.info; if (inf) this.mostra(inf.t, inf.d);
    if (this.sel) this.sel.forEach(m => { m.material.emissive && m.material.emissive.setHex(m.userData.em0 || 0); });
    this.sel = [];
    let g = o; while (g.parent && g.parent !== this.cena) g = g.parent;
    g.traverse(m => { if (m.isMesh && m.material.emissive && m.material.emissiveIntensity !== undefined) { if (m.userData.em0 === undefined) m.userData.em0 = m.material.emissive.getHex(); m.material.emissive.setHex(0x334155); this.sel.push(m); } });
  }

  ajusta() {
    const w = this.raiz.clientWidth || 600, h = this.raiz.clientHeight || 420;
    this.r.setSize(w, h, false);
    this.cam.aspect = w / h; var hf = 2 * Math.atan(Math.tan(20 * Math.PI / 180) * 1.7); this.cam.fov = Math.max(40, Math.min(88, 2 * Math.atan(Math.tan(hf / 2) / this.cam.aspect) * 180 / Math.PI)); this.cam.updateProjectionMatrix();
  }

  passo() {
    const dt = Math.min(0.05, this.relogio.getDelta()), t = this.relogio.elapsedTime;
    const o = this.orb, a = this.orbAlvo, k = 1 - Math.pow(0.001, dt);
    o.th += (a.th - o.th) * k; o.ph += (a.ph - o.ph) * k; o.raio += (a.raio - o.raio) * k;
    if (this.alvoDest) this.alvo.lerp(this.alvoDest, k);
    this.cam.position.set(this.alvo.x + o.raio * Math.sin(o.ph) * Math.sin(o.th), this.alvo.y + o.raio * Math.cos(o.ph), this.alvo.z + o.raio * Math.sin(o.ph) * Math.cos(o.th));
    this.cam.lookAt(this.alvo);
    /* pacotes */
    for (let i = this.pacotes.length - 1; i >= 0; i--) {
      const p = this.pacotes[i]; p.t += dt / p.dur;
      if (p.t >= 1) { this.cena.remove(p.m); p.m.geometry.dispose(); p.m.material.dispose(); this.pacotes.splice(i, 1); this.chegou(p); continue; }
      p.c.getPointAt(p.t, p.m.position);
      p.m.scale.setScalar(1 + 0.15 * Math.sin(t * 12));
    }
    /* LEDs e buzzer reagem quando chega pacote ao Arduino */
    if (this.flash) this.flash = Math.max(0, this.flash - dt * 0.8);
    this.leds.forEach(l => { l.m.emissiveIntensity = l.base + (this.flash ? 1.4 * this.flash * (0.6 + 0.4 * Math.sin(t * 18)) : 0); });
    if (this.buzzer) this.buzzer.scale.setScalar(1 + (this.flash ? 0.06 * Math.sin(t * 50) * this.flash : 0));
    if (this.cartao) { if (this.cartaoT) this.cartaoT = Math.max(0, this.cartaoT - dt); this.cartao.position.y = 4.2 + Math.sin(t * 2) * 0.4 - (this.cartaoT || 0) * 2; }
    if (this.ondas) this.ondas.forEach(w => { const f = (t * 0.6 + w.k / 3) % 1; w.m.scale.setScalar(0.6 + f); w.m.material.opacity = 0.55 * (1 - f); });
    if (this.pulsoPC) { this.pulsoPC = Math.max(0, this.pulsoPC - dt); this.pc.children[1].material.emissiveIntensity = 0.6 + Math.sin(t * 10) * 0.4 * this.pulsoPC; }
    if (!this._sombras) { this._sombras = true; this.cena.traverse(function (o) { if (o.isMesh && !(o.material && o.material.isMeshBasicMaterial)) { o.castShadow = true; o.receiveShadow = true; } }); }
    this.r.render(this.cena, this.cam);
  }
}
