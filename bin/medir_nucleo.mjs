// Mede o núcleo Rust/WASM contra o motor JS na mesma máquina e confere que o resultado é o mesmo.
// Uso: node bin/medir_nucleo.mjs [SERIE]   (padrão BTCUSDT-4h, a maior série do repositório)
import { readFileSync } from "node:fs";
import { lerCsv } from "../public/motor/dados.js";
import { evoluir } from "../public/motor/gerador.js";
import { atestar } from "../public/motor/robustez.js";
import { backtest } from "../public/motor/backtest.js";
import { usarNucleo, nucleoAtivo } from "../public/motor/nucleo.js";

const nome = process.argv[2] || "BTCUSDT-4h";
const csv = readFileSync(new URL(`../public/dados/${nome}.csv`, import.meta.url), "utf8");
const mediana = (f, k = 3) => { const t = []; for (let i = 0; i < k; i++) { const a = performance.now(); f(); t.push(performance.now() - a); } return t.sort((a, b) => a - b)[k >> 1]; };
if (!nucleoAtivo()) { console.error("núcleo não carregou"); process.exit(1); }
const r = {};
for (const modo of ["js", "nucleo"]) {
  usarNucleo(modo === "nucleo");
  let banco, atestado;
  const ev = mediana(() => { banco = evoluir(lerCsv(csv, nome), { populacao: 120, geracoes: 30, semente: 42 }); });
  const serie = lerCsv(csv, nome), est = banco.banco[0].estrategia;
  backtest(serie, est);
  const bt = mediana(() => { for (let i = 0; i < 2000; i++) backtest(serie, est); }) / 2000;
  const at = mediana(() => { atestado = atestar(serie, est, {}); });
  r[modo] = { ev, bt, at, saida: JSON.stringify({ banco, atestado }), barras: serie.n };
  console.log(`${modo.padEnd(6)} evolução (3.720 backtests) ${ev.toFixed(0)} ms | backtest ${(bt * 1000).toFixed(0)} µs | atestado ${at.toFixed(0)} ms`);
}
usarNucleo(true);
console.log(`${nome}, ${r.js.barras} barras. ganho: evolução ${(r.js.ev / r.nucleo.ev).toFixed(2)}x, backtest ${(r.js.bt / r.nucleo.bt).toFixed(2)}x, atestado ${(r.js.at / r.nucleo.at).toFixed(2)}x`);
if (r.js.saida !== r.nucleo.saida) { console.error("RESULTADO DIFERENTE entre JS e núcleo"); process.exit(1); }
console.log("banco e atestado idênticos nos dois");
