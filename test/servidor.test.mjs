import { test, after } from "node:test";
import assert from "node:assert/strict";
import { criarServidor } from "../src/servidor.mjs";
import { Pool } from "../src/fila.js";
import { chaveApi, criarSessao, lerSessao, lerChaveApi } from "../src/sessao.js";

const env = { SESSAO_SEGREDO: "segredo-de-teste" };
const srv = criarServidor(env, new Pool(2)).listen(0);
const base = `http://127.0.0.1:${srv.address().port}`;
after(() => srv.close());

const post = (p, corpo, h = {}) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(corpo) });
const esperarTarefa = async (id, h = {}) => { for (;;) { const t = await (await fetch(`${base}/api/tarefas/${id}`, { headers: h })).json(); if (t.estado === "pronta" || t.estado === "erro") return t; await new Promise((r) => setTimeout(r, 100)); } };
const EST = { versao: 1, direcao: "ambas", entrada: [{ op: "cruza_acima", a: { ind: "ema", p: [12] }, b: { ind: "sma", p: [50] } }], saida: { atr_p: 14, stop_atr: 2, alvo_atr: 4 } };

test("evolucao_no_servidor_da_o_mesmo_banco_que_o_motor_direto_com_a_mesma_semente", async () => {
  const pedido = { populacao: 20, geracoes: 3, ilhas: 2, semente: 7 };
  const { tarefa } = await (await post("/api/evoluir", { serie: "BTCUSDT-1d", pedido })).json();
  const t = await esperarTarefa(tarefa);
  assert.equal(t.estado, "pronta", t.erro);
  const { executar } = await import("../src/thread.mjs");
  const ped = { ...pedido, custo_pct: 0.1, slippage_pct: 0.02 };
  const ilhas = [0, 1].map((i) => executar({ tipo: "ilha", serie: "BTCUSDT-1d", pedido: ped, ilha: i }));
  const direto = executar({ tipo: "fechar", serie: "BTCUSDT-1d", pedido: ped, ilhas });
  assert.deepEqual(t.resultado.banco.map((b) => b.id), direto.banco.map((b) => b.id));
  assert.ok(t.resultado.banco.length > 0);
});

test("anonimo_nao_passa_do_teto_de_backtests_e_recebe_403_explicando", async () => {
  const r = await post("/api/evoluir", { serie: "BTCUSDT-4h", pedido: { populacao: 2000, geracoes: 100 } });
  assert.equal(r.status, 403);
  assert.match((await r.json()).erro, /navegador/);
});

test("logado_com_chave_de_api_tem_teto_maior", async () => {
  const h = { authorization: `Bearer ${chaveApi(env.SESSAO_SEGREDO, "a@b.c")}` };
  const eu = await (await fetch(`${base}/api/eu`, { headers: h })).json();
  assert.equal(eu.logado, true);
  assert.ok(eu.limites.avaliacoes_max > 12000);
  const r = await post("/api/evoluir", { serie: "BTCUSDT-1d", pedido: { populacao: 200, geracoes: 99, ilhas: 1 } }, h);
  assert.equal(r.status, 200);
});

test("chave_ou_sessao_adulterada_vira_anonimo", () => {
  const k = chaveApi("s", "a@b.c");
  assert.equal(lerChaveApi("s", k), "a@b.c");
  assert.equal(lerChaveApi("s", k.slice(0, -2) + "xx"), null);
  assert.equal(lerChaveApi("outro", k), null);
  const s = criarSessao("s", "a@b.c", 0);
  assert.equal(lerSessao("s", s, 1000), "a@b.c");
  assert.equal(lerSessao("s", s, 31 * 864e5), null); // expirada
});

test("serie_desconhecida_e_estrategia_invalida_dao_400_sem_derrubar_nada", async () => {
  assert.equal((await post("/api/evoluir", { serie: "../../etc/passwd" })).status, 400);
  assert.equal((await post("/api/backtest", { serie: "BTCUSDT-1d", estrategia: { versao: 1, direcao: "x" } })).status, 400);
  assert.equal((await fetch(`${base}/..%2f..%2fsrc/servidor.mjs`)).status, 404);
});

test("mcp_lista_ferramentas_e_faz_backtest_pelo_mesmo_caminho_da_api", async () => {
  const lista = await (await post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" })).json();
  const nomes = lista.result.tools.map((t) => t.name);
  for (const n of ["alfa_series", "alfa_evoluir", "alfa_atestar", "alfa_backtest", "alfa_tarefa", "alfa_exportar"]) assert.ok(nomes.includes(n), n);
  const r = await (await post("/mcp", { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "alfa_backtest", arguments: { serie: "BTCUSDT-1d", estrategia: EST } } })).json();
  const viaMcp = JSON.parse(r.result.content[0].text);
  const viaApi = await (await post("/api/backtest", { serie: "BTCUSDT-1d", estrategia: EST })).json();
  assert.deepEqual(viaMcp.metricas, viaApi.metricas);
  assert.ok(viaApi.metricas.operacoes > 10);
});

test("mcp_atestar_espera_e_devolve_nota", async () => {
  const r = await (await post("/mcp", { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "alfa_atestar", arguments: { serie: "BTCUSDT-1d", estrategia: EST, esperar_segundos: 60 } } })).json();
  const t = JSON.parse(r.result.content[0].text);
  assert.equal(t.estado, "pronta", t.erro);
  assert.match(t.resultado.nota, /^[A-E]$/);
  assert.ok(t.resultado.testes.length >= 6);
});

test("pagina_e_dados_sao_servidos_com_cabecalhos_de_seguranca", async () => {
  const r = await fetch(`${base}/dados/indice.json`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.match(r.headers.get("content-security-policy"), /frame-ancestors 'none'/);
});

test("nucleo_wasm_e_servido_com_o_tipo_certo_e_a_csp_deixa_o_navegador_compilar", async () => {
  // Sem 'wasm-unsafe-eval' o navegador recusa o núcleo em silêncio e o motor fica no JS, mais lento.
  const r = await fetch(`${base}/motor/nucleo.wasm`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "application/wasm");
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer()).slice(0, 4)], [0, 0x61, 0x73, 0x6d]);
  const csp = (await fetch(`${base}/`)).headers.get("content-security-policy");
  assert.match(csp, /script-src 'self' 'wasm-unsafe-eval';/);
  assert.doesNotMatch(csp, /'unsafe-eval'|script-src[^;]*\*/);
});

test("login_desligado_por_configuracao_some_mesmo_com_credenciais", async () => {
  const { configurado, disponiveis } = await import("../src/oauth.js");
  const cred = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s", GITHUB_CLIENT_ID: "g", GITHUB_CLIENT_SECRET: "t", SESSAO_SEGREDO: "x" };
  assert.deepEqual(disponiveis(cred), ["google", "github"]);
  assert.equal(configurado({ ...cred, LOGIN_GOOGLE: "desligado" }, "google"), false);
  assert.deepEqual(disponiveis({ ...cred, LOGIN_GITHUB: "desligado" }), ["google"]);
  assert.equal(configurado({ GOOGLE_CLIENT_ID: "id", SESSAO_SEGREDO: "x" }, "google"), false);
});

// Provedor falso: responde como o Google/GitHub responderiam, sem rede.
const falso = (rotas) => async (url) => { const r = rotas[url]; return { ok: Boolean(r), json: async () => r }; };
const CRED = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s", GITHUB_CLIENT_ID: "g", GITHUB_CLIENT_SECRET: "t", SESSAO_SEGREDO: "x" };

test("github_so_aceita_o_email_primario_verificado", async () => {
  const { identidade, PROVEDORES: P } = await import("../src/oauth.js");
  const base = { [P.github.token]: { access_token: "tk" } };
  const ok = falso({ ...base, [P.github.emails]: [{ email: "publico@x.com", primary: false, verified: true }, { email: "Dono@X.com", primary: true, verified: true }] });
  assert.equal(await identidade(CRED, "https://a", "github", "c", "v", ok), "dono@x.com");
  const naoVerificado = falso({ ...base, [P.github.emails]: [{ email: "dono@x.com", primary: true, verified: false }] });
  await assert.rejects(identidade(CRED, "https://a", "github", "c", "v", naoVerificado), /verificado/);
});

test("google_com_email_nao_verificado_e_recusado", async () => {
  const { identidade, PROVEDORES: P } = await import("../src/oauth.js");
  const f = falso({ [P.google.token]: { access_token: "tk" }, [P.google.usuario]: { email: "a@b.c", email_verified: false } });
  await assert.rejects(identidade(CRED, "https://a", "google", "c", "v", f), /não verificado/);
});

test("retorno_do_login_exige_o_estado_e_o_provedor_da_aba_que_pediu", async () => {
  const visto = [];
  const s = criarServidor({ ...CRED, BASE_URL: "https://alfa.teste" }, new Pool(1), async (_e, _b, prov) => { visto.push(prov); return "pessoa@x.com"; }).listen(0);
  const b = `http://127.0.0.1:${s.address().port}`;
  try {
    const ida = await fetch(`${b}/entrar/github`, { redirect: "manual" });
    assert.equal(ida.status, 302);
    const destino = new URL(ida.headers.get("location"));
    assert.equal(destino.host, "github.com");
    assert.equal(destino.searchParams.get("redirect_uri"), "https://alfa.teste/entrar/github/retorno");
    assert.equal(destino.searchParams.get("code_challenge_method"), "S256");
    const cookie = ida.headers.get("set-cookie").split(";")[0];
    const estado = destino.searchParams.get("state");
    // estado de outra aba: recusa sem chamar o provedor
    assert.equal((await fetch(`${b}/entrar/github/retorno?state=outro&code=c`, { headers: { cookie }, redirect: "manual" })).status, 400);
    // cookie do github apresentado no retorno do google: recusa
    assert.equal((await fetch(`${b}/entrar/google/retorno?state=${estado}&code=c`, { headers: { cookie }, redirect: "manual" })).status, 400);
    assert.deepEqual(visto, []);
    const ok = await fetch(`${b}/entrar/github/retorno?state=${estado}&code=c`, { headers: { cookie }, redirect: "manual" });
    assert.equal(ok.status, 302);
    const sessao = ok.headers.get("set-cookie").match(/alfa_sessao=[^;]+/)[0];
    const eu = await (await fetch(`${b}/api/eu`, { headers: { cookie: sessao } })).json();
    assert.equal(eu.email, "pessoa@x.com");
    assert.deepEqual(eu.login_provedores, ["google", "github"]);
    assert.match(eu.chave_api, /^aa_/);
  } finally { s.close(); }
});

test("login_google_auto_so_aparece_quando_o_google_aceita_o_retorno", async () => {
  const { configurado, provarRetorno, esquecerProvas } = await import("../src/oauth.js");
  const env = { ...CRED, LOGIN_GOOGLE: "auto" };
  const resp = (loc) => async () => ({ status: 302, headers: { get: () => loc } });
  esquecerProvas();
  assert.equal(configurado(env, "google"), false); // sem prova ainda: sem botão
  assert.equal(await provarRetorno(env, "https://alfa.teste", "google", resp("https://accounts.google.com/signin/oauth/error?authError=x")), false);
  assert.equal(configurado(env, "google"), false);
  esquecerProvas();
  assert.equal(await provarRetorno(env, "https://alfa.teste", "google", resp("https://accounts.google.com/v3/signin/identifier?x")), true);
  assert.equal(configurado(env, "google"), true);
  esquecerProvas();
  assert.equal(await provarRetorno(env, "https://alfa.teste", "google", async () => { throw new Error("sem rede"); }), false);
  esquecerProvas();
});

test("robots_e_sitemap_existem_para_o_indice_de_agentes_achar_o_alfa", async () => {
  // Sem os dois, o Search for Agents do genesisinnovation.io não achava o Alfa (medido 27/11: 404 nos dois).
  const robots = await fetch(`${base}/robots.txt`);
  assert.equal(robots.status, 200);
  assert.match(await robots.text(), /^Sitemap: https:\/\/alfa\.genesisinnovation\.io\/sitemap\.xml$/m);
  const sm = await fetch(`${base}/sitemap.xml`);
  assert.equal(sm.status, 200);
  assert.match(sm.headers.get("content-type"), /xml/);
  assert.match(await sm.text(), /<loc>https:\/\/alfa\.genesisinnovation\.io\/<\/loc>/);
});
