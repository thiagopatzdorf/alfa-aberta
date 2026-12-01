// Paridade do Monte Carlo entre CPU e GPU. A GPU de verdade só existe no navegador; aqui o
// kernel WGSL é provado pela tradução linha a linha (emularKernel) contra o caminho da CPU.
// A prova com WebGPU real (Chromium + SwiftShader) está em bin/gpu_paridade.cjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { criarAcaso } from "../public/motor/acaso.js";
import { lerCsv } from "../public/motor/dados.js";
import { ESCALA, N_ATESTADO, quantizar, simularCPU, resumir, sementeSimulacao, limiarChance } from "../public/motor/montecarlo.js";
import { WGSL, emularKernel, paraNumero } from "../public/motor/gpu.js";
import { atestar, entradaMonteCarlo } from "../public/motor/robustez.js";

const btc = () => lerCsv(readFileSync(new URL("../public/dados/BTCUSDT-1d.csv", import.meta.url), "utf8"), "BTCUSDT-1d");
const EST = { versao: 1, direcao: "compra", entrada: [{ op: "cruza_acima", a: { ind: "ema", p: [10] }, b: { ind: "ema", p: [40] } }], saida: { atr_p: 14, stop_atr: 2, alvo_atr: 4 } };
const I32 = 2 ** 31 - 1;
const aleatorios = (semente, n, amp) => { const A = criarAcaso(semente); return Float64Array.from({ length: n }, () => Math.round((A.real() * 2 - 1) * amp)); };

test("kernel_wgsl_emulado_da_os_mesmos_inteiros_que_a_cpu_em_qualquer_semente_e_tamanho", () => {
  for (const [sem, len, amp] of [[1, 1, 5e6], [7, 13, 3e7], [42, 250, 1e8], [2 ** 32 - 1, 777, I32], [123456, 64, I32]]) {
    const q = aleatorios(sem, len, amp), q32 = Int32Array.from(q);
    for (const base of [0, 2, 0xdeadbeef, 0xffffffff]) {
      const cpu = simularCPU(q, base, 40), gpu = emularKernel(q32, base, 40);
      assert.deepEqual([...gpu.lucros], [...cpu.lucros], `lucro sem=${sem} len=${len} base=${base}`);
      assert.deepEqual([...gpu.dds], [...cpu.dds], `dd sem=${sem} len=${len} base=${base}`);
    }
  }
});

test("lote_da_gpu_com_deslocamento_continua_a_mesma_serie_de_simulacoes", () => {
  const q = aleatorios(9, 120, 2e7);
  const tudo = simularCPU(q, 77, 300), meio = emularKernel(Int32Array.from(q), 77, 100, 200);
  assert.deepEqual([...meio.lucros], [...tudo.lucros.slice(200)]);
  assert.deepEqual([...simularCPU(q, 77, 100, 200).dds], [...tudo.dds.slice(200)]);
});

test("soma_em_ponto_fixo_e_exata_ate_perto_do_teto_de_i32_por_operacao", () => {
  // Referência em BigInt, sem nenhum arredondamento: a CPU em Number tem de bater em cheio.
  const q = Float64Array.from({ length: 400 }, (_, i) => (i % 3 ? I32 : -I32 + 1));
  const { lucros, dds } = simularCPU(q, 5, 20);
  for (let s = 0; s < 20; s++) {
    const A = criarAcaso(sementeSimulacao(5, s));
    let acum = 0n, pico = 0n, dd = 0n;
    for (let i = 0; i < q.length; i++) { if (A.chance(0.1)) continue; acum += BigInt(q[Math.floor(A.real() * q.length)]); if (acum > pico) pico = acum; if (pico - acum > dd) dd = pico - acum; }
    assert.equal(BigInt(lucros[s]), acum); assert.equal(BigInt(dds[s]), dd);
  }
});

test("retorno_que_nao_cabe_em_i32_desliga_a_gpu_mas_nao_a_cpu", () => {
  assert.equal(quantizar([1.5, -2.25]).cabeI32, true);
  assert.deepEqual([...quantizar([1.5, -2.25]).q], [1.5e6, -2.25e6]);
  assert.equal(quantizar([2200]).cabeI32, false); // 2.200% numa operação: 2,2e9 > 2^31 - 1
  assert.equal(quantizar([-2147.49]).cabeI32, false);
  assert.equal(quantizar([-2147.48]).cabeI32, true);
});

test("limiar_inteiro_do_pulo_equivale_a_chance_em_ponto_flutuante", () => {
  const L = limiarChance(0.1);
  assert.equal(L, 429496730);
  for (const u of [L - 1, L, L + 1, 0, 2 ** 32 - 1]) assert.equal(u / 2 ** 32 < 0.1, u < L, `u=${u}`);
});

test("int64_emulado_converte_negativos_e_grandes_sem_perder_precisao", () => {
  assert.equal(paraNumero(0xffffffff, 0xffffffff), -1);
  assert.equal(paraNumero(0, 1), 2 ** 32);
  assert.equal(paraNumero(0, 0xffffffff), -(2 ** 32));
  assert.equal(paraNumero(3, 0xfffffffe), -(2 ** 33) + 3);
  assert.equal(paraNumero(0x12345678, 0x1fffff), 0x1fffff * 2 ** 32 + 0x12345678);
});

test("kernel_wgsl_nao_tem_conta_em_ponto_flutuante_e_usa_as_constantes_da_cpu", () => {
  assert.doesNotMatch(WGSL, /\bf32\b|\bf16\b/);
  for (const k of ["0x6d2b79f5u", "0x9e3779b9u", "0x85ebca6bu", "0xc2b2ae35u", "(t | 1u)", "(t | 61u)"]) assert.ok(WGSL.includes(k), k);
});

test("atestado_com_simulacoes_da_gpu_e_identico_ao_da_cpu", () => {
  const s = btc(), pedido = { custo_pct: 0.1, semente: 11 };
  const ent = entradaMonteCarlo(s, EST, pedido);
  assert.equal(ent.n, N_ATESTADO);
  assert.ok(ent.cabeI32 && ent.operacoes >= 10);
  const daGpu = emularKernel(Int32Array.from(ent.q), ent.semente, ent.n);
  const cpu = atestar(s, EST, pedido), gpu = atestar(s, EST, pedido, [], { monteCarlo: { ...daGpu, semente: ent.semente, operacoes: ent.operacoes } });
  assert.deepEqual(gpu, cpu);
});

test("simulacoes_de_outra_entrada_sao_ignoradas_e_a_cpu_refaz", () => {
  const s = btc(), ent = entradaMonteCarlo(s, EST, {});
  const lixo = { lucros: new Float64Array(ent.n).fill(-1e9), dds: new Float64Array(ent.n), semente: ent.semente ^ 1, operacoes: ent.operacoes };
  assert.deepEqual(atestar(s, EST, {}, [], { monteCarlo: lixo }), atestar(s, EST, {}));
});

test("ponto_fixo_fica_a_menos_de_um_milionesimo_de_ponto_por_operacao_da_soma_em_float", () => {
  // O arredondamento de cada retorno é no máximo 0,5e-6 ponto; a soma de k operações erra no máximo k x 0,5e-6.
  const rets = Array.from({ length: 300 }, (_, i) => Math.sin(i * 1.7) * 3.21987654321);
  const { q } = quantizar(rets);
  const A = criarAcaso(sementeSimulacao(3, 0));
  let f = 0;
  for (let i = 0; i < rets.length; i++) { if (A.chance(0.1)) continue; f += rets[Math.floor(A.real() * rets.length)]; }
  assert.ok(Math.abs(simularCPU(q, 3, 1).lucros[0] / ESCALA - f) <= rets.length * 0.5e-6 + 1e-9);
  const r = resumir([3e6, -1e6, 2e6], [0, 1e6, 5e5]);
  assert.equal(r.lucro_mediano_pct, 2); assert.equal(r.dd_p95_pct, 1);
});
