// Trabalhador (Web Worker de módulo): roda UMA ilha da evolução, ou um atestado, fora da
// thread da página. Cada ilha tem semente própria (semente + número da ilha), então o banco
// final depende só da semente e do número de ilhas, nunca de quantos núcleos a máquina tem.
import { lerCsv } from "./motor/dados.js";
import { evoluirIlha } from "./motor/gerador.js";
import { atestar, entradaMonteCarlo } from "./motor/robustez.js";
import { simularCPU, resumir } from "./motor/montecarlo.js";
import { simularGPU } from "./motor/gpu.js";
import { pronto as nucleoPronto } from "./motor/nucleo.js";

const series = new Map(); // nome -> série já lida (o CSV é lido uma vez por trabalhador)

function serieDe(nome) {
  const s = series.get(nome);
  if (!s) throw new Error(`série não carregada no trabalhador: ${nome}`);
  return s;
}

function evoluir({ serie, pedido, ilha }) {
  const s = serieDe(serie);
  let buf = [], contadas = 0, ultimo = performance.now();
  const despejar = (forcar) => {
    const agora = performance.now();
    if (!forcar && agora - ultimo < 90) return;
    ultimo = agora;
    const dados = Float32Array.from(buf);
    buf = [];
    postMessage({ tipo: "pontos", ilha, contadas, dados }, [dados.buffer]);
  };
  const aoAvaliar = (v) => {
    contadas++;
    if (v.is) buf.push(v.is.lucro_pct, v.is.dd_max_pct, v.fit);
    despejar(false);
  };
  const r = evoluirIlha(s, pedido, (p) => { postMessage({ tipo: "progresso", ...p }); despejar(true); }, ilha, aoAvaliar);
  despejar(true);
  postMessage({ tipo: "ilha", ilha, resultado: r });
}

// Simulações do Monte Carlo das operações: GPU quando dá (WebGPU), senão CPU. Os dois caminhos
// dão os mesmos inteiros (montecarlo.js), então trocar um pelo outro não muda o atestado; só a
// velocidade, que volta junto para a página mostrar ("GPU" ou "CPU" e simulações por segundo).
// acelerar: "auto" (padrão), "cpu" (força a CPU) ou "gpu" (só para teste: sem GPU, falha).
async function simular(ent, n, acelerar = "auto", aoProgresso) {
  const t0 = performance.now();
  let r = null;
  if (acelerar !== "cpu" && ent.cabeI32) r = await simularGPU(ent.q, ent.semente, n, { aoProgresso });
  if (!r && acelerar === "gpu") throw new Error("WebGPU indisponível neste navegador");
  let via = "gpu", dispositivo = r?.nome;
  if (!r) {
    via = "cpu"; dispositivo = "CPU (1 núcleo)";
    const lucros = new Float64Array(n), dds = new Float64Array(n), passo = 2000;
    for (let feito = 0; feito < n; feito += passo) {
      const m = Math.min(passo, n - feito), p = simularCPU(ent.q, ent.semente, m, feito);
      lucros.set(p.lucros, feito); dds.set(p.dds, feito); aoProgresso?.(feito + m, n);
    }
    r = { lucros, dds };
  }
  const ms = performance.now() - t0;
  return { ...r, semente: ent.semente, operacoes: ent.operacoes,
    info: { via, dispositivo, simulacoes: n, operacoes: ent.operacoes, ms: Math.round(ms), sims_por_s: Math.round(n / Math.max(ms, 0.1) * 1000) } };
}

onmessage = async (ev) => {
  const m = ev.data;
  // O núcleo WASM carrega em segundo plano. Sem esperar, a evolução (um laço só, sem pausa) começava antes
  // dele e rodava inteira no JS: resultado igual, mas sem o ganho (medido em 27/11). Nunca rejeita.
  await nucleoPronto;
  try {
    if (m.tipo === "serie") {
      if (!series.has(m.nome)) series.set(m.nome, lerCsv(m.csv, m.nome));
      postMessage({ tipo: "serie_ok", nome: m.nome });
    } else if (m.tipo === "evoluir") {
      evoluir(m);
    } else if (m.tipo === "atestar") {
      const t0 = performance.now(), s = serieDe(m.serie);
      const ent = entradaMonteCarlo(s, m.estrategia, m.pedido);
      const mc = await simular(ent, ent.n, m.acelerar);
      const r = atestar(s, m.estrategia, m.pedido, (m.outras || []).map(serieDe), { monteCarlo: mc });
      postMessage({ tipo: "atestado", resultado: r, ms: Math.round(performance.now() - t0), mc: mc.info });
    } else if (m.tipo === "mc_profundo") {
      // Monte Carlo profundo: as mesmas simulações do atestado (0..999) estendidas até n.
      const ent = entradaMonteCarlo(serieDe(m.serie), m.estrategia, m.pedido);
      const n = Math.max(1000, Math.min(100000, Math.floor(m.n) || 10000));
      let ultimo = 0;
      const mc = await simular(ent, n, m.acelerar, (feito, total) => {
        const agora = performance.now(); if (agora - ultimo < 80 && feito < total) return;
        ultimo = agora; postMessage({ tipo: "mc_progresso", feito, total });
      });
      postMessage({ tipo: "mc_profundo", resultado: resumir(mc.lucros, mc.dds), mc: mc.info });
    }
  } catch (e) {
    postMessage({ tipo: "erro", mensagem: e && e.message ? e.message : String(e), ilha: m.ilha });
  }
};
