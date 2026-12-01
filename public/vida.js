// Trabalhador da abertura (Web Worker de módulo): roda a evolução DE VERDADE, ilha por ilha,
// sobre uma série real, e conta o destino de cada estratégia avaliada. É o que a arte da página
// inicial desenha: cada pixel é uma destas estratégias, e o caminho dele é a curva de capital
// dela. Nada é inventado para ficar bonito; se o motor mudar, a arte muda junto.
//
// Destino de cada estratégia (o mesmo critério do teste "Fora da amostra" do atestado):
//   0 = morreu dentro da amostra (sem operações suficientes ou sem lucro: aptidão <= 0)
//   1 = passou dentro e morreu fora (lucro <= 0, fator de lucro < 1,1 ou poucas operações)
//   2 = sobreviveu fora da amostra, nos dados que a evolução nunca viu
import { lerCsv } from "./motor/dados.js";
import { PADRAO, evoluirIlha, fecharBanco, hash } from "./motor/gerador.js";
import { backtest } from "./motor/backtest.js";
import { chave, descrever } from "./motor/estrategia.js";
import { atestar } from "./motor/robustez.js";

let serie = null, pedido = null, P = 128, corte = 0, minimoFora = 6;
const ilhas = [];

// Curva de capital reduzida a P pontos, em % acumulado (notional fixo, como o motor mede).
function curvaReduzida(eq) {
  const r = new Float32Array(P), n = eq.length;
  if (!n) return r;
  for (let i = 0; i < P; i++) r[i] = eq[Math.min(n - 1, Math.round((i / (P - 1)) * (n - 1)))];
  return r;
}

function preco(n = 240) {
  const c = serie.fechamento, r = new Float32Array(n);
  for (let i = 0; i < n; i++) r[i] = Math.log(c[Math.min(serie.n - 1, Math.round((i / (n - 1)) * (serie.n - 1)))]);
  return r;
}

function rodarIlha(i) {
  const custos = { custo_pct: pedido.custo_pct, slippage_pct: pedido.slippage_pct };
  let geracao = 0, destinos = [], geracoes = [], curvas = [], ids = [], t = performance.now();
  const t0 = performance.now();
  let contadas = 0;
  const despejar = (forcar) => {
    if (!destinos.length || (!forcar && performance.now() - t < 80)) return;
    t = performance.now();
    const d = Uint8Array.from(destinos), g = Uint16Array.from(geracoes), c = new Float32Array(curvas.length * P);
    curvas.forEach((x, k) => c.set(x, k * P));
    postMessage({ tipo: "lote", ilha: i, destinos: d, geracoes: g, curvas: c, ids, contadas, ms: performance.now() - t0 }, [d.buffer, g.buffer, c.buffer]);
    destinos = []; geracoes = []; curvas = []; ids = [];
  };
  const r = evoluirIlha(serie, pedido, (p) => { geracao = p.geracao; despejar(false); }, i, (v) => {
    contadas++;
    let destino = 0, curva;
    if (!v.is) curva = new Float32Array(P); // regra inválida: nasce e morre no mesmo instante
    else {
      curva = curvaReduzida(backtest(serie, v.est, custos).equity);
      if (v.fit > 0) {
        const m = backtest(serie, v.est, { ini: corte, fim: serie.n, ...custos }).metricas;
        destino = m.lucro_pct > 0 && m.fator_lucro >= 1.1 && m.operacoes >= minimoFora ? 2 : 1;
      }
    }
    destinos.push(destino); geracoes.push(geracao); curvas.push(curva); ids.push(destino === 2 ? hash(chave(v.est)) : "");
    despejar(false);
  });
  despejar(true);
  ilhas[i] = r;
  postMessage({ tipo: "ilha", ilha: i, avaliadas: r.avaliadas, ms: performance.now() - t0 });
}

function fechar() {
  const r = fecharBanco(serie, ilhas, pedido);
  const banco = r.banco.map((b) => ({ id: b.id, estrategia: b.estrategia, regra: descrever(b.estrategia), aptidao: b.aptidao, dentro: b.dentro, fora: b.fora }));
  postMessage({ tipo: "banco", banco, avaliadas: r.avaliadas, corte_data: r.corte_data });
  // O atestado da melhor do banco que sobreviveu fora (se nenhuma sobreviveu, da primeira).
  const alvo = r.banco.find((b) => b.fora.lucro_pct > 0 && b.fora.fator_lucro >= 1.1) || r.banco[0];
  if (!alvo) return postMessage({ tipo: "atestado", resultado: null });
  const t0 = performance.now();
  const a = atestar(serie, alvo.estrategia, pedido, []);
  postMessage({ tipo: "atestado", resultado: a, id: alvo.id, regra: descrever(alvo.estrategia), estrategia: alvo.estrategia, ms: performance.now() - t0 });
}

onmessage = ({ data: m }) => {
  try {
    if (m.tipo === "comecar") {
      P = m.pontos || 128;
      serie = lerCsv(m.csv, m.nome);
      pedido = { ...PADRAO, ...m.pedido };
      corte = Math.floor(serie.n * pedido.fracao_is);
      minimoFora = Math.max(5, Math.round(pedido.min_operacoes * (1 - pedido.fracao_is) / pedido.fracao_is / 2));
      const pr = preco();
      postMessage({ tipo: "serie", nome: m.nome, n: serie.n, corte, fracao: pedido.fracao_is, minimoFora, preco: pr,
        de: serie.tempo[0], ate: serie.tempo[serie.n - 1], corteTempo: serie.tempo[corte] }, [pr.buffer]);
    } else if (m.tipo === "ilha") {
      rodarIlha(m.ilha);
      if (ilhas.filter(Boolean).length === pedido.ilhas) fechar();
    }
  } catch (e) {
    postMessage({ tipo: "erro", mensagem: e && e.message ? e.message : String(e) });
  }
};
