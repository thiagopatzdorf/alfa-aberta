// Conta: quem está logado no servidor (GET /api/eu), os botões de login e o painel com a chave
// de API. As duas páginas (abertura e laboratório) usam este módulo, para o login ser um só.
// Os botões seguem as marcas oficiais: Google (diretrizes de "Sign in with Google": "G" de quatro
// cores, variantes clara e escura, Roboto Medium) e GitHub (Invertocat). Provedor que o servidor
// não lista em login_provedores não aparece: botão que dá erro é pior que nenhum.
import { h, copiar } from "./util.js";

const G = `<svg class="marca-g" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
const GH = `<svg class="marca-gh" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 1C5.923 1 1 5.923 1 12c0 4.867 3.149 8.979 7.521 10.436.55.096.756-.233.756-.522 0-.262-.013-1.128-.013-2.049-2.764.509-3.479-.674-3.699-1.292-.124-.317-.66-1.293-1.127-1.554-.385-.207-.936-.715-.014-.729.866-.014 1.485.797 1.691 1.128.99 1.663 2.571 1.196 3.204.907.096-.715.385-1.196.701-1.471-2.448-.275-5.005-1.224-5.005-5.432 0-1.196.426-2.186 1.128-2.956-.111-.275-.496-1.402.11-2.915 0 0 .921-.288 3.024 1.128a10.193 10.193 0 0 1 2.75-.371c.936 0 1.871.123 2.75.371 2.104-1.43 3.025-1.128 3.025-1.128.605 1.513.221 2.64.111 2.915.701.77 1.127 1.747 1.127 2.956 0 4.222-2.571 5.157-5.019 5.432.399.344.743 1.004.743 2.035 0 1.471-.014 2.654-.014 3.025 0 .289.206.632.756.522C19.851 20.979 23 16.854 23 12c0-6.077-4.922-11-11-11Z"/></svg>`;
export const MARCAS = { google: G, github: GH };
const ROTULO = { google: "Continuar com o Google", github: "Continuar com o GitHub" };

let pedidoEu = null;
// Uma ida ao servidor por página. Falha (servidor fora, página aberta como arquivo) vira null.
export function carregarEu(forcar = false) {
  if (!pedidoEu || forcar) {
    pedidoEu = fetch("/api/eu", { credentials: "same-origin", headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  }
  return pedidoEu;
}

// O contrato novo traz login_provedores; o antigo só login_disponivel (era só Google).
export function provedores(eu) {
  if (!eu) return [];
  if (Array.isArray(eu.login_provedores)) return eu.login_provedores.filter((p) => p in ROTULO);
  return eu.login_disponivel ? ["google"] : [];
}

// variante: "escuro" | "claro" (as duas do guia do Google; o GitHub acompanha a mesma).
export function botoesLogin(eu, variante = "escuro", voltar = "") {
  const lista = provedores(eu);
  if (!lista.length) return null;
  return h("div.login-botoes", {}, lista.map((p) => h(`a.botao-login.${p}.${variante}`, {
    href: `/entrar/${p}${voltar ? `?voltar=${encodeURIComponent(voltar)}` : ""}`, html: `${MARCAS[p]}<span>${ROTULO[p]}</span>` })));
}

const fmt = (n) => Number(n).toLocaleString("pt-BR");
function limitesTexto(l) {
  if (!l) return "";
  return `até ${fmt(l.avaliacoes_max)} backtests por tarefa · ${l.simultaneas} ${l.simultaneas > 1 ? "tarefas simultâneas" : "tarefa por vez"} · até ${l.ilhas_max} ilhas`;
}

// Painel com e-mail, chave de API (copiar sem mostrar) e sair.
export function painelChave(eu) {
  const caixa = h("div.conta-painel-corpo");
  caixa.append(h("p.conta-quem", {}, h("span", {}, "Conectado como"), h("b", { texto: eu.email || "você" })));
  if (eu.chave_api) {
    const k = String(eu.chave_api);
    const b = h("button.mini", { type: "button", onclick: () => copiar(k, b) }, "Copiar");
    caixa.append(h("div.conta-chave", {}, h("span", {}, "Chave de API"), h("code", {}, "•".repeat(10) + k.slice(-4)), b),
      h("p.conta-nota", {}, "Mande no cabeçalho ", h("code", {}, "Authorization: Bearer …"), " da API e do MCP."));
  }
  const lim = limitesTexto(eu.limites);
  if (lim) caixa.append(h("p.conta-nota", {}, `No servidor: ${lim}. No navegador não há limite.`));
  caixa.append(h("a.conta-sair", { href: "/sair" }, "Sair"));
  return caixa;
}

// Área da conta no topo: "Entrar" abre os botões; logado, o e-mail abre o painel com a chave.
export async function montarConta(raiz, { variante = () => "escuro", abrir = false } = {}) {
  if (!raiz) return null;
  const eu = await carregarEu();
  raiz.replaceChildren();
  if (!eu) return null;
  const lista = provedores(eu);
  if (!eu.logado && !lista.length) return eu; // servidor sem login configurado: nada a oferecer
  const id = "conta-painel-" + Math.random().toString(36).slice(2, 7);
  const painel = h("div.conta-painel", { id, role: "dialog", "aria-label": eu.logado ? "Sua conta" : "Entrar", hidden: true });
  const gatilho = h("button.conta-gatilho" + (eu.logado ? ".logado" : ""), { type: "button", "aria-expanded": "false", "aria-controls": id },
    eu.logado ? h("span.conta-email", { texto: eu.email || "conectado" }) : "Entrar");
  const pintar = () => {
    painel.replaceChildren(eu.logado ? painelChave(eu)
      : h("div.conta-painel-corpo", {}, h("p.conta-titulo", {}, "Entrar no Alfa Aberta"),
        h("p.conta-nota", {}, "Login só dá mais limite no servidor e a chave de API. No seu navegador tudo funciona sem conta."),
        botoesLogin(eu, variante())));
  };
  const fechar = () => { painel.hidden = true; gatilho.setAttribute("aria-expanded", "false"); };
  const alternar = () => { const abrirAgora = painel.hidden; if (abrirAgora) pintar(); painel.hidden = !abrirAgora; gatilho.setAttribute("aria-expanded", String(abrirAgora)); };
  gatilho.addEventListener("click", alternar);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !painel.hidden) { fechar(); gatilho.focus(); } });
  document.addEventListener("click", (e) => { if (!painel.hidden && !raiz.contains(e.target)) fechar(); });
  raiz.append(gatilho, painel);
  if (abrir) alternar();
  return eu;
}
