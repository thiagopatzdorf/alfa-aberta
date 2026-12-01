// O núcleo em Rust/WASM (nucleo/src/lib.rs) contra o motor de referência em JS (backtestJS): o mesmo
// objeto, bit a bit (deepStrictEqual separa -0 de 0 e confere a curva inteira). Sem isso o atestado deixaria
// de ser "a mesma semente dá o mesmo número em qualquer máquina": quem cai no JS e quem roda o núcleo
// precisam ver o mesmo banco.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { criarAcaso } from "../public/motor/acaso.js";
import { lerCsv, criarSerie } from "../public/motor/dados.js";
import { backtest, backtestJS } from "../public/motor/backtest.js";
import { sinaisDaEstrategia } from "../public/motor/estrategia.js";
import { sortearEstrategia, normalizar, evoluir, PADRAO } from "../public/motor/gerador.js";
import { atestar } from "../public/motor/robustez.js";
import { nucleoAtivo, usarNucleo, rodarNoNucleo, limites } from "../public/motor/nucleo.js";
import { carimboAtual, carimboGravado } from "../bin/carimbo_nucleo.mjs";

const ler = (nome) => lerCsv(readFileSync(new URL(`../public/dados/${nome}.csv`, import.meta.url), "utf8"), nome);
const igual = (serie, est, op, rotulo) => {
  const n = rodarNoNucleo(serie, est, op);
  assert.ok(n, `o núcleo recusou um pedido que devia aceitar: ${rotulo}`);
  assert.deepStrictEqual(n, backtestJS(serie, est, op), rotulo);
};
const dia = 864e5;
const serieDe = (fech, amp = 0.01) => criarSerie("t", fech.map((c, i) => ({ t: i * dia, o: i ? fech[i - 1] : c, h: Math.max(c, i ? fech[i - 1] : c) * (1 + amp), l: Math.min(c, i ? fech[i - 1] : c) * (1 - amp), c })));

test("nucleo_carrega_no_node_senao_a_paridade_compararia_o_js_com_ele_mesmo", () => {
  assert.equal(nucleoAtivo(), true);
});

test("binario_do_nucleo_foi_montado_da_fonte_rust_que_esta_no_repositorio", () => {
  // Mexeu em nucleo/ e não rodou bin/montar_nucleo.sh, ou trocou o .wasm à mão: o carimbo não fecha.
  assert.deepEqual(carimboAtual(), carimboGravado());
});

test("estrategias_sorteadas_dao_o_mesmo_resultado_no_nucleo_e_no_js_em_series_janelas_e_custos", () => {
  let total = 0, comOperacoes = 0;
  for (const [nome, sementes] of [["BTCUSDT-1d", [1, 2]], ["PETR4-1d", [3]], ["ETHUSDT-4h", [4]]]) {
    const serie = ler(nome), n = serie.n, corte = Math.floor(n * 0.7);
    for (const semente of sementes) {
      const A = criarAcaso(semente);
      for (let k = 0; k < 150; k++) {
        const est = normalizar(sortearEstrategia(A, serie, { ...PADRAO, direcao: "livre", max_condicoes: 4, _corte: corte }));
        const janelas = [{}, { ini: 0, fim: corte }, { ini: corte, fim: n }, { ini: 17, fim: 18 }, { ini: 40, fim: 40 },
          { custo_pct: 0.31, slippage_pct: 0.17 }, { custo_pct: 0, slippage_pct: 0, ini: 5, fim: n - 3 }];
        for (const op of janelas) igual(serie, est, op, `${nome} ${JSON.stringify(est)} ${JSON.stringify(op)}`);
        total += janelas.length;
        if (backtestJS(serie, est).trades.length) comOperacoes++;
      }
    }
  }
  assert.ok(comOperacoes > 300, `só ${comOperacoes} estratégias operaram: o teste não exercita o laço`);
  assert.equal(total, 4 * 150 * 7);
});

test("comparacao_no_limite_do_arredondamento_de_6_casas_decide_igual_ao_js", () => {
  // Indicador e constante a menos de 4 milionésimos: é onde o atalho do núcleo não vale e ele tem de
  // arredondar como o Math.round (meio para cima, inclusive no negativo). Um round() comum erra aqui.
  const A = criarAcaso(11), passos = [0, 4e-7, 5e-7, 6e-7, 1e-6, 1.4999e-6, 1.5e-6, 2.5e-6, 3.9e-6, 4.1e-6];
  for (const centro of [0, 12.3456785, -7.0000005, 99999.9999995, 0.0000005]) {
    const fech = Array.from({ length: 400 }, () => centro + A.escolher(passos) * A.escolher([1, -1]) + 50);
    const serie = serieDe(fech, 0.02);
    for (const op of [">", "<", "cruza_acima", "cruza_abaixo"]) for (const direcao of ["ambas", "compra", "venda"]) {
      const est = { versao: 1, direcao, entrada: [{ op, a: { ind: "preco", campo: "fechamento" }, b: { k: centro + 50 } }], saida: { atr_p: 3, barras_max: 2, inverter: true } };
      igual(serie, est, {}, `centro ${centro} ${op} ${direcao}`);
    }
  }
});

test("empate_exato_em_numero_negativo_arredonda_para_cima_como_o_math_round", () => {
  // Math.round(-2.5) é -2; o round() do Rust daria -3 e o sinal mudaria de barra. Preço negativo não existe,
  // mas CCI, ROC e MACD são negativos o tempo todo: aqui o valor negativo entra direto, pelo preço, para o
  // empate ser exato (x * 1e6 termina em ,5 sem erro de conta).
  const empates = [];
  for (let k = 0; empates.length < 40; k++) { const x = -(k + 0.5) / 1e6; if (x * 1e6 === -(k + 0.5)) empates.push([x, k]); }
  const A = criarAcaso(5), fech = Array.from({ length: 500 }, () => A.escolher(empates)[0]);
  const serie = criarSerie("neg", fech.map((c, i) => ({ t: i * dia, o: c, h: c + 1e-6, l: c - 1e-6, c })));
  let operaram = 0;
  for (const [, k] of empates.slice(0, 12)) for (const op of [">", "<", "cruza_acima", "cruza_abaixo"]) {
    const est = { versao: 1, direcao: "compra", entrada: [{ op, a: { ind: "preco", campo: "fechamento" }, b: { k: -k / 1e6 } }], saida: { atr_p: 2, barras_max: 1 } };
    igual(serie, est, { custo_pct: 0, slippage_pct: 0 }, `k=${k} ${op}`);
    operaram += backtestJS(serie, est).trades.length > 0;
  }
  assert.ok(operaram > 20, `só ${operaram} casos operaram`);
});

test("precos_na_casa_dos_trilhoes_caem_na_divisao_de_verdade_e_ainda_batem", () => {
  const A = criarAcaso(3);
  let p = 3e12; const fech = Array.from({ length: 600 }, () => (p *= 1 + (A.real() - 0.5) * 0.04));
  const serie = serieDe(fech);
  for (const k of [3e12, 2.9e12]) for (const op of [">", "cruza_abaixo"])
    igual(serie, { versao: 1, direcao: "ambas", entrada: [{ op, a: { ind: "sma", p: [5] }, b: { k } }, { op: "<", a: { ind: "rsi", p: [5] }, b: { k: 80 } }], saida: { atr_p: 5, stop_atr: 1.5, alvo_atr: 3 } }, {}, `${k} ${op}`);
  // Vizinhos de ponto flutuante (um degrau de distância) nessa faixa: o empate e o quase empate em que o
  // núcleo divide por 1e6 como o JS. Medido em 27/11: em 26 faixas de 2,3e9 a 1e15 nenhum par de vizinhos
  // muda de resposta sem a divisão, então este caso confere a paridade, mas não prova que a divisão é
  // necessária. Ela fica no núcleo porque é a conta do JS e só roda acima de 2 bilhões.
  const u = 2 ** -10, base = 4.5e12, viz = Array.from({ length: 400 }, () => base + A.inteiro(0, 12) * u);
  const colada = criarSerie("viz", viz.map((c, i) => ({ t: i * dia, o: c, h: c + 1e6, l: c - 1e6, c })));
  for (let k = 0; k <= 12; k++) for (const op of [">", "<", "cruza_acima", "cruza_abaixo"])
    igual(colada, { versao: 1, direcao: "compra", entrada: [{ op, a: { ind: "preco", campo: "fechamento" }, b: { k: base + k * u } }], saida: { atr_p: 2, barras_max: 1 } }, {}, `vizinho ${k} ${op}`);
});

test("sinais_prontos_com_sinais_perdidos_consomem_o_acaso_na_mesma_ordem_do_js", () => {
  const serie = ler("BTCUSDT-1d");
  const est = { versao: 1, direcao: "ambas", entrada: [{ op: "cruza_acima", a: { ind: "ema", p: [10] }, b: { ind: "ema", p: [40] } }], saida: { atr_p: 14, stop_atr: 2, alvo_atr: 4, inverter: true } };
  const sinais = sinaisDaEstrategia(serie, est);
  for (const janela of [{}, { ini: 100, fim: 900 }]) {
    const A = criarAcaso(9), B = criarAcaso(9);
    const n = rodarNoNucleo(serie, est, { sinais, pular: () => A.chance(0.3), ...janela });
    const j = backtestJS(serie, est, { sinais, pular: () => B.chance(0.3), ...janela });
    assert.deepStrictEqual(n, j);
    assert.equal(A.real(), B.real(), "o núcleo sorteou um número a mais ou a menos que o JS");
  }
});

test("pedido_fora_do_contrato_volta_para_o_js_com_o_mesmo_resultado_ou_o_mesmo_erro", () => {
  const serie = ler("BTCUSDT-1d");
  const est = { versao: 1, direcao: "ambas", entrada: [{ op: ">", a: { ind: "rsi", p: [14] }, b: { k: 60 } }], saida: { atr_p: 14, barras_max: 5 } };
  assert.equal(rodarNoNucleo(serie, est, { fim: serie.n + 10 }), null); // além do fim: o JS lê undefined, o WASM leria memória alheia
  assert.equal(rodarNoNucleo(serie, est, { ini: 2.5 }), null);
  assert.equal(rodarNoNucleo(serie, est, { pular: () => false }), null);
  const ruim = { ...est, entrada: [{ op: ">", a: { ind: "nao_existe", p: [3] }, b: { k: 1 } }] };
  assert.equal(rodarNoNucleo(serie, ruim, {}), null);
  assert.throws(() => backtest(serie, ruim), /indicador desconhecido: nao_existe/);
  assert.throws(() => backtest(serie, est, { ini: 10, fim: 5 }), RangeError);
});

test("teto_de_copias_de_indicadores_esvazia_a_memoria_sem_mudar_o_resultado", () => {
  const serie = ler("BTCUSDT-1d"), antes = limites.copias_bytes;
  limites.copias_bytes = 3 * serie.n * 8; // cabe três indicadores: cada estratégia nova passa do teto
  try {
    for (let p = 5; p < 60; p++) {
      const est = { versao: 1, direcao: "ambas", entrada: [{ op: "cruza_acima", a: { ind: "ema", p: [p] }, b: { ind: "sma", p: [p + 20] } }, { op: "<", a: { ind: "rsi", p: [2 + (p % 20)] }, b: { k: 70 } }], saida: { atr_p: 14, stop_atr: 2, alvo_atr: 4 } };
      igual(serie, est, {}, `p=${p}`);
    }
  } finally { limites.copias_bytes = antes; }
});

test("evolucao_e_atestado_inteiros_sao_identicos_com_o_nucleo_ligado_e_desligado", () => {
  const rodar = () => {
    const serie = ler("BTCUSDT-1d");
    const banco = evoluir(serie, { populacao: 40, geracoes: 6, semente: 21, ilhas: 2 });
    return JSON.stringify({ banco, atestado: atestar(serie, banco.banco[0].estrategia, { semente: 21 }, [ler("PETR4-1d")]) });
  };
  const comNucleo = rodar();
  usarNucleo(false);
  try { assert.equal(nucleoAtivo(), false); assert.equal(rodar(), comNucleo); } finally { usarNucleo(true); }
});
