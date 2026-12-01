// Carimbo do núcleo: o sha256 da fonte Rust e o do binário montado dela. O CI não tem Rust; o que ele
// confere (test/nucleo.test.mjs) é que ninguém mudou a fonte sem montar de novo, nem trocou o binário à mão.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const raiz = new URL("../", import.meta.url);
const FONTES = ["nucleo/Cargo.toml", "nucleo/Cargo.lock", "nucleo/src/lib.rs"];
const sha = (dados) => createHash("sha256").update(dados).digest("hex");

export function carimboAtual() {
  const h = createHash("sha256");
  for (const f of FONTES) h.update(f + "\0").update(readFileSync(new URL(f, raiz))).update("\0");
  return { fonte: h.digest("hex"), wasm: sha(readFileSync(new URL("public/motor/nucleo.wasm", raiz))) };
}
export const carimboGravado = () => JSON.parse(readFileSync(new URL("nucleo/carimbo.json", raiz), "utf8"));

if (process.argv.includes("--gravar")) writeFileSync(new URL("nucleo/carimbo.json", raiz), JSON.stringify(carimboAtual(), null, 2) + "\n");
