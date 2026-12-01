// Ponte para o núcleo em Rust/WASM (nucleo/src/lib.rs): sinais, laço do backtest e métricas num binário só,
// o mesmo no navegador e no servidor. O motor em JS (backtestJS) continua sendo o contrato e a reserva:
// test/nucleo.test.mjs exige o resultado idêntico, bit a bit, então trocar um pelo outro no meio de uma
// evolução não muda o banco. Por isso o navegador pode começar em JS e passar ao núcleo quando ele carrega.
//
// O que NÃO vem para cá: indicadores (ficam no JS, uma fonte só, e chegam ao núcleo como cópia do vetor)
// e qualquer entrada fora do contrato (faixa estranha, operando desconhecido): devolve null e o JS responde,
// com o mesmo erro de sempre.
import { espelhar } from "./estrategia.js";
import { indicador, atrDaSerie } from "./indicadores.js";
import { barrasPorAno } from "./metricas.js";

const MOTIVOS = ["inversao", "stop", "alvo", "tempo", "fim"];
const OPS = { ">": 0, "<": 1, cruza_acima: 2, cruza_abaixo: 3 };
const ARGS = 17 + 2 * 6 * 5; // cabeçalho + até 6 condições por lado, 5 campos cada
// Cópias de indicadores por série dentro do WASM. Passou do teto, as cópias saem e são refeitas sob
// demanda: sem isso uma evolução longa (milhares de parâmetros diferentes) cresceria sem parar.
// 16 MB por série: medido igual a 64 MB em velocidade (recopiar é barato) e o pod do servidor tem 768 Mi.
export const limites = { copias_bytes: 16 * 1024 * 1024 };

let w = null, pArgs = 0, ligado = true;
const series = new WeakMap();
// Série recolhida pelo coletor devolve a memória dela no WASM (o servidor recebe CSV novo a cada tarefa).
const lixeira = new FinalizationRegistry((blocos) => { for (const [p, b] of blocos) w.libera(p, b); });

function ligar(instancia) { w = instancia.exports; pArgs = w.aloca(ARGS * 8); }

const fs = globalThis.process?.getBuiltinModule?.("node:fs");
// Resolve para true quando o núcleo está no ar. No Node carrega já, de forma síncrona; no navegador busca
// o arquivo (e, sem 'wasm-unsafe-eval' na CSP ou sem WebAssembly, fica em false e o JS segue sozinho).
export const pronto = (async () => {
  try {
    const url = new URL("./nucleo.wasm", import.meta.url);
    if (fs && url.protocol === "file:") ligar(new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(url)), {}));
    else ligar((await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer(), {})).instance);
  } catch { w = null; }
  return !!w;
})();

export const nucleoAtivo = () => !!w && ligado;
// Para medir e para o teste de paridade: desliga sem descarregar.
export function usarNucleo(sim) { ligado = !!sim; }

const f64 = (p, n) => new Float64Array(w.memory.buffer, p, n);
const vetorOk = (v, n) => v instanceof Float64Array && v.length === n;

// Os vetores entram em blocos grandes (32 vetores por bloco), não um pedido de memória por vetor. Medido em
// 27/11: pedindo um a um, a memória do WASM crescia centenas de vezes por evolução, cada crescimento troca
// o ArrayBuffer e o V8 respondia com uma coleta completa (481 numa evolução; o núcleo ficava mais lento
// que o JS na série diária).
function copiar(e, v) {
  let b = e.blocos[e.blocos.length - 1];
  if (!b || b[2] + v.byteLength > b[1]) {
    const bytes = Math.max(v.byteLength, 32 * e.n * 8);
    b = [w.aloca(bytes), bytes, 0];
    e.blocos.push(b);
  }
  const p = b[0] + b[2];
  b[2] += v.byteLength;
  f64(p, v.length).set(v);
  return p;
}

// A série entra no núcleo uma vez, por cópia dos quatro vetores de preço. Vale a mesma premissa do cache
// de indicadores do JS: série criada não é editada no lugar (criarSerie preenche e ninguém mais escreve).
// Trocar um vetor por outro é percebido (a cópia é por identidade do vetor) e a série entra de novo.
function estadoDa(serie) {
  let e = series.get(serie);
  const n = serie.n, base = [serie.abertura, serie.maxima, serie.minima, serie.fechamento];
  if (e && e.n === n && base.every((v) => e.fixos.has(v))) return e;
  if (e) { lixeira.unregister(serie); for (const [p, b] of e.blocos.splice(0)) w.libera(p, b); series.delete(serie); }
  if (!(Number.isInteger(n) && n > 0) || !base.every((v) => vetorOk(v, n))) return null;
  // blocos: [ponteiro, bytes, usados]. O primeiro guarda o que é da série (preços e o vetor de sinal pronto).
  e = { n, blocos: [], fixos: new Map(), copias: new Map(), bytes: 0, sinal: 0, bpa: barrasPorAno(serie) };
  for (const v of base) e.fixos.set(v, copiar(e, v));
  e.sinal = e.blocos[0][0] + e.blocos[0][2]; e.blocos[0][2] += 8 * Math.ceil(n / 8);
  e.usadosFixos = e.blocos[0][2];
  series.set(serie, e);
  lixeira.register(serie, e.blocos, serie);
  return e;
}

function ponteiro(e, v) {
  let p = e.fixos.get(v) ?? e.copias.get(v);
  if (p === undefined) { p = copiar(e, v); e.copias.set(v, p); e.bytes += v.byteLength; }
  return p;
}

function esvaziar(e) {
  for (const [p, b] of e.blocos.splice(1)) w.libera(p, b);
  e.blocos[0][2] = e.usadosFixos;
  e.copias.clear(); e.bytes = 0;
}

// Junta um lado (compra ou venda) em `L`, 5 campos por condição. Devolve quantas condições, ou -2 se algo
// foge do contrato. Vai para uma lista comum e não direto na memória do WASM: copiar um indicador pode
// crescer a memória, e a vista antiga passa a engolir as escritas em silêncio (medido: a venda sumia).
function juntarLado(e, serie, conds, L) {
  if (!Array.isArray(conds) || conds.length > 6) return -2;
  for (const c of conds) {
    const op = OPS[c.op];
    if (op === undefined) return -2;
    L.push(op);
    for (const o of [c.a, c.b]) {
      if (o.k !== undefined) {
        if (typeof o.k !== "number") return -2;
        L.push(1, o.k);
      } else {
        const v = indicador(serie, o);
        if (!vetorOk(v, e.n)) return -2;
        L.push(0, ponteiro(e, v));
      }
    }
  }
  return conds.length;
}

// O backtest inteiro no núcleo. Devolve o mesmo objeto de backtestJS, ou null quando o pedido não cabe aqui.
export function rodarNoNucleo(serie, est, opcoes) {
  if (!w || !ligado) return null;
  try {
    const e = estadoDa(serie);
    if (!e) return null;
    const n = e.n, ini = opcoes.ini ?? 0, fim = opcoes.fim ?? n;
    if (!Number.isInteger(ini) || !Number.isInteger(fim) || ini < 0 || fim < ini || fim > n) return null;
    const custo = opcoes.custo_pct ?? 0.05, slip = (opcoes.slippage_pct ?? 0.02) / 100, s = est.saida;
    const stop = s.stop_atr || 0, alvo = s.alvo_atr || 0, barrasMax = s.barras_max || 0;
    if (![custo, slip, stop, alvo, barrasMax].every(Number.isFinite)) return null;
    if (opcoes.pular && !opcoes.sinais) return null;
    if (e.bytes > limites.copias_bytes) esvaziar(e);

    const L = [];
    let nc = -1, nv = -1, pSinal = 0;
    if (opcoes.sinais) {
      // Sinais prontos (teste contra o acaso, reteste): o sorteio de `pular` acontece aqui, na mesma
      // ordem do JS (uma chamada por barra com sinal, fora a última), e o núcleo recebe o sinal final.
      const { compra, venda } = opcoes.sinais, pular = opcoes.pular;
      if (!(compra?.length >= n && venda?.length >= n)) return null;
      const S = new Int8Array(w.memory.buffer, e.sinal, n);
      for (let j = ini; j < fim - 1; j++) {
        const x = compra[j] && !venda[j] ? 1 : venda[j] && !compra[j] ? -1 : 0;
        S[j] = x && !(pular && pular(j)) ? x : 0;
      }
      pSinal = e.sinal;
    } else {
      // Mesma ordem do JS: primeiro a compra, depois a venda espelhada (os indicadores entram no cache igual).
      if (est.direcao !== "venda") { nc = juntarLado(e, serie, est.entrada, L); if (nc === -2) return null; }
      if (est.direcao !== "compra") { nv = juntarLado(e, serie, est.entrada.map(espelhar), L); if (nv === -2) return null; }
    }
    const atr = atrDaSerie(serie, s.atr_p);
    if (!vetorOk(atr, n)) return null;
    const pAtr = ponteiro(e, atr);
    const F = e.fixos;
    f64(pArgs, ARGS).set([F.get(serie.abertura), F.get(serie.maxima), F.get(serie.minima), F.get(serie.fechamento), pAtr, ini, fim,
      custo, slip, stop, alvo, barrasMax, s.inverter ? 1 : 0, e.bpa, pSinal, nc, nv, ...L]);

    const R = f64(w.backtest(pArgs), 16), nT = R[13], T = f64(R[14], nT * 7), trades = new Array(nT);
    for (let i = 0, k = 0; i < nT; i++, k += 7)
      trades[i] = { dir: T[k], iEnt: T[k + 1], iSai: T[k + 2], pEnt: T[k + 3], pSai: T[k + 4], ret: T[k + 5], motivo: MOTIVOS[T[k + 6]] };
    return { trades, equity: f64(R[15], fim - ini).slice(), ini, fim,
      metricas: { operacoes: R[0], lucro_pct: R[1], lucro_ano_pct: R[2], fator_lucro: R[3], acerto_pct: R[4], media_pct: R[5],
        dd_max_pct: R[6], retorno_dd: R[7], sharpe: R[8], sqn: R[9], estabilidade: R[10], exposicao_pct: R[11], anos: R[12] } };
  } catch { return null; } // estratégia malformada: o JS refaz e lança o erro de sempre
}
