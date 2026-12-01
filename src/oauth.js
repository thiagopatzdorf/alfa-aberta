// Login com Google e GitHub (OAuth 2.0, código + PKCE), sem biblioteca. Os dois provedores são a
// mesma regra com endereços diferentes (tabela abaixo). Só vale e-mail VERIFICADO pelo provedor:
// conta com e-mail não verificado é recusada (senão qualquer um entraria com o e-mail de outra pessoa).
// O botão de um provedor só aparece se <PROV>_CLIENT_ID/_SECRET existem e LOGIN_<PROV> != "desligado".
import { createHash, randomBytes } from "node:crypto";

export const PROVEDORES = {
  google: { auth: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token",
    usuario: "https://openidconnect.googleapis.com/v1/userinfo", escopo: "openid email", extra: { prompt: "select_account" } },
  github: { auth: "https://github.com/login/oauth/authorize", token: "https://github.com/login/oauth/access_token",
    usuario: "https://api.github.com/user", emails: "https://api.github.com/user/emails", escopo: "read:user user:email", extra: {} },
};

const chave = (prov) => prov.toUpperCase();

// LOGIN_GOOGLE=auto: o botão só aparece depois que o Google ACEITA o endereço de retorno. A prova é a mesma do
// google-oauth-uri.py da casa (medida em 23/10 e 07/11): cadastrado -> 302 para /signin/; não cadastrado ->
// 302 para /signin/oauth/error. O resultado fica em cache por 1 h; sem rede, conta como não aceito.
const PROVA = new Map(); // prov -> { aceito, ate }
export async function provarRetorno(env, base, prov = "google", f = fetch, agora = Date.now()) {
  const c = PROVA.get(prov);
  if (c && c.ate > agora) return c.aceito;
  let aceito = false;
  try {
    const q = new URLSearchParams({ client_id: env[`${chave(prov)}_CLIENT_ID`] || "", redirect_uri: retorno(base, prov), response_type: "code", scope: "openid email", state: "prova" });
    const r = await f(`${PROVEDORES.google.auth}?${q}`, { redirect: "manual", headers: { "user-agent": "alfa-aberta (prova do redirect_uri)" } });
    const loc = r.headers.get("location") || "";
    aceito = r.status >= 300 && r.status < 400 && loc.includes("/signin/") && !loc.includes("/signin/oauth/error");
  } catch { aceito = false; }
  PROVA.set(prov, { aceito, ate: agora + (aceito ? 6 * 3600e3 : 3600e3) });
  return aceito;
}
export const esquecerProvas = () => PROVA.clear();
// LOGIN_<PROV>=desligado esconde o botão mesmo com as credenciais no pod: o provedor recusa
// (redirect_uri_mismatch) enquanto o endereço de retorno não estiver cadastrado, e botão que dá erro é pior que nenhum.
export const configurado = (env, prov = "google") => prov in PROVEDORES && Boolean(env[`${chave(prov)}_CLIENT_ID`] && env[`${chave(prov)}_CLIENT_SECRET`] && env.SESSAO_SEGREDO)
  && env[`LOGIN_${chave(prov)}`] !== "desligado"
  && (env[`LOGIN_${chave(prov)}`] !== "auto" || PROVA.get(prov)?.aceito === true);
export const disponiveis = (env) => Object.keys(PROVEDORES).filter((p) => configurado(env, p));
export const retorno = (base, prov) => `${base}/entrar/${prov}/retorno`;

export function iniciar(env, base, prov) {
  const cfg = PROVEDORES[prov];
  const estado = randomBytes(18).toString("base64url"), verif = randomBytes(36).toString("base64url");
  const desafio = createHash("sha256").update(verif).digest("base64url");
  const q = new URLSearchParams({ client_id: env[`${chave(prov)}_CLIENT_ID`], redirect_uri: retorno(base, prov), response_type: "code",
    scope: cfg.escopo, state: estado, code_challenge: desafio, code_challenge_method: "S256", ...cfg.extra });
  return { url: `${cfg.auth}?${q}`, cookie: `${prov}.${estado}.${verif}` };
}

export async function identidade(env, base, prov, codigo, verificador, f = fetch) {
  const cfg = PROVEDORES[prov];
  const corpo = new URLSearchParams({ client_id: env[`${chave(prov)}_CLIENT_ID`], client_secret: env[`${chave(prov)}_CLIENT_SECRET`], code: codigo,
    redirect_uri: retorno(base, prov), grant_type: "authorization_code", code_verifier: verificador });
  const tk = await f(cfg.token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: corpo });
  const dados = tk.ok ? await tk.json() : {};
  if (!dados.access_token) throw new Error(`o ${prov} recusou o código de login`);
  const cab = { authorization: `Bearer ${dados.access_token}`, accept: "application/json", "user-agent": "alfa-aberta" };
  if (prov === "google") {
    const u = await (await f(cfg.usuario, { headers: cab })).json();
    if (u.email_verified !== true || !u.email) throw new Error("e-mail do Google não verificado");
    return String(u.email).toLowerCase();
  }
  // GitHub: o e-mail do perfil pode ser público e NÃO verificado; vale só o primário marcado como verificado.
  const lista = await (await f(cfg.emails, { headers: cab })).json();
  const bom = Array.isArray(lista) && lista.find((e) => e && e.primary && e.verified && e.email);
  if (!bom) throw new Error("conta do GitHub sem e-mail primário verificado");
  return String(bom.email).toLowerCase();
}
