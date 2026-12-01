//! Sinais, backtest e métricas da Alfa Aberta, conta por conta iguais ao motor de referência em JS
//! (public/motor/estrategia.js, backtest.js e metricas.js). O JS continua sendo o contrato: os exportadores
//! e o Python seguem ele, e test/nucleo.test.mjs exige que este núcleo devolva os MESMOS bits.
//!
//! Por isso nada aqui "melhora" a conta: a ordem das operações em ponto flutuante é a do JS (sem FMA, sem
//! soma reordenada) e o arredondamento é o do Math.round (meio para cima, zero com sinal). Mudou a regra
//! no JS? Mude aqui na mesma linha e rode bin/montar_nucleo.sh.
use std::alloc::{alloc, dealloc, Layout};
use std::ptr::addr_of_mut;

static mut EQUITY: Vec<f64> = Vec::new();
static mut TRADES: Vec<f64> = Vec::new();
// 13 métricas, depois: nº de operações gravadas, ponteiro das operações, ponteiro da curva.
static mut SAIDA: [f64; 16] = [0.0; 16];

/// Campos por operação em TRADES: dir, iEnt, iSai, pEnt, pSai, ret, motivo.
const CAMPOS_TRADE: usize = 7;
const INVERSAO: f64 = 0.0;
const STOP: f64 = 1.0;
const ALVO: f64 = 2.0;
const TEMPO: f64 = 3.0;
const FIM: f64 = 4.0;

#[no_mangle]
pub extern "C" fn aloca(bytes: usize) -> *mut u8 {
    unsafe { alloc(Layout::from_size_align_unchecked(bytes.max(8), 8)) }
}

/// # Safety
/// `p` veio de `aloca` com o mesmo `bytes`.
#[no_mangle]
pub unsafe extern "C" fn libera(p: *mut u8, bytes: usize) {
    dealloc(p, Layout::from_size_align_unchecked(bytes.max(8), 8))
}

/// Math.round do JS: meio vai para cima (-2.5 vira -2) e o zero guarda o sinal (-0.2 vira -0).
/// O `round` do Rust arredonda o meio para longe do zero e daria outro número na última casa.
#[inline(always)]
fn arred(x: f64) -> f64 {
    let f = x.floor();
    let r = if x - f >= 0.5 { f + 1.0 } else { f };
    if r == 0.0 { r.copysign(x) } else { r }
}

/// O JS compara r6(x) com r6(y), onde r6(v) = Math.round(v * 1e6) / 1e6. Devolve a ordem entre os dois
/// arredondados: 1 (maior), -1 (menor), 0 (iguais) ou NAN_6 (algum não é número).
///
/// Dois atalhos que dão a MESMA resposta do JS e tiram quase todo o custo (arredondar e dividir eram o
/// grosso do tempo do núcleo):
/// 1. Longe um do outro (mais de 4 milionésimos, valores abaixo de 1e9): o arredondamento não troca a
///    ordem nem empata, porque os numeradores ficam a mais de 1 de distância mesmo com o erro da conta.
/// 2. Perto: compara os numeradores inteiros (milionésimos) sem dividir. Abaixo de 2^51 a divisão por 1e6
///    leva inteiros diferentes a números diferentes e mantém a ordem. Acima disso, divide como o JS.
///    (Não achamos entrada em que a divisão mude a resposta; ela fica porque é a conta do contrato.)
#[inline(always)]
fn ordem6(x: f64, y: f64) -> i32 {
    if x.abs() < 1e9 && y.abs() < 1e9 {
        let d = x - y;
        if d > 4e-6 {
            return 1;
        }
        if d < -4e-6 {
            return -1;
        }
    }
    ordem6_exata(x, y)
}

const NAN_6: i32 = 2;
const EXATO_SEM_DIVIDIR: f64 = 2251799813685248.0; // 2^51

#[inline(never)]
fn ordem6_exata(x: f64, y: f64) -> i32 {
    let (mut a, mut b) = (arred(x * 1e6), arred(y * 1e6));
    if a.is_nan() || b.is_nan() {
        return NAN_6;
    }
    if !(a.abs() < EXATO_SEM_DIVIDIR && b.abs() < EXATO_SEM_DIVIDIR) {
        a /= 1e6;
        b /= 1e6;
    }
    if a > b { 1 } else if a < b { -1 } else { 0 }
}

#[derive(Clone, Copy)]
struct Operando {
    p: *const f64, // nulo = constante
    k: f64,
}

impl Operando {
    #[inline(always)]
    unsafe fn em(&self, i: usize) -> f64 {
        if self.p.is_null() { self.k } else { *self.p.add(i) }
    }
}

#[derive(Clone, Copy)]
struct Cond {
    op: u32, // 0 ">", 1 "<", 2 cruza_acima, 3 cruza_abaixo
    a: Operando,
    b: Operando,
}

const SEM_COND: Cond = Cond { op: 0, a: Operando { p: std::ptr::null(), k: 0.0 }, b: Operando { p: std::ptr::null(), k: 0.0 } };

/// Lê `n` condições de 5 campos (op, a é constante?, a, b é constante?, b). n < 0 = lado desligado.
unsafe fn ler_conds(p: *const f64, n: f64, destino: &mut [Cond; 6]) -> Option<usize> {
    if n < 0.0 {
        return None;
    }
    let n = (n as usize).min(6);
    for (i, c) in destino.iter_mut().enumerate().take(n) {
        let q = p.add(i * 5);
        let operando = |constante: f64, v: f64| {
            if constante != 0.0 { Operando { p: std::ptr::null(), k: v } } else { Operando { p: v as usize as *const f64, k: 0.0 } }
        };
        *c = Cond { op: *q as u32, a: operando(*q.add(1), *q.add(2)), b: operando(*q.add(3), *q.add(4)) };
    }
    Some(n)
}

/// Todas as condições valem no fechamento da barra `i` (estrategia.js, `sinais`).
#[inline(always)]
unsafe fn vale(conds: &[Cond], i: usize) -> bool {
    for c in conds {
        let agora = ordem6(c.a.em(i), c.b.em(i));
        let ok = match c.op {
            0 => agora == 1,
            1 => agora == -1,
            // Cruzamento: do lado de lá (ou em cima) na barra anterior e do lado de cá nesta.
            2 => agora == 1 && i > 0 && matches!(ordem6(c.a.em(i - 1), c.b.em(i - 1)), -1 | 0),
            _ => agora == -1 && i > 0 && matches!(ordem6(c.a.em(i - 1), c.b.em(i - 1)), 1 | 0),
        };
        if !ok {
            return false;
        }
    }
    true
}

struct Pos {
    dir: f64,
    i_ent: usize,
    p_ent: f64,
    stop: f64,
    alvo: f64,
}

/// Roda um backtest. `a` aponta para os argumentos (f64), nesta ordem:
/// 0..4 ponteiros de abertura, máxima, mínima, fechamento e ATR; 5 ini; 6 fim; 7 custo_pct;
/// 8 slippage (fração); 9 stop_atr (0 = sem); 10 alvo_atr (0 = sem); 11 barras_max (0 = sem);
/// 12 inverter; 13 barras por ano; 14 ponteiro do sinal pronto (i8 por barra; 0 = calcular);
/// 15 nº de condições da compra (-1 = lado desligado); 16 idem venda; 17.. as condições.
/// Devolve o ponteiro de SAIDA.
///
/// # Safety
/// Os ponteiros valem para a série inteira e 0 <= ini <= fim <= n (o lado JS confere antes de chamar).
#[no_mangle]
pub unsafe extern "C" fn backtest(a: *const f64) -> *const f64 {
    let arg = |i: usize| *a.add(i);
    let ptr = |i: usize| arg(i) as usize as *const f64;
    let (o, h, l, c, atr) = (ptr(0), ptr(1), ptr(2), ptr(3), ptr(4));
    let (ini, fim) = (arg(5) as usize, arg(6) as usize);
    let (custo, slip) = (arg(7), arg(8));
    let (stop_atr, alvo_atr, barras_max) = (arg(9), arg(10), arg(11));
    let (tem_stop, tem_alvo, inverter) = (stop_atr != 0.0, alvo_atr != 0.0, arg(12) != 0.0);
    let bpa = arg(13);
    let pronto = arg(14) as usize as *const i8;
    let (mut cc, mut cv) = ([SEM_COND; 6], [SEM_COND; 6]);
    let n_compra = ler_conds(a.add(17), arg(15), &mut cc);
    let n_venda = ler_conds(a.add(17 + 5 * n_compra.unwrap_or(0)), arg(16), &mut cv);

    let equity = &mut *addr_of_mut!(EQUITY);
    let trades = &mut *addr_of_mut!(TRADES);
    let m = fim - ini;
    equity.clear();
    equity.resize(m, 0.0);
    trades.clear();

    let mut pos = Pos { dir: 0.0, i_ent: 0, p_ent: 0.0, stop: 0.0, alvo: 0.0 };
    let (mut aberta, mut fechado, mut no_mercado) = (false, 0.0f64, 0u32);
    let (mut pendente, mut i_pendente) = (0.0f64, 0usize);
    let mut curva = Curva::default();

    macro_rules! sair {
        ($j:expr, $preco:expr, $motivo:expr) => {{
            let p_sai = $preco * (1.0 - pos.dir * slip);
            let ret = (pos.dir * (p_sai - pos.p_ent) / pos.p_ent) * 100.0 - 2.0 * custo;
            trades.extend_from_slice(&[pos.dir, pos.i_ent as f64, $j as f64, pos.p_ent, p_sai, ret, $motivo]);
            fechado += ret;
            aberta = false;
        }};
    }

    for j in ini..fim {
        let (oj, hj, lj, cj) = (*o.add(j), *h.add(j), *l.add(j), *c.add(j));
        if pendente != 0.0 {
            if aberta && pos.dir != pendente {
                sair!(j, oj, INVERSAO);
            }
            if !aberta {
                let at = *atr.add(i_pendente);
                if at > 0.0 {
                    pos = Pos {
                        dir: pendente,
                        i_ent: j,
                        p_ent: oj * (1.0 + pendente * slip),
                        stop: oj - pendente * stop_atr * at,
                        alvo: oj + pendente * alvo_atr * at,
                    };
                    aberta = true;
                }
            }
            pendente = 0.0;
        }
        if aberta {
            no_mercado += 1;
            let compra = pos.dir > 0.0;
            // Stop antes do alvo (hipótese pessimista); abertura além do nível (gap) executa na abertura.
            if tem_stop && j > pos.i_ent && (if compra { oj <= pos.stop } else { oj >= pos.stop }) {
                sair!(j, oj, STOP);
            } else if tem_stop && (if compra { lj <= pos.stop } else { hj >= pos.stop }) {
                sair!(j, pos.stop, STOP);
            } else if tem_alvo && j > pos.i_ent && (if compra { oj >= pos.alvo } else { oj <= pos.alvo }) {
                sair!(j, oj, ALVO);
            } else if tem_alvo && (if compra { hj >= pos.alvo } else { lj <= pos.alvo }) {
                sair!(j, pos.alvo, ALVO);
            } else if barras_max != 0.0 && (j - pos.i_ent + 1) as f64 >= barras_max {
                sair!(j, cj, TEMPO);
            }
        }
        if j == fim - 1 {
            if aberta {
                sair!(j, cj, FIM);
            }
        } else {
            // Posição aberta sem "inverter": nenhum sinal muda nada, então nem se calcula (a conta é pura).
            let sinal = if aberta && !inverter {
                0.0
            } else if !pronto.is_null() {
                *pronto.add(j) as f64
            } else {
                let cb = match n_compra { Some(n) => vale(&cc[..n], j), None => false };
                let vb = match n_venda { Some(n) => vale(&cv[..n], j), None => false };
                if cb && !vb { 1.0 } else if vb && !cb { -1.0 } else { 0.0 }
            };
            if sinal != 0.0 && (!aberta || (inverter && pos.dir != sinal)) {
                pendente = sinal;
                i_pendente = j;
            }
        }
        let e = fechado + if aberta { (pos.dir * (cj - pos.p_ent) / pos.p_ent) * 100.0 - custo } else { 0.0 };
        *equity.get_unchecked_mut(j - ini) = e;
        curva.somar(j - ini, e);
    }

    let saida = &mut *addr_of_mut!(SAIDA);
    metricas(trades, &curva, m, no_mercado as f64, bpa, saida);
    saida[13] = (trades.len() / CAMPOS_TRADE) as f64;
    saida[14] = trades.as_ptr() as usize as f64;
    saida[15] = equity.as_ptr() as usize as f64;
    saida.as_ptr()
}

/// As somas que o metricas.js faz sobre a curva de capital, acumuladas no próprio laço do backtest.
/// Cada soma segue a ordem do JS (barra a barra, da primeira à última), então o resultado é o mesmo bit a
/// bit; juntas num laço só, as oito correm lado a lado no processador em vez de uma passada para cada
/// (medido: três passadas separadas eram dois terços do tempo do núcleo).
#[derive(Default)]
struct Curva {
    anterior: f64,
    pico: f64,
    dd: f64,
    sm: f64,
    sq: f64,
    sx: f64,
    sy: f64,
    sxx: f64,
    sxy: f64,
    syy: f64,
}

impl Curva {
    #[inline(always)]
    fn somar(&mut self, i: usize, v: f64) {
        if v > self.pico {
            self.pico = v;
        }
        if self.pico - v > self.dd {
            self.dd = self.pico - v;
        }
        if i > 0 {
            let d = v - self.anterior;
            self.sm += d;
            self.sq += d * d;
        }
        self.anterior = v;
        let x = i as f64;
        self.sx += x;
        self.sy += v;
        self.sxx += x * x;
        self.sxy += x * v;
        self.syy += v * v;
    }
}

/// metricas.js, na mesma ordem de soma. Tudo em % do capital.
fn metricas(trades: &[f64], k: &Curva, m: usize, no_mercado: f64, bpa: f64, s: &mut [f64; 16]) {
    let n = trades.len() / CAMPOS_TRADE;
    let nf = n as f64;
    let rets = || trades.chunks_exact(CAMPOS_TRADE).map(|t| t[5]);
    let (mut lucro, mut soma_g, mut soma_perdas, mut ganhos) = (0.0f64, 0.0f64, 0.0f64, 0.0f64);
    for x in rets() {
        lucro += x;
        if x > 0.0 {
            soma_g += x;
            ganhos += 1.0;
        } else if x <= 0.0 {
            soma_perdas += x;
        }
    }
    let soma_p = -soma_perdas;
    let media = if n > 0 { lucro / nf } else { 0.0 };
    let dp = if n > 1 {
        let mut q = 0.0f64;
        for x in rets() {
            q += (x - media) * (x - media);
        }
        (q / (nf - 1.0)).sqrt()
    } else {
        0.0
    };
    let (dd, mf) = (k.dd, m as f64);
    let md = if m > 1 { k.sm / (mf - 1.0) } else { 0.0 };
    let vd = if m > 2 { k.sq / (mf - 1.0) - md * md } else { 0.0 };
    let sharpe = if vd > 0.0 { (md / vd.sqrt()) * bpa.sqrt() } else { 0.0 };
    let mut r2 = 0.0f64;
    if m > 2 {
        let (cov, vx, vy) = (k.sxy - (k.sx * k.sy) / mf, k.sxx - (k.sx * k.sx) / mf, k.syy - (k.sy * k.sy) / mf);
        r2 = if vx > 0.0 && vy > 0.0 { (cov * cov) / (vx * vy) } else { 0.0 };
        if cov < 0.0 {
            r2 = -r2;
        }
    }
    let anos = mf / bpa;
    let r = |x: f64, casas: f64| arred(x * casas) / casas;
    s[0] = nf;
    s[1] = r(lucro, 100.0);
    s[2] = r(if anos > 0.0 { lucro / anos } else { 0.0 }, 100.0);
    s[3] = r(if soma_p > 0.0 { soma_g / soma_p } else if soma_g > 0.0 { 99.0 } else { 0.0 }, 100.0);
    s[4] = r(if n > 0 { (100.0 * ganhos) / nf } else { 0.0 }, 10.0);
    s[5] = r(media, 1000.0);
    s[6] = r(dd, 100.0);
    s[7] = r(if dd > 0.0 { lucro / dd } else if lucro > 0.0 { 99.0 } else { 0.0 }, 100.0);
    s[8] = r(sharpe, 100.0);
    s[9] = r(if dp > 0.0 { (nf.min(100.0).sqrt() * media) / dp } else { 0.0 }, 100.0);
    s[10] = r(r2, 1000.0);
    s[11] = r(if m > 0 { (100.0 * no_mercado) / mf } else { 0.0 }, 10.0);
    s[12] = r(anos, 100.0);
}
