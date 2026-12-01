// Abertura do Alfa Aberta. A arte do topo é o motor de verdade: vida.js roda a evolução numa
// série real (BTC 4 h) dentro de um Web Worker e devolve, para cada estratégia avaliada, a curva
// de capital e o destino dela. Aqui cada estratégia vira um pixel que percorre a própria curva,
// da esquerda (2019) para a direita (2026). Na região escura, fora da amostra, ela vive ou morre
// pelo resultado real. Os números das seções seguintes saem da mesma rodada.
import { montarConta, carregarEu, botoesLogin, painelChave, provedores } from "./ui/conta.js";
import { copiar } from "./ui/util.js";

document.documentElement.classList.add("js");
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const MENOS = matchMedia("(prefers-reduced-motion: reduce)").matches || new URLSearchParams(location.search).has("estatico");
const fmt = (n) => Math.round(n).toLocaleString("pt-BR");
const pctTxt = (x) => `${Math.round(x * 100)}%`;
const dataBr = (ms) => { const d = new Date(ms); return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`; };

// O experimento da página: o padrão do motor com 4 ilhas pequenas, semente 42 e os custos do BTC
// no índice. O laboratório com os mesmos números devolve o mesmo banco (o link em "Aberto" faz isso).
const SERIE = "BTCUSDT-4h";
const PEDIDO = { populacao: 60, geracoes: 10, ilhas: 4, semente: 42, custo_pct: 0.1, slippage_pct: 0.02 };
const P = 128; // pontos por curva

// ---------- estado da rodada ----------
const rodada = { serie: null, orgs: [], cont: [0, 0, 0], ilhasProntas: 0, enviadas: 0, banco: null, atestado: null, alvo: null, contadas: 0, ms: 0, fim: false };

// ---------- topo ----------
const topo = $("#topo");
const aoRolar = () => topo.classList.toggle("rolou", scrollY > 24);
addEventListener("scroll", aoRolar, { passive: true }); aoRolar();
const secoes = $$("main section[id]");
const links = new Map($$(".navega a").map((a) => [a.getAttribute("href").slice(1), a]));
let navObs;
function iniciarNav() {
  navObs = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { for (const a of links.values()) a.removeAttribute("aria-current"); links.get(e.target.id)?.setAttribute("aria-current", "true"); }
  }, { rootMargin: "-45% 0px -50% 0px" });
  secoes.forEach((s) => navObs.observe(s));
}

// Revelar ao rolar.
function iniciarRevelar() {
  $$(".testes-lista li").forEach((li, i) => li.style.setProperty("--i", i));
  const obs = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { e.target.classList.add("visto"); obs.unobserve(e.target); } }, { rootMargin: "0px 0px -8% 0px" });
  $$(".revelar").forEach((el) => obs.observe(el));
}

// ---------- conta ----------
async function iniciarConta() {
  await montarConta($("#conta"), { variante: () => "escuro", abrir: location.hash === "#conta" });
  const eu = await carregarEu();
  const caixa = $("#agentes-login");
  if (!eu) { caixa.replaceChildren(nota("Sem login, a API e o MCP já funcionam com os limites do acesso anônimo. No navegador não há limite.")); return; }
  if (eu.logado) { caixa.replaceChildren(painelChave(eu)); return; }
  const lim = eu.limites?.avaliacoes_max ? `até ${fmt(eu.limites.avaliacoes_max)} backtests por tarefa` : "um limite menor";
  const b = botoesLogin(eu, "escuro");
  caixa.replaceChildren(nota(provedores(eu).length
    ? `Sem login, o servidor aceita ${lim}. Com login, o teto sobe e você ganha uma chave de API para o seu agente.`
    : `Sem login, o servidor aceita ${lim}. No navegador não há limite.`), ...(b ? [b] : []));
}
const nota = (t) => { const p = document.createElement("p"); p.textContent = t; return p; };

// ---------- agentes ----------
function iniciarAgentes() {
  const o = /^https?:/.test(location.origin) && !/localhost|127\.0\.0\.1/.test(location.host) ? location.origin : "https://alfa.genesisinnovation.io";
  $("#end-mcp").textContent = `${o}/mcp`; $("#end-api").textContent = `${o}/api`;
  const txt = `# 1. evoluir no servidor: devolve {"tarefa": "..."}
curl -s -X POST ${o}/api/evoluir \\
  -H "content-type: application/json" \\
  -d '{"serie":"${SERIE}","pedido":{"populacao":60,"geracoes":10,"ilhas":4,"semente":42}}'

# 2. acompanhar até "estado": "pronta"
curl -s ${o}/api/tarefas/ID_DA_TAREFA

# 3. ou entregar tudo ao seu agente, pelo MCP
claude mcp add --transport http alfa-aberta ${o}/mcp`;
  $("#curl code").innerHTML = realcar(txt);
  $("#curl-copiar").addEventListener("click", (e) => copiar(txt, e.currentTarget));
  for (const b of $$("[data-copiar]")) b.addEventListener("click", () => copiar($(b.dataset.copiar).textContent, b));
}
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const realcar = (txt) => esc(txt).split("\n").map((l) => (/^\s*(#|\/\/|--|\{)/.test(l) && !/^\s*\{\s*"/.test(l) ? `<span class="c">${l}</span>` : l.replace(/("[^"]*")/g, '<span class="s">$1</span>'))).join("\n");

// ---------- campo de pixels ----------
const campo = $("#campo"), tela = $("#campo-vida"), abertura = $(".abertura");
const ctx = tela.getContext("2d", { alpha: false });
let G = null; // geometria em células
let acc = null, selo = null, base = null, img = null, rodando = false, ultimo = 0, ativos = [], fila = [], poeira = [], estaticoSujo = true;

function cor(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
const GELO = [196, 206, 228], OURO = cor("#ffb23f"), CINZA = [118, 115, 106];

function geometria() {
  const r = campo.getBoundingClientRect();
  const cw = Math.max(320, r.width), ch = Math.max(480, r.height);
  const c = cw < 760 ? 2 : 3;
  const W = Math.ceil(cw / c), H = Math.ceil(ch / c);
  const movel = cw < 760;
  const x0 = Math.round(W * 0.012), x1 = Math.round(W * (movel ? 0.95 : 0.962));
  const yTop = Math.round(H * (movel ? 0.42 : 0.13)), yBot = Math.round(H * (movel ? 0.93 : 0.88));
  const yZero = Math.round(yTop + (yBot - yTop) * 0.5);
  G = { c, W, H, x0, x1, yTop, yBot, yZero, xc: x0 + (rodada.serie?.fracao ?? 0.7) * (x1 - x0), movel };
  tela.width = W; tela.height = H;
  acc = new Float32Array(W * H * 3); selo = new Float32Array(W * H * 3);
  img = ctx.createImageData(W, H);
  abertura.style.setProperty("--corte", `${G.xc * c}px`);
  pintarBase();
  estaticoSujo = true;
}

// Escala simétrica em log: lucros e perdas de milhares de % cabem sem achatar o meio.
const S = Math.log1p(2500 / 20);
function yDe(e) {
  const f = Math.sign(e) * Math.log1p(Math.abs(e) / 20) / S;
  const y = G.yZero - f * (G.yZero - G.yTop) * (f > 0 ? 1 : (G.yBot - G.yZero) / (G.yZero - G.yTop));
  return Math.max(1, Math.min(G.H - 2, y));
}
const xDe = (p) => G.x0 + p * (G.x1 - G.x0);

// Fundo em células: a região dentro da amostra levemente acesa, a de fora quase preta com linhas,
// o zero, o corte e o próprio preço do BTC (log) como relevo apagado.
function pintarBase() {
  const { W, H, xc, yZero } = G;
  base = new Uint8ClampedArray(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3; let v;
    if (x < xc) v = (x % 6 === 0 && y % 6 === 0) ? 26 : 13;
    else v = y % 3 === 0 ? 2 : 5;
    base[i] = v; base[i + 1] = v; base[i + 2] = Math.max(0, v - 2);
  }
  const ponto = (x, y, r, g, b) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 3; base[i] = r; base[i + 1] = g; base[i + 2] = b; };
  for (let x = G.x0; x <= G.x1; x += 2) ponto(x, yZero, x < xc ? 40 : 22, x < xc ? 39 : 22, x < xc ? 35 : 20);
  for (let y = 0; y < H; y += 2) ponto(Math.round(xc), y, 70, 68, 62);
  const pr = rodada.serie?.preco;
  if (pr) {
    let lo = Infinity, hi = -Infinity; for (const v of pr) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const t = Math.round(H * (G.movel ? 0.8 : 0.8)), b = Math.round(H * (G.movel ? 0.97 : 0.97));
    for (let x = G.x0; x <= G.x1; x++) {
      const p = (x - G.x0) / (G.x1 - G.x0), k = p * (pr.length - 1), j = Math.floor(k), f = k - j;
      const v = pr[j] + (pr[Math.min(pr.length - 1, j + 1)] - pr[j]) * f;
      const y = Math.round(b - ((v - lo) / (hi - lo)) * (b - t));
      const dentro = x < xc;
      ponto(x, y, dentro ? 64 : 34, dentro ? 62 : 33, dentro ? 56 : 30);
      for (let yy = y + 2; yy < b + 2; yy += 3) if (x % 2 === 0) ponto(x, yy, dentro ? 20 : 8, dentro ? 20 : 8, dentro ? 18 : 7);
    }
  }
  const anos = $("#eixo-anos"); anos.replaceChildren();
  if (rodada.serie) {
    const { de, ate } = rodada.serie;
    for (let a = new Date(de).getUTCFullYear() + 1; a <= new Date(ate).getUTCFullYear(); a++) {
      const t = Date.UTC(a, 0, 1), f = (t - de) / (ate - de);
      if (f <= 0.02 || f >= 0.98) continue;
      const s = document.createElement("span"); s.textContent = a; s.style.left = `${xDe(f) * G.c}px`; anos.append(s);
    }
  }
}

// Morte de cada organismo: onde a própria curva chegou ao pior ponto do trecho em que ele falhou.
function preparar(curva, destino) {
  const kc = Math.round((rodada.serie.fracao) * (P - 1));
  let pm = 1;
  if (destino === 0) {
    let j = 1, v = Infinity; for (let i = 1; i <= kc; i++) if (curva[i] < v) { v = curva[i]; j = i; }
    const plana = curva[kc] === 0 && curva[1] === 0;
    pm = plana ? 0.02 + ((curva.length * 7 + kc) % 7) / 100 : Math.max(0.05, j / (P - 1));
  } else if (destino === 1) {
    let j = kc + 2, v = Infinity; for (let i = kc + 2; i < P; i++) if (curva[i] < v) { v = curva[i]; j = i; }
    pm = Math.max(rodada.serie.fracao + 0.03, j / (P - 1));
  }
  return pm;
}

function valor(curva, p) {
  const k = p * (P - 1), j = Math.min(P - 2, Math.floor(k)), f = k - j;
  return curva[j] + (curva[j + 1] - curva[j]) * f;
}

function somar(buf, x, y, r, g, b, k = 1) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= G.W || y >= G.H) return;
  const i = (y * G.W + x) * 3; buf[i] += r * k; buf[i + 1] += g * k; buf[i + 2] += b * k;
}
function linha(buf, xa, ya, xb, yb, rgb, k) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(xb - xa), Math.abs(yb - ya))));
  for (let s = 1; s <= n; s++) somar(buf, xa + ((xb - xa) * s) / n, ya + ((yb - ya) * s) / n, rgb[0], rgb[1], rgb[2], k);
}

// Cor de um organismo em p: igual para todos dentro da amostra (lá ninguém sabe quem vai sobreviver);
// fora, a que sobrevive acende em ouro e a que vai morrer esfria.
function tinta(o, p) {
  const fc = rodada.serie.fracao;
  if (p < fc || o.d === 0) return [GELO, 0.34 + 0.18 * Math.min(1, o.g / 10)];
  if (o.d === 2) return [OURO, 0.95];
  const q = Math.min(1, (p - fc) / Math.max(0.02, o.pm - fc));
  return [CINZA, 0.42 * (1 - 0.6 * q)];
}

const DUR = () => (G.movel ? 7.2 : 9.5); // segundos para atravessar sete anos
let semente = 12345; const acaso = () => ((semente = (semente * 1103515245 + 12345) >>> 0) / 4294967296);

function passo(agora) {
  if (!rodando) return;
  const dt = Math.min(0.05, (agora - (ultimo || agora)) / 1000); ultimo = agora;
  const dur = DUR();
  // gerar organismos da fila num ritmo constante
  const quantos = Math.min(fila.length, Math.ceil(dt * (G.movel ? 95 : 150)));
  for (let k = 0; k < quantos && ativos.length < 1600; k++) { const o = fila.shift(); ativos.push({ o, t: agora / 1000, px: null, py: null }); }
  if (!fila.length && !ativos.length && rodada.fim) reprisar();
  // rastro: decai
  const dec = Math.pow(0.9, dt * 60);
  for (let i = 0; i < acc.length; i++) acc[i] *= dec;
  const vivos = [];
  for (const a of ativos) {
    const p = Math.min(1, (agora / 1000 - a.t) / dur), o = a.o;
    const x = xDe(p), y = yDe(valor(o.c, p));
    const [rgb, k0] = tinta(o, p), k = k0 * Math.min(1, 0.25 + p * 12);
    if (a.px === null) somar(acc, x, y, rgb[0], rgb[1], rgb[2], k); else linha(acc, a.px, a.py, x, y, rgb, k);
    if (o.d === 2 && p > rodada.serie.fracao) { somar(acc, x, y - 1, OURO[0], OURO[1], OURO[2], 0.25); somar(acc, x, y + 1, OURO[0], OURO[1], OURO[2], 0.25); }
    a.px = x; a.py = y;
    if (p >= o.pm) {
      if (o.d === 2) pousar(o, y);
      else for (let n = 0; n < 3; n++) poeira.push({ x, y, vx: (acaso() - 0.5) * 9, vy: 4 + acaso() * 14, v: 1, rgb: p < rodada.serie.fracao ? GELO : CINZA });
      continue;
    }
    vivos.push(a);
  }
  ativos = vivos;
  const pv = [];
  for (const q of poeira) {
    q.x += q.vx * dt; q.y += q.vy * dt; q.v -= dt * 1.4;
    if (q.v > 0) { somar(acc, q.x, q.y, q.rgb[0], q.rgb[1], q.rgb[2], 0.5 * q.v); pv.push(q); }
  }
  poeira = pv.length > 3000 ? pv.slice(-3000) : pv;
  compor();
  requestAnimationFrame(passo);
}

// A sobrevivente pousa na coluna da direita: um traço dourado na altura do lucro final.
function pousar(o, y) {
  const noBanco = rodada.banco?.some((b) => b.id === o.id);
  for (let x = G.x1 + 2; x < G.W - 1; x++) somar(selo, x, y, OURO[0], OURO[1], OURO[2], noBanco ? 0.9 : 0.42);
  if (noBanco) for (const [dx, dy] of [[-1, -1], [-1, 1], [0, -2], [0, 2], [1, -1], [1, 1]]) somar(selo, G.x1 + dx, y + dy, OURO[0], OURO[1], OURO[2], 0.8);
}

// Luz que se soma: muitas curvas no mesmo pixel clareiam até perto do branco, sem estourar
// (curva de exposição 1 - e^-x, tabelada para o laço não chamar Math.exp milhões de vezes).
const EXPO = new Uint8ClampedArray(1024).map((_, i) => 255 * (1 - Math.exp(-i / 200)));
const luz = (v) => EXPO[v > 1023 ? 1023 : v | 0];
function compor() {
  const d = img.data, n = G.W * G.H;
  for (let i = 0, j = 0; i < n; i++, j += 3) {
    const k = i * 4;
    d[k] = base[j] + luz(acc[j] + selo[j]); d[k + 1] = base[j + 1] + luz(acc[j + 1] + selo[j + 1]); d[k + 2] = base[j + 2] + luz(acc[j + 2] + selo[j + 2]); d[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function reprisar() {
  // A rodada acabou: a cena recomeça com os mesmos organismos (mesma semente, mesmo resultado).
  selo.fill(0);
  fila = rodada.orgs.slice();
}

// Sem movimento: a mesma rodada desenhada de uma vez, como um mapa dos caminhos.
function desenharEstatico() {
  if (!G || !rodada.serie) return;
  acc.fill(0); selo.fill(0);
  for (const o of rodada.orgs) {
    let px = null, py = null;
    for (let s = 0; s <= 96; s++) {
      const p = (s / 96) * o.pm, x = xDe(p), y = yDe(valor(o.c, p));
      const [rgb, k] = tinta(o, p);
      if (px !== null) linha(acc, px, py, x, y, rgb, k * (o.d === 2 ? 0.32 : 0.018));
      px = x; py = y;
    }
    if (o.d === 2) pousar(o, py);
  }
  compor();
  estaticoSujo = false;
}

function ligar() {
  if (MENOS) { if (estaticoSujo) desenharEstatico(); return; }
  if (rodando || !rodada.serie) return;
  rodando = true; ultimo = 0; requestAnimationFrame(passo);
}
function desligar() { rodando = false; }
let visivel = true;
new IntersectionObserver(([e]) => { visivel = e.isIntersecting; visivel && !document.hidden ? (ligar(), pedirIlha()) : desligar(); }, { threshold: 0.02 }).observe(abertura);
document.addEventListener("visibilitychange", () => (document.hidden ? desligar() : visivel && (ligar(), pedirIlha())));
let tRedim; addEventListener("resize", () => { clearTimeout(tRedim); tRedim = setTimeout(() => { const w = G?.W; geometria(); if (w !== G.W || MENOS) { ativos = []; poeira = []; } if (MENOS) desenharEstatico(); }, 180); });

// ---------- o trabalhador ----------
let trab = null, esperandoIlha = false;
function pedirIlha() {
  if (!trab || esperandoIlha || !rodada.serie || rodada.enviadas >= PEDIDO.ilhas) return;
  if (!visivel || document.hidden) return; // fora da tela, a CPU descansa
  if (fila.length > 1800) return;
  esperandoIlha = true; trab.postMessage({ tipo: "ilha", ilha: rodada.enviadas++ });
}

async function iniciarVida() {
  geometria();
  estado("carregando sete anos de Bitcoin");
  let csv;
  try { const r = await fetch(`dados/${SERIE}.csv`); if (!r.ok) throw new Error(String(r.status)); csv = await r.text(); }
  catch (e) { estado("não consegui carregar a série"); return; }
  try { trab = new Worker(new URL("./vida.js", import.meta.url), { type: "module" }); }
  catch { estado("este navegador não roda o motor em segundo plano"); return; }
  trab.onerror = (e) => { e.preventDefault?.(); estado("o motor não iniciou neste navegador"); };
  trab.onmessage = ({ data: m }) => {
    if (m.tipo === "serie") {
      rodada.serie = m; $("#corte-data").textContent = `corte · ${dataBr(m.corteTempo)}`;
      $("#m-minimo").textContent = m.minimoFora;
      geometria(); estado("evoluindo agora, no seu navegador", true); ligar(); pedirIlha();
    } else if (m.tipo === "lote") {
      const n = m.destinos.length;
      for (let k = 0; k < n; k++) {
        const c = m.curvas.subarray(k * P, (k + 1) * P), d = m.destinos[k];
        const o = { c, d, g: m.geracoes[k], id: m.ids[k], pm: preparar(c, d) };
        rodada.orgs.push(o); fila.push(o); rodada.cont[d]++;
      }
      rodada.contadas += n; rodada.msIlha = m.ms; rodada.contadasIlha = m.contadas;
      placar(); if (MENOS) estaticoSujo = true, agendarEstatico();
    } else if (m.tipo === "ilha") {
      esperandoIlha = false; rodada.ilhasProntas++; rodada.ms += m.ms;
      $("#f-ritmo").textContent = fmt(rodada.contadas / (rodada.ms / 1000));
      placar();
      if (rodada.ilhasProntas < PEDIDO.ilhas) { estado(`ilha ${rodada.ilhasProntas + 1} de ${PEDIDO.ilhas}, evoluindo agora`, true); pedirIlha(); }
      else estado("fechando o banco e atestando", true);
    } else if (m.tipo === "banco") {
      rodada.banco = m.banco;
    } else if (m.tipo === "atestado") {
      rodada.atestado = m; rodada.fim = true;
      estado(`rodada completa · ${fmt(rodada.contadas)} estratégias · repetindo`, false);
      if (m.resultado) { mostrarAtestado(m); mostrarGenoma(m); mostrarExportar(m); }
      placar(); if (MENOS) desenharEstatico();
    } else if (m.tipo === "erro") {
      estado(`o motor parou: ${m.mensagem}`);
    }
  };
  trab.postMessage({ tipo: "comecar", csv, nome: SERIE, pedido: PEDIDO, pontos: P });
}
let tEst; function agendarEstatico() { clearTimeout(tEst); tEst = setTimeout(() => visivel && desenharEstatico(), 350); }
function estado(t, vivo) { $("#estado-vivo").textContent = t; $(".placar-vivo").classList.toggle("vivo", Boolean(vivo)); }

// ---------- números da rodada ----------
let tMosaico = 0;
function placar() {
  const [d0, d1, d2] = rodada.cont, n = d0 + d1 + d2;
  if (!n) return;
  $("#v-nascidas").textContent = fmt(n);
  $("#v-dentro").textContent = pctTxt(d0 / n); $("#v-fora").textContent = pctTxt(d1 / n); $("#v-vivas").textContent = pctTxt(d2 / n);
  for (const [id, v] of [["v-dentro", d0], ["v-fora", d1], ["v-vivas", d2]]) $("#" + id).title = `${fmt(v)} de ${fmt(n)}`;
  $("#d-pct").textContent = pctTxt((d0 + d1) / n);
  $("#d-rotulo").textContent = `das ${fmt(n)} estratégias avaliadas ${rodada.fim ? "nesta página" : "até agora, nesta página,"} não sobreviveram fora da amostra. ${fmt(d1)} delas tinham passado dentro.`;
  $("#m-dentro").textContent = fmt(d0); $("#m-fora").textContent = fmt(d1); $("#m-vivas").textContent = fmt(d2);
  const agora = performance.now();
  if (agora - tMosaico > 300 || rodada.fim) { tMosaico = agora; mosaico(); }
}

const telaMosaico = $("#mosaico");
function mosaico() {
  const css = telaMosaico.clientWidth; if (!css) return;
  const n = Math.max(rodada.orgs.length, 1);
  const lado = css < 600 ? 4 : 9, vao = css < 600 ? 1 : 2, passo = lado + vao;
  const cols = Math.floor((css + vao) / passo), linhas = Math.max(1, Math.ceil(Math.max(n, PEDIDO.populacao * (PEDIDO.geracoes + 1) * PEDIDO.ilhas * 0.8) / cols));
  const dpr = Math.min(2, devicePixelRatio || 1);
  telaMosaico.style.height = `${linhas * passo}px`;
  telaMosaico.width = Math.round(css * dpr); telaMosaico.height = Math.round(linhas * passo * dpr);
  const c = telaMosaico.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cores = ["#26251f", "#77746a", "#ffb23f"];
  c.fillStyle = "#121210";
  for (let i = 0; i < cols * linhas; i++) c.fillRect((i % cols) * passo, Math.floor(i / cols) * passo, lado, lado);
  rodada.orgs.forEach((o, i) => { c.fillStyle = cores[o.d]; c.fillRect((i % cols) * passo, Math.floor(i / cols) * passo, lado, lado); });
}
let tMosRed; addEventListener("resize", () => { clearTimeout(tMosRed); tMosRed = setTimeout(mosaico, 200); });

// ---------- seções que leem a rodada ----------
function mostrarGenoma(m) {
  $("#genoma-id").textContent = `estratégia ${m.id}`;
  $("#genoma-regra").textContent = m.regra;
  $("#genoma-dna").textContent = JSON.stringify(m.estrategia, null, 1).replace(/\n\s*/g, " ");
}

function mostrarAtestado(m) {
  const r = m.resultado;
  const letra = $("#selo-letra"); letra.textContent = r.nota; letra.classList.add("pronta"); letra.setAttribute("aria-label", `Nota ${r.nota}`);
  $("#selo-leg").textContent = `nota ${r.nota} · ${r.aprovados} de ${r.total} testes · estratégia ${m.id} · ${(m.ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s no seu navegador`;
  for (const li of $$(".escala li")) li.classList.toggle("atual", li.querySelector("b").textContent === r.nota);
  for (const t of r.testes) {
    const li = $(`.testes-lista li[data-teste="${t.nome}"]`); if (!li) continue;
    li.querySelector("p").textContent = t.regra;
    const e = li.querySelector(".t-estado"); e.textContent = t.passou ? "passou" : "não passou"; e.className = "t-estado " + (t.passou ? "ok" : "nao");
  }
}

let codigoAtual = "";
async function mostrarExportar(m) {
  let mod;
  try { mod = await import("./motor/exportar.js"); } catch { return; }
  const botoes = $$(".plataformas [role=tab]");
  const escolher = (b) => {
    for (const x of botoes) { const s = x === b; x.setAttribute("aria-selected", String(s)); x.tabIndex = s ? 0 : -1; }
    try {
      const r = mod.exportar(m.estrategia, b.dataset.formato, { custo_pct: PEDIDO.custo_pct, slippage_pct: PEDIDO.slippage_pct });
      codigoAtual = r.codigo; $("#exp-arquivo").textContent = r.arquivo;
      $("#codigo-exp code").innerHTML = realcar(r.codigo);
    } catch (e) { $("#codigo-exp code").textContent = e.message; }
  };
  $(".plataformas").addEventListener("click", (e) => { const b = e.target.closest("[role=tab]"); if (b) escolher(b); });
  $(".plataformas").addEventListener("keydown", (e) => {
    const i = botoes.indexOf(document.activeElement); if (i < 0) return;
    const j = ["ArrowDown", "ArrowRight"].includes(e.key) ? (i + 1) % botoes.length : ["ArrowUp", "ArrowLeft"].includes(e.key) ? (i - 1 + botoes.length) % botoes.length : -1;
    if (j >= 0) { e.preventDefault(); botoes[j].focus(); escolher(botoes[j]); }
  });
  $("#exp-copiar").addEventListener("click", (e) => copiar(codigoAtual, e.currentTarget));
  escolher(botoes.find((b) => b.getAttribute("aria-selected") === "true") || botoes[0]);
}

// ---------- começar ----------
iniciarNav(); iniciarRevelar(); iniciarAgentes(); iniciarConta(); iniciarVida();
