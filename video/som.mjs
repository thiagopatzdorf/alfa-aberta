// Som do vídeo: tudo sintetizado, determinístico, nenhuma amostra de terceiros e nenhuma IA.
// Mesmas primitivas do chiptune da série (apps/genesis-site/passarinhos_reels.mjs: quadrada, triângulo,
// seno, chiado), noutro clima: um bordão em lá menor a 100 bpm e os efeitos nos instantes da cena.
export const TAXA = 48000;

export function sintetiza({ dur, eventos, cama = [], fimAcorde = null, semente = 42 }) {
  const n = Math.ceil(dur * TAXA), s = new Float32Array(n);
  let sem = semente >>> 0;
  const rnd = () => { sem = (Math.imul(sem, 1664525) + 1013904223) >>> 0; return sem / 4294967296; };
  const nota = (m) => 440 * 2 ** ((m - 69) / 12);
  const onda = { quadrada: (f) => (f % 1 < 0.25 ? 1 : -1), triangulo: (f) => 1 - 4 * Math.abs((f % 1) - 0.5), seno: (f) => Math.sin(2 * Math.PI * f) };
  function toca(t0, d, freq, vol, forma, freq1 = freq, ataque = 0.004) {
    const i0 = Math.round(t0 * TAXA), nn = Math.round(d * TAXA);
    let fase = 0;
    for (let i = 0; i < nn && i0 + i < n; i++) {
      if (i0 + i < 0) continue;
      const u = i / nn, f = freq + (freq1 - freq) * u;
      fase += f / TAXA;
      const env = Math.min(1, i / (ataque * TAXA)) * (1 - u) ** 1.6;
      s[i0 + i] += onda[forma](fase) * vol * env;
    }
  }
  function chia(t0, d, vol, alto) {
    const i0 = Math.round(t0 * TAXA), nn = Math.round(d * TAXA);
    let ant = 0;
    for (let i = 0; i < nn && i0 + i < n; i++) { const v = rnd() * 2 - 1; s[i0 + i] += (alto ? v - ant : v) * vol * (1 - i / nn); ant = v; }
  }
  // bordão: lá grave e a quinta, em triângulo, que cresce devagar em cada trecho de cama
  for (const { de, ate, vol } of cama) {
    const i0 = Math.round(de * TAXA), i1 = Math.min(n, Math.round(ate * TAXA));
    let f1 = 0, f2 = 0;
    for (let i = i0; i < i1; i++) {
      const tt = (i - i0) / TAXA, env = Math.min(1, tt / 2) * Math.min(1, (i1 - i) / TAXA / 1.5);
      f1 += nota(33) / TAXA; f2 += nota(40) / TAXA;
      s[i] += (onda.triangulo(f1) * 0.09 + onda.triangulo(f2) * 0.05) * env * vol * (0.85 + 0.15 * Math.sin(tt * 1.3));
    }
    // arpejo lento em quadrada, uma nota por batida: Am, F, C, G
    const AC = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
    for (let b = 0, t = de; t < ate - 0.3; b++, t = de + b * 0.6) toca(t, 0.5, nota(AC[Math.floor(b / 4) % 4][b % 3] + 12), 0.022 * vol, "quadrada");
  }
  const PENTA = [57, 60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 86];
  for (const e of eventos) {
    const t = e.t;
    if (e.tipo === "pulso") { toca(t, 0.18, 90, 0.35, "triangulo", 40); toca(t + 0.2, 0.12, 80, 0.2, "triangulo", 40); }
    else if (e.tipo === "divide") { toca(t, 0.3, nota(PENTA[e.g % PENTA.length]), 0.07, "quadrada"); toca(t, 0.5, nota(PENTA[e.g % PENTA.length] + 12), 0.04, "seno"); chia(t, 0.15, 0.015 * (1 + e.g / 4), true); }
    else if (e.tipo === "poeira") chia(t, 0.12, 0.05, true);
    else if (e.tipo === "cai") { toca(t, 0.08, 900 + rnd() * 400, 0.025, "quadrada", 300); chia(t, 0.08, 0.03, true); }
    else if (e.tipo === "parede") { toca(t, 1.4, 55, 0.3, "triangulo", 52); toca(t, 1.0, 1800, 0.04, "seno", 600); chia(t, 0.6, 0.05, false); }
    else if (e.tipo === "passa") { toca(t, 0.09, nota(76), 0.12, "triangulo"); toca(t + 0.09, 0.2, nota(81), 0.12, "triangulo"); }
    else if (e.tipo === "falha") { toca(t, 0.35, 220, 0.16, "quadrada", 170); chia(t, 0.15, 0.08, false); }
    else if (e.tipo === "carimbo") { toca(t, 0.25, 110, 0.4, "triangulo", 45); chia(t, 0.12, 0.35, false); [69, 72, 76, 81].forEach((m, k) => toca(t + 0.2 + k * 0.09, k === 3 ? 0.6 : 0.1, nota(m), 0.09, "quadrada")); }
    else if (e.tipo === "titulo") [57, 64, 69, 72, 76].forEach((m) => toca(t, 2.4, nota(m), 0.05, "seno", nota(m), 0.05));
    else if (e.tipo === "transicao") { chia(t - 0.3, 0.6, 0.06, true); toca(t - 0.3, 0.6, 300, 0.05, "quadrada", 1200); }
  }
  if (fimAcorde != null) [45, 52, 57, 64].forEach((m) => toca(fimAcorde, 3.5, nota(m), 0.07, "triangulo", nota(m), 0.02));
  for (let i = 0; i < 0.05 * TAXA; i++) s[i] *= i / (0.05 * TAXA);
  for (let i = 0; i < 0.8 * TAXA; i++) s[n - 1 - i] *= i / (0.8 * TAXA);
  const b = Buffer.alloc(44 + n * 4);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 4, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(TAXA, 24); b.writeUInt32LE(TAXA * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, s[i])) * 32767 | 0; b.writeInt16LE(v, 44 + i * 4); b.writeInt16LE(v, 46 + i * 4); }
  return b;
}
