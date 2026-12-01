// Monte Carlo das operações na GPU (WebGPU), com o MESMO resultado da CPU (montecarlo.js).
//
// Cada thread é uma simulação: semeia mulberry32 com sementeSimulacao(base, s), anda pelas
// operações pulando 10% (limiar inteiro, nada de float) e escolhe a operação sorteada com a
// parte alta de u * n (mulhi em 16 bits, exata). Soma e drawdown são inteiros de 64 bits
// emulados em dois u32. Não há uma única conta em ponto flutuante no kernel: por isso a
// paridade com a CPU é bit a bit, e o teste test/gpu.test.mjs prova o kernel passo a passo
// (emularKernel abaixo é a tradução linha a linha do WGSL) contra simularCPU.
//
// Sem navigator.gpu, sem adaptador, ou com retorno que não cabe em i32: quem chama cai para a
// CPU (simularCPU), que dá os mesmos números. O servidor (Node) nunca usa este arquivo.
import { PULAR, limiarChance } from "./montecarlo.js";

export const LOTE = 16384; // simulações por despacho: curto o bastante para nenhum driver matar o kernel
const TAM_GRUPO = 64;

export const WGSL = /* wgsl */ `
struct Parametros { n_ops: u32, n_sim: u32, base: u32, limiar: u32, desloc: u32, p0: u32, p1: u32, p2: u32 }
@group(0) @binding(0) var<uniform> P: Parametros;
@group(0) @binding(1) var<storage, read> ops: array<i32>;
@group(0) @binding(2) var<storage, read_write> saida: array<vec4<u32>>;

var<private> estado: u32;

// fmix32 do MurmurHash3, igual a montecarlo.js
fn fmix(h0: u32) -> u32 {
  var h = h0;
  h = h ^ (h >> 16u); h = h * 0x85ebca6bu; h = h ^ (h >> 13u); h = h * 0xc2b2ae35u;
  return h ^ (h >> 16u);
}
// mulberry32 em u32 (multiplicação de u32 em WGSL dá a volta em 2^32, como Math.imul)
fn proximo() -> u32 {
  estado = estado + 0x6d2b79f5u;
  var t = estado;
  t = (t ^ (t >> 15u)) * (t | 1u);
  t = t ^ (t + (t ^ (t >> 7u)) * (t | 61u));
  return t ^ (t >> 14u);
}
// parte alta de a * b (64 bits) com pedaços de 16 bits: floor(a * b / 2^32), exato
fn mulhi(a: u32, b: u32) -> u32 {
  let a0 = a & 0xffffu; let a1 = a >> 16u; let b0 = b & 0xffffu; let b1 = b >> 16u;
  let p00 = a0 * b0; let p01 = a0 * b1; let p10 = a1 * b0; let p11 = a1 * b1;
  let meio = (p00 >> 16u) + (p01 & 0xffffu) + (p10 & 0xffffu);
  return p11 + (p01 >> 16u) + (p10 >> 16u) + (meio >> 16u);
}
// inteiro de 64 bits com sinal = (lo, hi) em complemento de dois
fn soma64(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
  let lo = a.x + b.x;
  return vec2<u32>(lo, a.y + b.y + select(0u, 1u, lo < a.x));
}
fn sub64(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
  return vec2<u32>(a.x - b.x, a.y - b.y - select(0u, 1u, a.x < b.x));
}
fn maior64(a: vec2<u32>, b: vec2<u32>) -> bool {
  if (a.y != b.y) { return bitcast<i32>(a.y) > bitcast<i32>(b.y); }
  return a.x > b.x;
}

@compute @workgroup_size(${TAM_GRUPO})
fn principal(@builtin(global_invocation_id) gid: vec3<u32>) {
  let k = gid.x;
  if (k >= P.n_sim) { return; }
  estado = fmix(P.base + (P.desloc + k) * 0x9e3779b9u);
  var acum = vec2<u32>(0u, 0u);
  var pico = vec2<u32>(0u, 0u);
  var dd = vec2<u32>(0u, 0u);
  for (var i = 0u; i < P.n_ops; i = i + 1u) {
    if (proximo() < P.limiar) { continue; }
    let v = ops[mulhi(proximo(), P.n_ops)];
    acum = soma64(acum, vec2<u32>(bitcast<u32>(v), select(0u, 0xffffffffu, v < 0)));
    if (maior64(acum, pico)) { pico = acum; }
    let queda = sub64(pico, acum);
    if (maior64(queda, dd)) { dd = queda; }
  }
  saida[k] = vec4<u32>(acum.x, acum.y, dd.x, dd.y);
}
`;

// (lo, hi) com sinal -> Number exato (|x| < 2^53 pelas contas de montecarlo.js)
export const paraNumero = (lo, hi) => (hi | 0) * 4294967296 + (lo >>> 0);

// Tradução linha a linha do kernel acima em aritmética u32 de JS. Não é o caminho de produção
// (a CPU usa simularCPU): existe para o teste provar que o WGSL, como está escrito, dá o mesmo
// que a CPU sem precisar de uma GPU. Mudou o WGSL? Mude aqui na mesma linha.
export function emularKernel(q32, base, n, desloc = 0) {
  const u = (x) => x >>> 0, mul = (a, b) => Math.imul(a, b) >>> 0;
  const fmix = (h) => { h = u(h ^ (h >>> 16)); h = mul(h, 0x85ebca6b); h = u(h ^ (h >>> 13)); h = mul(h, 0xc2b2ae35); return u(h ^ (h >>> 16)); };
  const mulhi = (a, b) => {
    const a0 = a & 0xffff, a1 = a >>> 16, b0 = b & 0xffff, b1 = b >>> 16;
    const p00 = mul(a0, b0), p01 = mul(a0, b1), p10 = mul(a1, b0), p11 = mul(a1, b1);
    const meio = u((p00 >>> 16) + (p01 & 0xffff) + (p10 & 0xffff));
    return u(p11 + (p01 >>> 16) + (p10 >>> 16) + (meio >>> 16));
  };
  const soma64 = (a, b) => { const lo = u(a[0] + b[0]); return [lo, u(a[1] + b[1] + (lo < a[0] ? 1 : 0))]; };
  const sub64 = (a, b) => [u(a[0] - b[0]), u(a[1] - b[1] - (a[0] < b[0] ? 1 : 0))];
  const maior64 = (a, b) => (a[1] !== b[1] ? (a[1] | 0) > (b[1] | 0) : a[0] > b[0]);
  const limiar = limiarChance(PULAR), nOps = q32.length;
  const lucros = new Float64Array(n), dds = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let estado = fmix(u(base + mul(u(desloc + k), 0x9e3779b9)));
    const proximo = () => {
      estado = u(estado + 0x6d2b79f5);
      let t = estado;
      t = mul(u(t ^ (t >>> 15)), u(t | 1));
      t = u(t ^ u(t + mul(u(t ^ (t >>> 7)), u(t | 61))));
      return u(t ^ (t >>> 14));
    };
    let acum = [0, 0], pico = [0, 0], dd = [0, 0];
    for (let i = 0; i < nOps; i++) {
      if (proximo() < limiar) continue;
      const v = q32[mulhi(proximo(), nOps)];
      acum = soma64(acum, [u(v), v < 0 ? 0xffffffff : 0]);
      if (maior64(acum, pico)) pico = acum;
      const queda = sub64(pico, acum);
      if (maior64(queda, dd)) dd = queda;
    }
    lucros[k] = paraNumero(acum[0], acum[1]); dds[k] = paraNumero(dd[0], dd[1]);
  }
  return { lucros, dds };
}

// ---------- WebGPU de verdade (só navegador) ----------
let dispositivo = null; // Promise<{device, nome} | null>, aberto uma vez por trabalhador

export function abrirGPU() {
  return (dispositivo ??= (async () => {
    const gpu = globalThis.navigator?.gpu;
    if (!gpu) return null;
    try {
      const adaptador = await gpu.requestAdapter({ powerPreference: "high-performance" });
      if (!adaptador) return null;
      const device = await adaptador.requestDevice();
      const info = adaptador.info || {};
      const nome = [info.vendor, info.architecture || info.description].filter(Boolean).join(" ") || "GPU";
      const modulo = device.createShaderModule({ code: WGSL });
      const pipeline = await device.createComputePipelineAsync({ layout: "auto", compute: { module: modulo, entryPoint: "principal" } });
      device.lost?.then(() => { dispositivo = null; });
      return { device, pipeline, nome };
    } catch { return null; }
  })());
}

// Simulações [ini, ini + n) na GPU. Devolve null se a GPU não está disponível ou se algum
// retorno não cabe em i32 (aí quem chama usa simularCPU, que dá o mesmo resultado).
export async function simularGPU(q, base, n, { ini = 0, aoProgresso } = {}) {
  const g = await abrirGPU();
  if (!g) return null;
  if (!q.every((v) => Math.abs(v) <= 2 ** 31 - 1)) return null; // q vem de quantizar(): inteiros
  const { device, pipeline } = g;
  const q32 = Int32Array.from(q.length ? q : [0]);
  const bOps = device.createBuffer({ size: q32.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(bOps, 0, q32);
  const lote = Math.min(LOTE, n), bytes = lote * 16;
  const bSaida = device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const bLer = device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const bPar = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const grupo = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
    { binding: 0, resource: { buffer: bPar } }, { binding: 1, resource: { buffer: bOps } }, { binding: 2, resource: { buffer: bSaida } }] });
  const lucros = new Float64Array(n), dds = new Float64Array(n);
  try {
    for (let feito = 0; feito < n; feito += lote) {
      const m = Math.min(lote, n - feito);
      device.queue.writeBuffer(bPar, 0, Uint32Array.of(q.length, m, base >>> 0, limiarChance(PULAR), (ini + feito) >>> 0, 0, 0, 0));
      const cmd = device.createCommandEncoder();
      const passo = cmd.beginComputePass();
      passo.setPipeline(pipeline); passo.setBindGroup(0, grupo); passo.dispatchWorkgroups(Math.ceil(m / TAM_GRUPO));
      passo.end();
      cmd.copyBufferToBuffer(bSaida, 0, bLer, 0, m * 16);
      device.queue.submit([cmd.finish()]);
      await bLer.mapAsync(GPUMapMode.READ, 0, m * 16);
      const r = new Uint32Array(bLer.getMappedRange(0, m * 16));
      for (let k = 0; k < m; k++) { lucros[feito + k] = paraNumero(r[4 * k], r[4 * k + 1]); dds[feito + k] = paraNumero(r[4 * k + 2], r[4 * k + 3]); }
      bLer.unmap();
      aoProgresso?.(feito + m, n);
    }
  } finally { for (const b of [bOps, bSaida, bLer, bPar]) b.destroy(); }
  return { lucros, dds, nome: g.nome };
}
