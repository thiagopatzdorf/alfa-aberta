// Prova com WebGPU de verdade: sobe o servidor, abre o laboratório num Chromium com WebGPU
// (SwiftShader, sem placa de vídeo) e roda, no MESMO trabalhador que a página usa:
//   1. o atestado na GPU e na CPU, e exige o resultado idêntico (JSON igual);
//   2. o Monte Carlo profundo (100 mil) na GPU e na CPU, e exige os mesmos percentis;
// e imprime as simulações por segundo de cada caminho.
// Uso: node bin/gpu_paridade.cjs [serie] [n_profundo]   (requer playwright)
// Numa máquina com placa de vídeo, ALFA_GPU_FLAGS="--enable-unsafe-webgpu" usa a placa.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const path = require("node:path");

const PORTA = 8831;
const SERIE = process.argv[2] || "BTCUSDT-4h";
const N = Number(process.argv[3] || 100000);
const FLAGS = (process.env.ALFA_GPU_FLAGS || "--enable-unsafe-webgpu --enable-features=Vulkan,WebGPU --use-angle=swiftshader --use-webgpu-adapter=swiftshader").split(" ");
const EST = { versao: 1, direcao: "ambas", entrada: [{ op: "cruza_acima", a: { ind: "ema", p: [9] }, b: { ind: "ema", p: [30] } }], saida: { atr_p: 14, stop_atr: 2, alvo_atr: 3 } };

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, "../src/servidor.mjs"), String(PORTA)], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 800));
  const nav = await chromium.launch({ args: FLAGS });
  let falhou = false;
  try {
    const p = await nav.newPage();
    await p.goto(`http://localhost:${PORTA}/app.html`);
    const r = await p.evaluate(async ({ serie, est, n }) => {
      const csv = await (await fetch(`/dados/${serie}.csv`)).text();
      const rodar = (msg) => new Promise((ok, falha) => {
        const w = new Worker("/trabalhador.js", { type: "module" });
        w.onmessage = ({ data: m }) => {
          if (m.tipo === "atestado" || m.tipo === "mc_profundo") { w.terminate(); ok(m); }
          else if (m.tipo === "erro") { w.terminate(); falha(new Error(m.mensagem)); }
        };
        w.postMessage({ tipo: "serie", nome: serie, csv }); w.postMessage(msg);
      });
      const adaptador = await navigator.gpu?.requestAdapter();
      const pedido = { custo_pct: 0.1, semente: 42 };
      const aGpu = await rodar({ tipo: "atestar", serie, estrategia: est, pedido, acelerar: "gpu" });
      const aCpu = await rodar({ tipo: "atestar", serie, estrategia: est, pedido, acelerar: "cpu" });
      const pGpu = await rodar({ tipo: "mc_profundo", serie, estrategia: est, pedido, n, acelerar: "gpu" });
      const pCpu = await rodar({ tipo: "mc_profundo", serie, estrategia: est, pedido, n, acelerar: "cpu" });
      return { adaptador: adaptador ? (adaptador.info?.vendor + " " + adaptador.info?.architecture) : null,
        atestadoIgual: JSON.stringify(aGpu.resultado) === JSON.stringify(aCpu.resultado),
        mc: aGpu.resultado.testes.find((t) => t.nome === "monte_carlo_operacoes").numeros, nota: aGpu.resultado.nota,
        atestado: { gpu: aGpu.mc, cpu: aCpu.mc },
        profundoIgual: JSON.stringify(pGpu.resultado) === JSON.stringify(pCpu.resultado), profundo: pGpu.resultado,
        prof: { gpu: pGpu.mc, cpu: pCpu.mc } };
    }, { serie: SERIE, est: EST, n: N });
    console.log(JSON.stringify(r, null, 2));
    falhou = !r.adaptador || !r.atestadoIgual || !r.profundoIgual || r.atestado.gpu.via !== "gpu" || r.prof.gpu.via !== "gpu";
    console.log(falhou ? "FALHOU: GPU indisponível ou resultado diferente" : "OK: GPU e CPU deram o mesmo atestado e o mesmo Monte Carlo profundo");
  } finally { await nav.close(); srv.kill(); }
  process.exit(falhou ? 1 : 0);
})();
