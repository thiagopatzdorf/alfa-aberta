// Tira do motor os números que o vídeo mostra. Nenhum número do vídeo é digitado à mão:
// o roteiro lê numeros.json, e este script o refaz (mesma semente = mesmos números).
// Uso: node video/numeros.mjs            (escreve video/numeros.json)
import { readFileSync, writeFileSync } from "node:fs";
import { lerCsv } from "../public/motor/dados.js";
import { evoluirIlha, fecharBanco, PADRAO } from "../public/motor/gerador.js";
import { backtest } from "../public/motor/backtest.js";
import { atestar } from "../public/motor/robustez.js";
import { chave } from "../public/motor/estrategia.js";

const dado = (n) => lerCsv(readFileSync(new URL(`../public/dados/${n}.csv`, import.meta.url), "utf8"), n);
const indice = JSON.parse(readFileSync(new URL("../public/dados/indice.json", import.meta.url), "utf8"));
const SERIE = "BTCUSDT-4h";
const serie = dado(SERIE);
const meta = indice[SERIE];
// O mesmo pedido que o site manda por padrão: semente 42, custos sugeridos da série.
const pedido = { ...PADRAO, semente: 42, custo_pct: meta.custo_pct, slippage_pct: meta.slippage_pct };
const outras = Object.keys(indice).filter((k) => k !== SERIE && indice[k].mercado === meta.mercado).sort();

// Cada estratégia avaliada passa por aqui (o mesmo gancho que alimenta a nuvem ao vivo da tela).
const avaliadas = [];
const ilha = evoluirIlha(serie, pedido, () => {}, 0, (r) => avaliadas.push(r));
const banco = fecharBanco(serie, [ilha], pedido);
const corte = banco.corte;

// "Lucraram dentro": aptidão positiva (lucro e mínimo de operações nos 70% iniciais).
// Dessas, quantas lucraram também nos 30% que a evolução nunca viu.
const dentro = avaliadas.filter((x) => x.fit > 0);
const custos = { custo_pct: pedido.custo_pct, slippage_pct: pedido.slippage_pct };
let fora = 0;
// Uma linha por estratégia, na ordem em que nasceu: aptidão dentro da amostra e lucro fora
// (null para quem nem lucrou dentro). É isso que cada pixel do vídeo desenha.
const cada = [];
for (const x of avaliadas) {
  let lf = null;
  if (x.fit > 0) {
    lf = backtest(serie, x.est, { ini: corte, fim: serie.n, ...custos }).metricas.lucro_pct;
    if (lf > 0) fora++;
  }
  cada.push([Math.round(Math.max(-2, x.fit) * 1000) / 1000, lf]);
}
const melhor = banco.banco[0];
const at = atestar(serie, melhor.estrategia, { semente: 42, ...custos }, outras.map(dado));

const saida = {
  serie: SERIE, semente: 42, barras: serie.n, de: meta.de, ate: meta.ate, corte_data: banco.corte_data,
  populacao: pedido.populacao, geracoes: pedido.geracoes,
  avaliadas: ilha.avaliadas,
  lucraram_dentro: dentro.length,
  lucraram_fora: fora,
  banco: banco.banco.length,
  banco_lucraram_fora: banco.banco.filter((b) => b.fora.lucro_pct > 0).length,
  melhor: { id: melhor.id, indice: avaliadas.findIndex((x) => chave(x.est) === chave(melhor.estrategia)), fora_lucro_pct: melhor.fora.lucro_pct, fora_operacoes: melhor.fora.operacoes },
  atestado: { id: at.id, nota: at.nota, aprovados: at.aprovados, total: at.total, outras,
    testes: at.testes.map((t) => ({ nome: t.nome, passou: t.passou })) },
  // O preço de verdade ao fundo da cena: 400 pontos do log do fechamento (0 a 1), e onde fica o corte.
  grafico: (() => {
    const n = 400, out = [];
    const lg = Array.from(serie.fechamento, Math.log), lo = Math.min(...lg), hi = Math.max(...lg);
    for (let j = 0; j < n; j++) out.push(Math.round(((lg[Math.floor((j * (serie.n - 1)) / (n - 1))] - lo) / (hi - lo)) * 1000) / 1000);
    return out;
  })(),
  corte_frac: Math.round((corte / serie.n) * 1000) / 1000,
  estrategias: cada,
};
writeFileSync(new URL("./numeros.json", import.meta.url), JSON.stringify(saida, null, 1) + "\n");
const { estrategias, grafico, ...resumo } = saida;
console.log(JSON.stringify(resumo));
