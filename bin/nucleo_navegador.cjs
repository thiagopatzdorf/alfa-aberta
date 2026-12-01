// Prova do núcleo Rust/WASM no navegador de verdade: sobe o servidor (com a CSP dele), abre o laboratório
// num Chromium e roda uma ilha da evolução no MESMO trabalhador que a página usa, duas vezes:
//   1. com o núcleo;  2. com o nucleo.wasm bloqueado (navegador sem WebAssembly, CSP antiga, arquivo fora).
// Exige que os dois bancos sejam iguais ao do motor JS no Node e imprime o tempo de cada um.
// Uso: node bin/nucleo_navegador.cjs [serie]   (requer playwright)
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const PORTA = 8832, SERIE = process.argv[2] || "BTCUSDT-4h";
const PEDIDO = { populacao: 120, geracoes: 30, semente: 42 };
const motor = (f) => import(path.join(__dirname, "../public/motor", f));

(async () => {
  const { lerCsv } = await motor("dados.js"), { evoluirIlha } = await motor("gerador.js"), { usarNucleo } = await motor("nucleo.js");
  usarNucleo(false);
  const ref = JSON.stringify(evoluirIlha(lerCsv(readFileSync(path.join(__dirname, `../public/dados/${SERIE}.csv`), "utf8"), SERIE), PEDIDO, () => {}, 0));
  const srv = spawn(process.execPath, [path.join(__dirname, "../src/servidor.mjs"), String(PORTA)], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 800));
  const nav = await chromium.launch();
  let falhou = false;
  try {
    for (const modo of ["com o núcleo", "wasm bloqueado (reserva em JS)"]) {
      const p = await nav.newPage(), erros = [];
      p.on("pageerror", (e) => erros.push(String(e)));
      if (modo.startsWith("wasm")) await p.route("**/nucleo.wasm", (r) => r.abort());
      await p.goto(`http://localhost:${PORTA}/app.html`);
      const r = await p.evaluate(async ({ serie, pedido }) => {
        const csv = await (await fetch(`/dados/${serie}.csv`)).text();
        const w = new Worker("/trabalhador.js", { type: "module" });
        const esperar = (tipo) => new Promise((ok, falha) => { const h = (e) => { if (e.data.tipo === tipo) { w.removeEventListener("message", h); ok(e.data); } else if (e.data.tipo === "erro") falha(new Error(e.data.mensagem)); }; w.addEventListener("message", h); });
        w.postMessage({ tipo: "serie", nome: serie, csv }); await esperar("serie_ok");
        const t = performance.now(); w.postMessage({ tipo: "evoluir", serie, pedido, ilha: 0 });
        const m = await esperar("ilha");
        return { ms: Math.round(performance.now() - t), json: JSON.stringify(m.resultado) };
      }, { serie: SERIE, pedido: PEDIDO });
      const ok = r.json === ref && !erros.length;
      falhou ||= !ok;
      console.log(`${modo}: ${r.ms} ms, banco ${ok ? "igual ao do motor JS" : "DIFERENTE"}${erros.length ? "; erros: " + erros.join(" | ") : ""}`);
      await p.close();
    }
  } finally { await nav.close(); srv.kill(); }
  process.exit(falhou ? 1 : 0);
})();
