// Os atalhos dos indicadores e do gerador (fila monotônica, Bollinger com desvio guardado, percentis com
// ordenação nativa) contra a conta direta que eles substituíram. Tem de dar o MESMO número, inclusive o sinal
// do zero: qualquer diferença muda o banco de uma semente já publicada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { criarAcaso } from "../public/motor/acaso.js";
import { lerCsv } from "../public/motor/dados.js";
import { maiorAnterior, menorAnterior, bollinger, indicador } from "../public/motor/indicadores.js";
import { faixaDe } from "../public/motor/gerador.js";

const iguais = (a, b, rotulo) => { assert.equal(a.length, b.length, rotulo); for (let i = 0; i < a.length; i++) assert.ok(Object.is(a[i], b[i]), `${rotulo} [${i}]: ${a[i]} != ${b[i]}`); };
// A varredura que a fila monotônica substituiu.
const varrer = (x, p, maior) => { const r = new Float64Array(x.length).fill(NaN);
  for (let i = p; i < x.length; i++) { let m = maior ? -Infinity : Infinity; for (let j = i - p; j < i; j++) if (maior ? x[j] > m : x[j] < m) m = x[j]; r[i] = m; }
  return r; };

test("maxima_e_minima_anteriores_pela_fila_dao_o_mesmo_que_varrer_a_janela", () => {
  const A = criarAcaso(8);
  // Com empates, zeros dos dois sinais, NaN e infinitos: é onde uma fila mal feita troca o valor ou o sinal.
  const especiais = [0, -0, NaN, Infinity, -Infinity, 5, 5, -3];
  for (const [n, sujeira] of [[1, 0], [7, 0], [300, 0], [300, 0.3], [300, 1], [2000, 0.05]]) {
    const x = Float64Array.from({ length: n }, () => (A.real() < sujeira ? A.escolher(especiais) : Math.round(A.real() * 40) / 4));
    for (const p of [1, 2, 5, 37, 100, 299, 5000]) {
      iguais(maiorAnterior(x, p), varrer(x, p, true), `maior n=${n} p=${p} sujeira=${sujeira}`);
      iguais(menorAnterior(x, p), varrer(x, p, false), `menor n=${n} p=${p} sujeira=${sujeira}`);
    }
  }
});

test("bollinger_com_desvio_guardado_por_periodo_da_a_mesma_banda_da_conta_direta", () => {
  for (const nome of ["BTCUSDT-1d", "PETR4-1d"]) {
    const serie = lerCsv(readFileSync(new URL(`../public/dados/${nome}.csv`, import.meta.url), "utf8"), nome);
    // Várias larguras para o mesmo período, nas duas bandas: o desvio é calculado uma vez e reaproveitado.
    for (const p of [10, 13, 50]) for (const k of [1, 1.57, 2.03, 3]) {
      iguais(indicador(serie, { ind: "bb_sup", p: [p, k] }), bollinger(serie.fechamento, p, k, 1), `${nome} sup ${p} ${k}`);
      iguais(indicador(serie, { ind: "bb_inf", p: [p, k] }), bollinger(serie.fechamento, p, k, -1), `${nome} inf ${p} ${k}`);
    }
  }
});

test("percentis_do_gerador_pela_ordenacao_nativa_dao_o_mesmo_par_do_comparador", () => {
  const antigo = (x) => { const v = Array.from(x).filter(Number.isFinite).sort((a, b) => a - b); return v.length ? [v[Math.floor(v.length * 0.1)], v[Math.floor(v.length * 0.9)]] : null; };
  const A = criarAcaso(4);
  const casos = [new Float64Array(0), Float64Array.from([NaN, NaN]), Float64Array.from([3]), Float64Array.from([0, -0, 0, -0, -0, 0, 1, -1, 0, -0])];
  // Metade dos casos é quase toda de zeros dos dois sinais, para o percentil cair num zero.
  for (let c = 0; c < 60; c++) casos.push(Float64Array.from({ length: 1 + Math.floor(A.real() * 400) }, () => {
    const u = A.real(), zeros = c % 2 ? 0.95 : 0.3; return u < 0.1 ? NaN : u < zeros ? A.escolher([0, -0]) : u < zeros + 0.02 ? Infinity : Math.round((A.real() - 0.5) * 20) / 2; }));
  let comZero = 0;
  for (const x of casos) {
    const a = antigo(x), b = faixaDe(x);
    if (a === null) { assert.equal(b, null); continue; }
    assert.ok(Object.is(a[0], b[0]) && Object.is(a[1], b[1]), `${a} != ${b} em [${[...x].slice(0, 12)}...]`);
    comZero += a[0] === 0 || a[1] === 0;
  }
  assert.ok(comZero > 5, "nenhum caso caiu num zero: o teste não exercita o desempate de -0 e +0");
});
