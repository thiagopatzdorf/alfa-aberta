// Renderiza o vídeo de lançamento: abertura em pixel art -> o produto de verdade -> encerramento em pixel art.
//
//   node video/render.mjs --produto <gravacao.mp4> --saida <pasta>            os dois formatos
//   node video/render.mjs --saida <pasta> quadros abertura 30,300,600          PNGs para olhar (16:9 e 9:16)
//
// A gravação do produto sai de bin/gravar_video.cjs (o site real dirigido pelo Playwright). Os quadros em pixel
// saem do motor.mjs no Chromium, em grade lógica, e o ffmpeg amplia x6 por vizinho mais próximo (escala inteira).
// Requer playwright (NODE_PATH ou PLAYWRIGHT=<pasta do pacote>), Chromium (ou CHROMIUM=<executável>) e ffmpeg.
// O MP4 não entra no Git.
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from "node:fs";
import { join, dirname, extname, resolve, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { montar, eventos, DURACAO, FPS, BATIDA } from "./motor.mjs";
import { sintetiza } from "./som.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, "../../.."); // apps/: o palco importa o pincel de apps/genesis-site
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const SAIDA = resolve(opt("saida", "video-saida"));
const PRODUTO = opt("produto", null);
const ESCALA = 6, XFADE = BATIDA; // a transição dura uma batida
const FORMATOS = { "16x9": [320, 180], "9x16": [180, 320] };
// Cortes da gravação (segundos do arquivo de bin/gravar_video.cjs): sem os cartões dela (a abertura e o fim são
// os nossos), a espera da evolução acelerada 3x e o resto a 1,25x, que ainda deixa ler cada legenda.
const CORTES = [[11.0, 17.0, 1], [17.0, 40.0, 3], [40.0, 92.8, 1.25]];
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const JANELA = "1280:720"; // viewport de bin/gravar_video.cjs

function sh(cmd, a) { const r = spawnSync(cmd, a, { stdio: ["ignore", "inherit", "inherit"] }); if (r.status !== 0) throw new Error(`${cmd} falhou (${r.status})`); }
function duracao(arq) { return Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", arq], { encoding: "utf8" }).stdout.trim()); }

function servidor() {
  const tipos = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".json": "application/json" };
  const srv = createServer((req, res) => {
    const p = normalize(join(RAIZ, decodeURIComponent(new URL(req.url, "http://x").pathname)));
    if (!p.startsWith(RAIZ) || !existsSync(p) || statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": tipos[extname(p)] || "application/octet-stream" }); res.end(readFileSync(p));
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv)));
}
function playwright() {
  const req = createRequire(import.meta.url);
  for (const p of [process.env.PLAYWRIGHT, ...(process.env.NODE_PATH || "").split(":").filter(Boolean).map((x) => join(x, "playwright")), "playwright"]) {
    if (!p) continue; try { return req(p); } catch { /* tenta o próximo */ }
  }
  throw new Error("playwright não encontrado: PLAYWRIGHT=<pasta do pacote> ou NODE_PATH");
}

async function palco(nav, porta, [w, h]) {
  const p = await nav.newPage();
  const erros = []; p.on("pageerror", (e) => erros.push(String(e)));
  await p.goto(`http://127.0.0.1:${porta}/sistemas/alfa-aberta/video/palco.html?w=${w}&h=${h}`);
  await p.waitForFunction(() => window.PRONTO || false, null, { timeout: 30000 }).catch(() => { throw new Error(erros.join("\n") || "palco não ficou pronto"); });
  return p;
}

// um segmento inteiro, quadro a quadro, por pipe para o x264 (RGB sem perda, já ampliado x6)
async function segmento(p, [w, h], seg, dur, arq) {
  const n = Math.round(dur * FPS);
  const ff = spawn(FFMPEG, ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${w}x${h}`, "-r", String(FPS), "-i", "-",
    "-vf", `scale=${w * ESCALA}:${h * ESCALA}:flags=neighbor,format=rgb24`, "-c:v", "libx264rgb", "-preset", "ultrafast", "-crf", "0", arq], { stdio: ["pipe", "inherit", "inherit"] });
  for (let k = 0; k < n; k++) {
    const b = Buffer.from(await p.evaluate(([s, kk]) => window.quadro(s, kk), [seg, k]), "base64");
    if (!ff.stdin.write(b)) await new Promise((ok) => ff.stdin.once("drain", ok));
  }
  ff.stdin.end();
  await new Promise((ok, erro) => ff.on("close", (c) => (c === 0 ? ok() : erro(new Error(`x264 ${seg}: ${c}`)))));
  return n;
}

function cortarProduto(fmt, molduraArq, arq) {
  // O Playwright grava a janela de 1280x720 no canto de um quadro 1920x1080 e pinta o resto de cinza: recorta a janela.
  const partes = CORTES.map(([a, b, v], j) => `[0:v]trim=${a}:${b},setpts=(PTS-STARTPTS)/${v},fps=${FPS},crop=${JANELA}:0:0[p${j}]`).join(";");
  const junta = `${CORTES.map((_, j) => `[p${j}]`).join("")}concat=n=${CORTES.length}:v=1:a=0[prod]`;
  const f = fmt === "16x9"
    ? `${partes};${junta};[prod]scale=1920:1080:flags=lanczos,format=rgb24[v]`
    : `${partes};${junta};[prod]scale=1080:-2:flags=lanczos[pq];[1:v][pq]overlay=0:(H-h)/2:shortest=1,format=rgb24[v]`;
  sh(FFMPEG, ["-v", "error", "-y", "-i", PRODUTO, ...(molduraArq ? ["-i", molduraArq] : []), "-filter_complex", f, "-map", "[v]",
    "-c:v", "libx264rgb", "-preset", "ultrafast", "-crf", "0", arq]);
}
const durProduto = () => CORTES.reduce((s, [a, b, v]) => s + (b - a) / v, 0);

async function principal() {
  mkdirSync(SAIDA, { recursive: true });
  const srv = await servidor(), porta = srv.address().port;
  const pw = playwright();
  const nav = await pw.chromium.launch({ ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  try {
    if (args.includes("quadros")) {
      const i = args.indexOf("quadros"), seg = args[i + 1], ks = args[i + 2].split(",").map(Number);
      for (const [nome, dim] of Object.entries(FORMATOS)) {
        const p = await palco(nav, porta, dim);
        for (const k of ks) {
          const b = Buffer.from(await p.evaluate(([s, kk]) => window.quadro(s, kk), [seg, k]), "base64");
          const arq = join(SAIDA, `${seg}-${nome}-${String(k).padStart(4, "0")}.png`);
          const r = spawnSync(FFMPEG, ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${dim[0]}x${dim[1]}`, "-i", "-", "-vf", `scale=iw*${ESCALA / 2}:ih*${ESCALA / 2}:flags=neighbor`, arq], { input: b });
          if (r.status !== 0) throw new Error(String(r.stderr));
          console.log(arq);
        }
        await p.close();
      }
      return;
    }
    if (!PRODUTO || !existsSync(PRODUTO)) throw new Error("--produto <gravação de bin/gravar_video.cjs> é obrigatório");
    if (duracao(PRODUTO) < CORTES.at(-1)[1]) throw new Error("a gravação é mais curta que os cortes: grave de novo ou ajuste CORTES");
    const dados = JSON.parse(readFileSync(join(AQUI, "numeros.json"), "utf8"));
    const P = durProduto();
    for (const [nome, dim] of Object.entries(FORMATOS)) {
      const t0 = Date.now(), tmp = join(SAIDA, `tmp-${nome}`); mkdirSync(tmp, { recursive: true });
      const p = await palco(nav, porta, dim);
      await segmento(p, dim, "abertura", DURACAO.abertura, join(tmp, "abertura.mkv"));
      await segmento(p, dim, "encerramento", DURACAO.encerramento, join(tmp, "encerramento.mkv"));
      let mold = null;
      if (nome === "9x16") { mold = join(tmp, "moldura.mkv"); await segmento(p, dim, "moldura", P + 0.2, mold); }
      await p.close();
      cortarProduto(nome, mold, join(tmp, "produto.mkv"));
      // abertura -> produto -> encerramento, com a transição pixelizada de uma batida entre cada um
      const A = DURACAO.abertura, o1 = A - XFADE, o2 = o1 + P - XFADE, total = o2 + DURACAO.encerramento;
      const ev = eventos(montar(dados, ...dim)).filter((e) => e.t < A);
      ev.push({ t: o1, tipo: "transicao" }, { t: o2, tipo: "transicao" }, { t: o2 + BATIDA * 0.5, tipo: "titulo" });
      writeFileSync(join(tmp, "som.wav"), sintetiza({ dur: total, eventos: ev, cama: [{ de: B4(), ate: o2 + 0.3, vol: 1 }], fimAcorde: o2 + BATIDA * 3.5 }));
      const final = join(SAIDA, `alfa-aberta-pixel-${nome}.mp4`);
      sh(FFMPEG, ["-v", "error", "-y", "-i", join(tmp, "abertura.mkv"), "-i", join(tmp, "produto.mkv"), "-i", join(tmp, "encerramento.mkv"), "-i", join(tmp, "som.wav"),
        "-filter_complex", `[0:v][1:v]xfade=transition=pixelize:duration=${XFADE}:offset=${o1}[a];[a][2:v]xfade=transition=pixelize:duration=${XFADE}:offset=${o2},format=yuv420p[v];[3:a]loudnorm=I=-16:TP=-1.5:LRA=11[s]`,
        "-map", "[v]", "-map", "[s]", "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-pix_fmt", "yuv420p",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-movflags", "+faststart", "-t", String(total), final]);
      const mb = statSync(final).size / 1e6;
      console.log(`${final}: ${total.toFixed(1)} s, ${mb.toFixed(1)} MB (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
      if (mb > 40) throw new Error(`${final} passou de 40 MB`);
    }
  } finally { await nav.close(); srv.close(); }
}
const B4 = () => BATIDA * 4; // a cama entra quando a primeira estratégia se divide
principal().catch((e) => { console.error(e); process.exit(1); });
