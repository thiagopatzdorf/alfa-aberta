// Monte Carlo das operações em ponto fixo: o mesmo número na CPU (aqui) e na GPU (gpu.js).
//
// Por que ponto fixo: a GPU (WGSL) só tem f32 e a CPU soma em f64; somando em ponto flutuante,
// os dois caminhos dariam percentis diferentes na última casa, e o atestado deixaria de ser
// conferível ("não confie, confira"). Então cada retorno de operação vira um inteiro em
// milionésimos de ponto percentual (ESCALA = 1e6, i32: |retorno| < 2.147%), e toda soma e
// todo drawdown são contas inteiras e exatas:
//   - CPU: Number guarda inteiro exato até 2^53; |soma| <= operações x 2^31 < 2^53 enquanto
//     houver menos de 2^21 operações (MAX_OPERACOES).
//   - GPU: inteiro de 64 bits emulado com dois u32 (lo, hi) em complemento de dois.
// Os percentis saem da mesma função (resumir), em JS, sobre os mesmos inteiros.
//
// Por que um fluxo de acaso por simulação: na GPU cada simulação é uma thread e não pode
// esperar a anterior para continuar o mesmo fluxo. A simulação s usa mulberry32 semeado com
// sementeSimulacao(base, s), igual nos dois caminhos; a simulação 0..999 do atestado é também
// o começo do "Monte Carlo profundo" (10 mil a 100 mil), que só estende a mesma série.
import { criarAcaso } from "./acaso.js";

export const ESCALA = 1e6;
export const N_ATESTADO = 1000; // o número oficial do atestado, igual na CPU e na GPU
export const PULAR = 0.1; // fração de operações puladas em cada sequência
export const MAX_OPERACOES = 2 ** 21; // acima disso floor(real() * n) deixa de ser exato em f64
const I32_MAX = 2 ** 31 - 1;

// fmix32 (finalizador do MurmurHash3): espalha sementes vizinhas para fluxos sem correlação.
export function fmix32(h) {
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}
export const sementeSimulacao = (base, s) => fmix32((base + Math.imul(s, 0x9e3779b9)) >>> 0);

// Limiar inteiro de chance(p): u / 2^32 < p  <=>  u < ceil(p * 2^32) (p * 2^32 é exato em f64).
export const limiarChance = (p) => Math.ceil(p * 4294967296);

// Retornos em % (f64) -> inteiros em milionésimos de ponto. cabeI32 diz se a GPU pode rodar.
export function quantizar(rets) {
  if (rets.length >= MAX_OPERACOES) throw new Error(`Monte Carlo: ${rets.length} operações passam do teto de ${MAX_OPERACOES}`);
  const q = new Float64Array(rets.length);
  let cabeI32 = true;
  for (let i = 0; i < rets.length; i++) {
    const v = Math.round(rets[i] * ESCALA);
    if (!Number.isFinite(v)) throw new Error("Monte Carlo: retorno não finito");
    if (v > I32_MAX || v < -I32_MAX) cabeI32 = false;
    q[i] = v;
  }
  return { q, cabeI32 };
}

// Caminho da CPU: simulações [ini, ini + n). Lucro final e drawdown máximo de cada uma, em
// inteiros (unidades de ESCALA). Mesma regra do maxDrawdown de metricas.js: pico começa em 0.
export function simularCPU(q, base, n, ini = 0) {
  const len = q.length, lucros = new Float64Array(n), dds = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const A = criarAcaso(sementeSimulacao(base, ini + k));
    let acum = 0, pico = 0, dd = 0;
    for (let i = 0; i < len; i++) {
      if (A.chance(PULAR)) continue;
      acum += q[Math.floor(A.real() * len)];
      if (acum > pico) pico = acum;
      if (pico - acum > dd) dd = pico - acum;
    }
    lucros[k] = acum; dds[k] = dd;
  }
  return { lucros, dds };
}

const percentil = (ordenado, p) => ordenado[Math.min(ordenado.length - 1, Math.floor(p * ordenado.length))];
const r2 = (x) => Math.round(x * 100) / 100;

// Percentis em % a partir dos inteiros; a mesma função para os dois caminhos.
export function resumir(lucros, dds) {
  const L = Float64Array.from(lucros).sort(), D = Float64Array.from(dds).sort();
  return {
    lucro_p5_pct: r2(percentil(L, 0.05) / ESCALA), lucro_mediano_pct: r2(percentil(L, 0.5) / ESCALA),
    lucro_p95_pct: r2(percentil(L, 0.95) / ESCALA), dd_p95_pct: r2(percentil(D, 0.95) / ESCALA),
    lucrativas_pct: r2((100 * L.filter((x) => x > 0).length) / L.length), p5_inteiro: percentil(L, 0.05),
  };
}
