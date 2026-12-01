# Vídeo de lançamento em pixel art

Abertura em pixel art → o produto de verdade (gravado no site no ar) → encerramento em pixel art, em 16:9
(1920x1080) e 9:16 (1080x1920). Pincel e regras da série do James (`apps/genesis-site/fonte/passarinhos/pixel.mjs`,
`.claude/skills/serie-passarinhos/PIXEL.md`): grade lógica 320x180 ou 180x320, todo retângulo em pixel inteiro,
ampliação x6 por vizinho mais próximo no ffmpeg. Som sintetizado (sem amostra, sem IA). O MP4 não entra no Git.

**Nenhum número é digitado.** Cada pixel vivo é uma estratégia real da rodada padrão do motor (BTCUSDT-4h, semente 42,
120 x 30 gerações, custos sugeridos da série): a cor é a aptidão dela e ela morre se morreu de verdade. A nota no selo é
a do atestado real da melhor (com BTC 1d, ETH 4h e SOL 4h como outros mercados, como o site faz).

## Refazer

    cd apps/sistemas/alfa-aberta
    node video/numeros.mjs                                   # roda o motor e escreve video/numeros.json (~15 s)
    ALFA_URL=https://alfa.genesisinnovation.io node bin/gravar_video.cjs <pasta>/produto   # o produto real (~100 s)
    node video/render.mjs --produto <pasta>/produto/alfa-aberta-16x9.mp4 --saida <pasta>
    node video/render.mjs --saida <pasta> quadros abertura 60,300,700                     # só olhar quadros

Precisa de playwright (`NODE_PATH` ou `PLAYWRIGHT=<pasta do pacote>`), Chromium (`CHROMIUM=<executável>` se não for o
do playwright) e ffmpeg. Saem `alfa-aberta-pixel-16x9.mp4` e `alfa-aberta-pixel-9x16.mp4` (H.264, yuv420p, faststart).

| arquivo | papel |
|---|---|
| `numeros.mjs` | roda `evoluir` + `atestar` e grava os números e uma linha por estratégia |
| `motor.mjs` | a cena: cada quadro é função pura de (segmento, k), sem relógio e sem `Math.random` |
| `palco.html` | desenha um quadro lógico no Chromium e devolve os pixels |
| `som.mjs` | bordão em lá menor a 100 bpm e os efeitos nos instantes da cena |
| `render.mjs` | quadros por pipe ao x264, cortes da gravação (`CORTES`), transições pixelizadas de uma batida, som |

Se o site mudar e a gravação ficar com outro tempo, ajuste `CORTES` em `render.mjs` olhando uma folha de quadros da
gravação. Não é recomendação de investimento: o encerramento diz isso em todo formato.
