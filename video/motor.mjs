// Motor do vídeo de lançamento do Alfa Aberta em pixel art (o mesmo pincel da série do James:
// apps/genesis-site/fonte/passarinhos/pixel.mjs, grade lógica pequena e escala inteira no ffmpeg).
//
// Cada quadro é função PURA de (segmento, k): nada de estado acumulado, nada de relógio, nada de
// Math.random. Mesmo numeros.json = mesmos quadros, em qualquer ordem e em qualquer máquina.
// Cada pixel vivo da cena é UMA estratégia de verdade do motor (numeros.json, semente 42): a cor é a
// aptidão que ela teve, e ela morre exatamente se morreu na rodada real. Nenhum número é digitado aqui.
//
// Grade: 320x180 (16:9, escala 6 = 1920x1080) ou 180x320 (9:16, escala 6 = 1080x1920).
import { usa, r, GLIFOS, mistura } from "../../../genesis-site/fonte/passarinhos/pixel.mjs";

export const FPS = 30;
export const BATIDA = 0.6; // 100 bpm: toda virada de cena cai numa batida
const B = (n) => n * BATIDA;

// Linha do tempo da abertura, em batidas (e em segundos por B()).
export const T = {
  pulso: 0, divide: B(4), divideFim: B(11), morte1: B(12), parede: B(16), marcha: B(17), marchaFim: B(25),
  juizo: B(26), teste0: B(28), testePasso: B(1), carimbo: B(35), nota: B(36), honesto: B(39), fim: B(43),
};
export const DURACAO = { abertura: T.fim, encerramento: B(10) };

// --- cores (todas sólidas: nada de alfa, nada de borda translúcida) ---------------------------
const FUNDO = "#06080d", GRAF_PASSADO = "#121a2b", GRAF_FUTURO = "#1d1633", PAREDE = "#3a4568", PAREDE_BRILHO = "#7aa2ff";
const BRANCO = "#eef1f8", CINZA = "#6f7893", AZUL = "#7aa2ff", VERDE = "#5ee6a8", VERMELHO = "#ff5a5f", OURO = "#ffd23f";
const REPROVADA = "#3b3551";
const RAMPA = ["#1b3a4b", "#1f6f78", "#2a9d8f", "#57cc99", "#a7e07a", "#f2e86d", "#ffd23f", "#fff3c4"];
const NOTA_COR = { A: VERDE, B: "#a7e07a", C: "#f4a261", D: "#ff8a5b", E: VERMELHO };

// --- utilidades determinísticas ------------------------------------------------------------
function h(i, sal = 0) { // hash inteiro -> [0, 1)
  let x = (Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(sal + 7, 0x85ebca6b)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0; x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const suave = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const lerp = (a, b, u) => a + (b - a) * u;
// mistura em degraus: a cor anda em 4 passos, como paleta de console, e continua sólida
const degrau = (c1, c2, u, n = 4) => mistura(c1, c2, Math.round(clamp(u) * n) / n);

// --- fonte: a 3x5 da casa + acentos e o que o português pede ---------------------------------
const EXTRA = { "·": [".", ".", "#", ".", "."], "±": [".#.", "###", ".#.", "...", "###"], ",": [".", ".", ".", "#", "#"] };
const ACENTO = { agudo: [[2, -2], [1, -1]], til: [[1, -2], [2, -2], [0, -1], [1, -1]], circ: [[1, -2], [0, -1], [2, -1]] };
const DECOMP = { "Á": ["A", "agudo"], "É": ["E", "agudo"], "Í": ["I", "agudo"], "Ó": ["O", "agudo"], "Ú": ["U", "agudo"],
  "Ã": ["A", "til"], "Õ": ["O", "til"], "Â": ["A", "circ"], "Ê": ["E", "circ"], "Ô": ["O", "circ"], "Ç": ["C", "cedilha"] };
const glifo = (ch) => EXTRA[ch] || GLIFOS[ch] || GLIFOS[" "];
export function larg(s, e = 1) { let w = 0; for (const ch of s) w += (glifo((DECOMP[ch] || [ch])[0])[0].length + 1) * e; return w - e; }
export function escreve(s, x, y, cor, e = 1) {
  let cx = Math.floor(x); y = Math.floor(y);
  for (const ch of s) {
    const [base, ac] = DECOMP[ch] || [ch];
    const gl = glifo(base);
    for (let j = 0; j < 5; j++) for (let i = 0; i < gl[j].length; i++) if (gl[j][i] === "#") r(cx + i * e, y + j * e, e, e, cor);
    if (ac === "cedilha") { r(cx + e, y + 5 * e, e, e, cor); r(cx, y + 6 * e, e, e, cor); }
    else if (ac) for (const [i, j] of ACENTO[ac]) r(cx + i * e, y + j * e, e, e, cor);
    cx += (gl[0].length + 1) * e;
  }
}
// quebra em linhas que cabem em `max` px e escreve centralizado; `n` = quantos caracteres já apareceram
function bloco(s, cx, y, cor, e, max, n = Infinity, entre = 4) {
  const linhas = []; let atual = "";
  for (const p of s.split(" ")) {
    if (p === "|") { if (atual) linhas.push(atual); atual = ""; continue; } // quebra escolhida à mão
    const t = atual ? `${atual} ${p}` : p; if (larg(t, e) > max && atual) { linhas.push(atual); atual = p; } else atual = t;
  }
  if (atual) linhas.push(atual);
  let resta = n;
  linhas.forEach((l, j) => {
    const vis = [...l].slice(0, Math.max(0, resta)).join(""); resta -= [...l].length + 1;
    if (vis) escreve(vis, Math.round(cx - larg(l, e) / 2), y + j * (5 * e + entre), cor, e);
  });
  return linhas.length * (5 * e + entre);
}
const BATE = 45; // caracteres por segundo da máquina de escrever

// --- montagem da cena a partir dos números reais ---------------------------------------------
export function montar(dados, W, H) {
  const paisagem = W > H, N = dados.estrategias.length;
  // eixo da viagem: para a direita (16:9) ou para cima (9:16). O futuro fica do lado para onde se anda.
  const L = paisagem
    ? { C0: [96, 92], C1: [258, 92], eixo: [1, 0], parede: 192, tribunal: [58, 92], testes: [128, 50], linhaTeste: 12, carimbo: [94, 128], larguraTexto: 300 }
    : { C0: [90, 232], C1: [90, 92], eixo: [0, -1], parede: 150, tribunal: [62, 104], testes: [16, 168], linhaTeste: 12, carimbo: [136, 136], larguraTexto: 168 };
  const fitMax = Math.max(...dados.estrategias.map((x) => x[0]));
  const lucroMax = Math.max(...dados.estrategias.map((x) => (x[1] == null ? 0 : x[1])));
  const raio = 44, c = raio / Math.sqrt(N);
  const gen = (i) => Math.floor(Math.log2(i + 1)), G = gen(N - 1) + 1;
  const dtGen = (T.divideFim - T.divide) / G;
  const orgs = dados.estrategias.map(([fit, lf], i) => {
    const rr = c * Math.sqrt(i + 0.5), th = i * 2.399963;
    const o = { i, fit, lf, dx: Math.cos(th) * rr, dy: Math.sin(th) * rr, nasce: i === 0 ? -1 : T.divide + gen(i) * dtGen + h(i, 1) * dtGen * 0.3,
      pai: i === 0 ? 0 : (i - 1) >> 1 };
    o.cor = fit <= 0 ? REPROVADA : RAMPA[clamp(Math.round(Math.sqrt(fit / fitMax) * (RAMPA.length - 1)), 1, RAMPA.length - 1)];
    o.corFora = lf == null ? REPROVADA : lf <= 0 ? VERMELHO : RAMPA[clamp(Math.round(Math.sqrt(lf / lucroMax) * (RAMPA.length - 1)), 2, RAMPA.length - 1)];
    if (fit <= 0) o.morre = T.morte1 + 0.3 + h(i, 2) * 1.6;
    else {
      o.parte = T.marcha + h(i, 3) * (T.marchaFim - T.marcha - 1.6);
      o.dur = 1.3 + h(i, 4) * 0.3;
      // quando cruza a parede: posição ao longo do eixo, resolvida uma vez (busca binária na curva suave)
      const a0 = proj(L, L.C0, o), a1 = proj(L, L.C1, o);
      let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (lerp(a0, a1, suave(m)) < (L.eixo[0] ? L.parede : -L.parede)) lo = m; else hi = m; }
      o.cruza = o.parte + lo * o.dur;
      if (lf <= 0) o.morre = o.cruza;
    }
    return o;
  });
  return { dados, W, H, L, orgs, paisagem, N };
}
// coordenada ao longo do eixo da viagem (cresce para o futuro): x no 16:9, -y no 9:16
function proj(L, C, o) { return L.eixo[0] ? C[0] + o.dx : -(C[1] + o.dy); }

// posição ao longo do eixo em px de tela (para 9:16 o eixo é -y; trabalhamos com a coordenada y crua)
function posicao(cena, o, t) {
  const { L } = cena;
  const fixo = (C) => [C[0] + o.dx, C[1] + o.dy];
  if (o.parte !== undefined && t >= o.parte) {
    const u = suave((t - o.parte) / o.dur), a = fixo(L.C0), b = fixo(L.C1);
    return [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
  }
  if (t < o.nasce + 0.3 && o.i > 0) { // sai de dentro da mãe e voa até o lugar dela
    const p = cena.orgs[o.pai], a = [L.C0[0] + p.dx, L.C0[1] + p.dy], b = fixo(L.C0), u = suave((t - o.nasce) / 0.3);
    return [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
  }
  const p = fixo(L.C0);
  return [p[0] + Math.sin(t * 1.7 + o.i) * 0.6, p[1] + Math.cos(t * 1.3 + o.i * 0.7) * 0.6];
}

function cruzou(cena, o, t) { return o.cruza !== undefined && t >= o.cruza; }

// poeira: 3 grãos que caem e apagam em degraus até a cor do fundo (fórmula fechada no tempo)
function poeira(o, x, y, t0, t, cor) {
  const vida = 1.1, a = t - t0;
  if (a < 0 || a > vida) return;
  for (let g = 0; g < 3; g++) {
    const vx = (h(o.i, 10 + g) * 2 - 1) * 9, vy = -4 - h(o.i, 20 + g) * 7;
    r(x + vx * a, y + vy * a + 16 * a * a, 1, 1, degrau(cor, FUNDO, a / vida));
  }
}

function fundo(cena, t, apaga = 0) {
  const { W, H, L, dados } = cena;
  r(0, 0, W, H, FUNDO);
  // o preço de verdade (BTC 4h, log), passado à esquerda/embaixo da parede e futuro do outro lado
  const g = dados.grafico, n = g.length, corte = Math.round(dados.corte_frac * (n - 1));
  const mostra = clamp((t - T.divide) / 2) * (1 - apaga);
  if (mostra <= 0) return;
  const corP = degrau(FUNDO, GRAF_PASSADO, mostra), corF = degrau(FUNDO, GRAF_FUTURO, mostra);
  const ao = (j) => (j <= corte ? (j / corte) * L.parede : L.parede + ((j - corte) / (n - 1 - corte)) * ((cena.paisagem ? cena.W : 0) - L.parede));
  let ant = null;
  for (let j = 0; j < n; j++) {
    const a = ao(j), v = g[j];
    const p = cena.paisagem ? [a, H - 26 - v * (H - 60)] : [24 + v * (W - 48), a];
    if (ant) {
      const cor = j <= corte ? corP : corF;
      if (cena.paisagem) { const x = Math.floor(p[0]); const y0 = Math.min(ant[1], p[1]), y1 = Math.max(ant[1], p[1]); for (let xx = Math.floor(ant[0]); xx <= x; xx++) r(xx, y0, 1, Math.max(1, y1 - y0 + 1), cor); }
      else { const y = Math.floor(p[1]); const x0 = Math.min(ant[0], p[0]), x1 = Math.max(ant[0], p[0]); for (let yy = Math.min(y, Math.floor(ant[1])); yy <= Math.max(y, Math.floor(ant[1])); yy++) r(x0, yy, Math.max(1, x1 - x0 + 1), 1, cor); }
    }
    ant = p;
  }
}

function parede(cena, t, apaga = 0) {
  const { W, H, L } = cena;
  const u = clamp((t - T.parede) / 0.6) * (1 - apaga);
  if (u <= 0) return;
  // no 16:9 a parede fica entre a legenda e a contagem, sem cortar texto
  const [s0, s1] = cena.paisagem ? [30, 148] : [0, W];
  const ate = s0 + Math.floor((s1 - s0) * suave(u));
  for (let s = s0; s < ate; s++) {
    // a linha brilha onde uma onda passa: dois pixels mais claros que descem/andam pela parede
    const onda = (s + Math.floor(t * 40)) % 37 < 2;
    const cor = degrau(FUNDO, onda ? PAREDE_BRILHO : PAREDE, Math.min(1, u * 1.5) * (s % 2 ? 1 : 0.75));
    if (cena.paisagem) r(L.parede, s, 1, 1, cor); else r(s, L.parede, 1, 1, cor);
  }
  if (u < 1 || apaga > 0) return;
  const { dados } = cena;
  const ini = dados.corte_data.split("-").reverse().join("/"), fim = dados.ate.split("-").reverse().join("/");
  if (cena.paisagem) {
    escreve("PASSADO", L.parede - 4 - larg("PASSADO"), 34, CINZA); escreve("FUTURO", L.parede + 4, 34, AZUL);
    escreve(`${ini} >`, L.parede + 4, 42, CINZA); escreve(fim, L.parede + 4, 49, CINZA);
  } else {
    escreve("FUTURO", 6, L.parede - 8, AZUL); escreve(`${ini} > ${fim}`, W - 6 - larg(`${ini} > ${fim}`), L.parede - 8, CINZA);
    escreve("PASSADO", 6, L.parede + 4, CINZA);
  }
}

// a célula grande: a melhor estratégia diante do atestado
const CELULA = ["....ooo....", "..oommmoo..", ".ommmmmmmo.", ".ommmnnmmo.", "ommmnnnnmmo", "ommnnhnnnmo", "ommmnnnnmmo", ".ommmnnmmo.", ".ommmmmmmo.", "..oommmoo..", "....ooo...."];
const RACHA = [[[4, 1], [5, 2], [5, 3]], [[9, 6], [8, 7], [8, 8], [7, 8]]];
function celula(x, y, e, cor, t, rachas) {
  const pulso = Math.sin(t * Math.PI * 2 / BATIDA) > 0.6 ? 1 : 0;
  const cores = { o: cor, m: mistura(cor, FUNDO, 0.78), n: mistura(cor, FUNDO, 0.35), h: pulso ? "#ffffff" : cor };
  const x0 = Math.round(x - (11 * e) / 2), y0 = Math.round(y - (11 * e) / 2);
  CELULA.forEach((l, j) => [...l].forEach((ch, i) => { if (ch !== ".") r(x0 + i * e, y0 + j * e, e, e, cores[ch]); }));
  for (let k = 0; k < rachas; k++) for (const [i, j] of RACHA[k]) r(x0 + i * e, y0 + j * e, e, e, VERMELHO);
}

const NOMES = { fora_da_amostra: "FORA DA AMOSTRA", walk_forward: "WALK-FORWARD", monte_carlo_operacoes: "MONTE CARLO DAS OPERAÇÕES",
  monte_carlo_reteste: "CUSTOS PIORES", estabilidade_parametros: "PARÂMETROS VIZINHOS ±20%", contra_o_acaso: "CONTRA O ACASO", outros_mercados: "OUTROS MERCADOS" };
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

// legendas: [início, fim, texto] — todo número vem de numeros.json
function legendas(d) {
  const reprovadas = d.avaliadas - d.lucraram_dentro, mortas = d.lucraram_dentro - d.lucraram_fora, a = d.atestado;
  return [
    [B(1), T.divide, "1 ESTRATÉGIA."],
    [T.divide, B(8), "ELA SE DIVIDE."],
    [B(8), T.morte1, "SORTEIA. MUTA. CRUZA. TESTA."],
    [T.morte1, T.parede, `${fmt(reprovadas)} FALHAM JÁ NO PASSADO.`],
    [T.parede, T.juizo, "O FUTURO QUE ELAS NUNCA VIRAM."],
    [T.juizo, T.nota, "A MELHOR VAI A JULGAMENTO."],
    [T.nota, T.honesto, `NOTA ${a.nota}. ${a.aprovados} DE ${a.total} TESTES.`],
    [T.honesto, T.fim + 1, "A NOTA É A QUE SAIU. | SEM MAQUIAGEM."],
  ].map(([de, ate, s]) => ({ de, ate, s, mortas }));
}

function contagem(cena, t) {
  const { orgs, dados: d } = cena;
  if (t < T.divide) return null;
  if (t < T.morte1) return `${fmt(orgs.filter((o) => o.nasce <= t).length)} ESTRATÉGIAS`;
  if (t < T.parede) return `${fmt(orgs.filter((o) => !(o.fit <= 0 && o.morre <= t)).length)} RESTAM`;
  if (t < T.juizo) {
    const vivas = orgs.filter((o) => o.fit > 0 && cruzou(cena, o, t) && o.lf > 0).length, mortas = orgs.filter((o) => o.fit > 0 && cruzou(cena, o, t) && o.lf <= 0).length;
    return t < T.marcha ? `${fmt(d.lucraram_dentro)} LUCRAM NO PASSADO` : `NO FUTURO: ${fmt(vivas)} VIVEM · ${fmt(mortas)} MORREM`;
  }
  return `${fmt(d.lucraram_fora)} SOBREVIVERAM ${cena.paisagem ? "·" : "|"} A MELHOR: +${String(d.melhor.fora_lucro_pct).replace(".", ",")}% FORA DA AMOSTRA`;
}

function abertura(cena, t) {
  const { W, H, L, orgs, dados: d } = cena;
  const saida = clamp((t - (T.fim - 0.5)) / 0.5);
  fundo(cena, t, t > T.juizo ? clamp((t - T.juizo) / 1.2) : 0);
  parede(cena, t, t > T.juizo ? clamp((t - T.juizo) / 0.8) : 0);
  const melhor = orgs[d.melhor.indice];
  const juizo = t >= T.juizo;
  for (const o of orgs) {
    if (t < o.nasce) continue;
    if (o === melhor && juizo) continue;
    const [x, y] = posicao(cena, o, t);
    if (o.morre !== undefined && t >= o.morre) { poeira(o, x, y, o.morre, t, o.fit <= 0 ? o.cor : VERMELHO); continue; }
    let cor = cruzou(cena, o, t) ? o.corFora : o.fit <= 0 && t >= T.morte1 ? degrau(o.cor, "#8a7fb0", 0.5 + 0.5 * Math.sin(t * 12 + o.i)) : o.cor;
    if (t - o.nasce < 0.12) cor = "#ffffff";
    if (((o.i * 7 + Math.floor(t * 6)) % 29) === 0) cor = mistura(cor, "#ffffff", 0.5);
    if (juizo) cor = degrau(cor, FUNDO, clamp((t - T.juizo) / 1.0) * 0.9);
    if (juizo && t > T.juizo + 1.2) continue;
    r(x, y, 1, 1, cor);
  }
  // a primeira: um pixel que pulsa nas batidas, antes de se dividir
  if (t < T.divide + 0.2) {
    const [x, y] = [L.C0[0], L.C0[1]], fase = (t % BATIDA) / BATIDA;
    r(x, y, 1, 1, t < 0.3 ? degrau(FUNDO, BRANCO, t / 0.3) : BRANCO);
    if (t > BATIDA && fase < 0.25) { const c = degrau(AZUL, FUNDO, fase * 4); r(x - 1, y, 1, 1, c); r(x + 1, y, 1, 1, c); r(x, y - 1, 1, 1, c); r(x, y + 1, 1, 1, c); }
    if (t > BATIDA && fase < 0.5 && fase >= 0.25) { const c = degrau(GRAF_PASSADO, FUNDO, (fase - 0.25) * 4); r(x - 2, y, 1, 1, c); r(x + 2, y, 1, 1, c); r(x, y - 2, 1, 1, c); r(x, y + 2, 1, 1, c); }
  }
  // o julgamento
  if (juizo) {
    const a = d.atestado, [x0, y0] = posicao(cena, melhor, T.juizo), u = suave((t - T.juizo) / 1.2);
    const cx = lerp(x0, L.tribunal[0], u), cy = lerp(y0, L.tribunal[1], u);
    const e = u < 0.25 ? 1 : u < 0.5 ? 2 : u < 0.75 ? 3 : 4;
    const falhas = a.testes.map((x, j) => ({ ...x, j })).filter((x) => !x.passou && t >= T.teste0 + x.j * T.testePasso + 0.15);
    celula(cx, cy, e, melhor.cor, t, falhas.length);
    a.testes.forEach((x, j) => {
      const tj = T.teste0 + j * T.testePasso;
      if (t < tj - 0.3) return;
      const ty = L.testes[1] + j * L.linhaTeste, nome = NOMES[x.nome] || x.nome.toUpperCase();
      // a linha acende branca no instante do teste e assenta na cor do veredito
      const corNome = t >= tj && t < tj + 0.25 ? BRANCO : t >= tj ? mistura(x.passou ? VERDE : VERMELHO, CINZA, 0.55) : CINZA;
      escreve([...nome].slice(0, Math.floor((t - tj + 0.3) * BATE)).join(""), L.testes[0], ty, corNome);
      if (t >= tj) {
        // o raio do teste: da célula até a linha, por 0,15 s
        if (t < tj + 0.15 && cena.paisagem) {
          const yy = ty + 2, x1 = L.testes[0] - 3;
          for (let xx = Math.round(cx + 24); xx < x1; xx++) r(xx, Math.round(lerp(cy, yy, (xx - cx - 24) / (x1 - cx - 24))), 1, 1, x.passou ? VERDE : VERMELHO);
        }
        const marca = x.passou ? "✓" : "X", mx = cena.paisagem ? L.testes[0] + 172 : W - 16;
        escreve(marca, mx, ty, x.passou ? VERDE : VERMELHO);
        if (t < tj + 0.2) escreve(marca, mx, ty, "#ffffff");
      }
    });
    if (t >= T.carimbo) carimbo(cena, a.nota, t - T.carimbo);
  }
  // legendas e contagem
  for (const l of legendas(d)) if (t >= l.de && t < l.ate) bloco(l.s, W / 2, cena.paisagem ? 10 : 12, BRANCO, 2, L.larguraTexto, Math.floor((t - l.de) * BATE));
  const cont = contagem(cena, t);
  if (cont) bloco(cont, W / 2, cena.paisagem ? 156 : 282, t >= T.juizo ? OURO : AZUL, 1, L.larguraTexto);
  if (t >= T.divide) bloco(`${d.serie.replace("USDT-", " ").toUpperCase()} · ${d.de.slice(0, 4)}-${d.ate.slice(0, 4)} · SEMENTE ${d.semente} · DADOS REAIS`, W / 2, cena.paisagem ? 170 : 304, CINZA, 1, L.larguraTexto);
  if (saida > 0) desfaz(cena, saida);
}

// a letra do selo: 5x7, desenhada à mão (a 3x5 ampliada vira um colchete)
const NOTA_GLIFO = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"], B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."], D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
};
// o selo: anel de 2 px e a letra; entra grande (escala inteira 3 -> 2 -> 1) e treme 1 px ao bater
function carimbo(cena, nota, a) {
  const [cx, cy] = cena.L.carimbo, cor = NOTA_COR[nota] || OURO;
  const k = a < 0.07 ? 3 : a < 0.14 ? 2 : 1, tr = a > 0.14 && a < 0.4 ? (Math.floor(a * 30) % 2 ? 1 : -1) : 0;
  const R = 17 * k, x = cx + tr, y = cy;
  for (let yy = -R; yy <= R; yy++) for (let xx = -R; xx <= R; xx++) {
    const d = Math.sqrt(xx * xx + yy * yy);
    if (d <= R && d > R - 2 * k) r(x + xx, y + yy, 1, 1, cor);
    else if (d <= R - 2 * k) r(x + xx, y + yy, 1, 1, mistura(cor, FUNDO, 0.85));
  }
  const e = 3 * k, gl = NOTA_GLIFO[nota];
  gl.forEach((l, j) => [...l].forEach((ch, i) => { if (ch === "#") r(x - Math.floor((5 * e) / 2) + i * e, y - Math.floor((7 * e) / 2) + j * e, e, e, cor); }));
}

// some de pixel em pixel (ordem fixa por hash): a transição da casa para a próxima cena
function desfaz(cena, u) {
  const { W, H } = cena;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (h(x * 997 + y, 99) < u) r(x, y, 2, 2, FUNDO);
}

function encerramento(cena, t) {
  const { W, H, orgs, dados: d, paisagem } = cena;
  r(0, 0, W, H, FUNDO);
  // as sobreviventes do futuro, ao fundo, andando devagar
  for (const o of orgs) {
    if (!(o.lf > 0)) continue;
    const x = (W / 2 + o.dx * (paisagem ? 3.2 : 1.9) + t * 3 * (h(o.i, 5) - 0.5)), y = (H / 2 + o.dy * (paisagem ? 1.9 : 3.4) + t * 2 * (h(o.i, 6) - 0.5));
    r(x, y, 1, 1, degrau(FUNDO, o.corFora, 0.25 + (((o.i * 7 + Math.floor(t * 6)) % 29) === 0 ? 0.25 : 0)));
  }
  const entra = (de) => Math.floor((t - de) * BATE);
  const larg0 = cena.L.larguraTexto;
  let y = paisagem ? 30 : 74;
  if (t >= B(0.5)) {
    if (paisagem) { const e = 5, w = larg("ALFA ABERTA", e), x = Math.round(W / 2 - w / 2); escreve("ALFA ", x, y, BRANCO, e); escreve("ABERTA", x + larg("ALFA ", e) + e, y, AZUL, e); y += 40; }
    else { escreve("ALFA", Math.round(W / 2 - larg("ALFA", 5) / 2), y, BRANCO, 5); escreve("ABERTA", Math.round(W / 2 - larg("ABERTA", 5) / 2), y + 32, AZUL, 5); y += 72; }
  } else y += paisagem ? 40 : 72;
  if (t >= B(2)) y += bloco("GERE. DESTRUA. ATESTE.", W / 2, y, OURO, 2, larg0, entra(B(2))) + 8; else y += paisagem ? 22 : 22;
  if (t >= B(4)) y += bloco(paisagem ? "GRÁTIS · AGPL-3.0 · NAVEGADOR OU SERVIDOR · API E MCP" : "GRÁTIS · AGPL-3.0 | NAVEGADOR OU SERVIDOR | API E MCP", W / 2, y, BRANCO, 1, larg0, entra(B(4))) + 10; else y += paisagem ? 19 : 28;
  if (t >= B(5.5)) y += bloco("ALFA.GENESISINNOVATION.IO", W / 2, y, AZUL, paisagem ? 2 : 1, larg0, entra(B(5.5))) + 8;
  bloco("NÃO É RECOMENDAÇÃO DE INVESTIMENTO.", W / 2, paisagem ? 160 : 290, CINZA, 1, larg0);
  bloco("GENESIS", W / 2, paisagem ? 170 : 304, mistura(CINZA, FUNDO, 0.4), 1, larg0);
}

// 9:16: a moldura em volta da filmagem do produto (o buraco do meio é coberto pelo vídeo)
function moldura(cena, t) {
  const { W, H, orgs } = cena;
  r(0, 0, W, H, FUNDO);
  for (const o of orgs) {
    if (!(o.lf > 0)) continue;
    const y = o.i % 2 ? 6 + ((o.dy + 44) * 0.55) : 226 + ((o.dy + 44) * 0.42);
    const x = ((W / 2 + o.dx * 1.9 + t * 4 * (h(o.i, 5) - 0.5)) % W + W) % W;
    r(x, y, 1, 1, degrau(FUNDO, o.corFora, 0.3));
  }
  bloco("O PRODUTO DE VERDADE,", W / 2, 70, BRANCO, 2, 170);
  bloco("GRAVADO NO SITE NO AR.", W / 2, 84, BRANCO, 2, 170);
  bloco("ALFA.GENESISINNOVATION.IO", W / 2, 276, AZUL, 1, 170);
  bloco("GRÁTIS · AGPL-3.0", W / 2, 286, CINZA, 1, 170);
}

export function quadro(ctx, cena, segmento, k) {
  usa(ctx);
  const t = k / FPS;
  if (segmento === "abertura") abertura(cena, t);
  else if (segmento === "encerramento") encerramento(cena, t);
  else if (segmento === "moldura") moldura(cena, t);
  else throw new Error(`segmento desconhecido: ${segmento}`);
}

// Eventos de som nos instantes exatos da cena (som.mjs sintetiza a partir deles).
export function eventos(cena) {
  const { orgs, dados: d } = cena, ev = [];
  for (let b = 1; b < 4; b++) ev.push({ t: B(b), tipo: "pulso" });
  const G = Math.floor(Math.log2(cena.N - 1)) + 1;
  for (let g = 0; g < G; g++) ev.push({ t: T.divide + (g * (T.divideFim - T.divide)) / G, tipo: "divide", g });
  for (const o of orgs) if (o.morre !== undefined && (o.i % 9 === 0)) ev.push({ t: o.morre, tipo: o.fit <= 0 ? "poeira" : "cai" });
  ev.push({ t: T.parede, tipo: "parede" });
  d.atestado.testes.forEach((x, j) => ev.push({ t: T.teste0 + j * T.testePasso, tipo: x.passou ? "passa" : "falha" }));
  ev.push({ t: T.carimbo, tipo: "carimbo" });
  return ev.sort((a, b) => a.t - b.t);
}
