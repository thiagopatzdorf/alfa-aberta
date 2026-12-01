# Alfa Aberta

<!-- resumo: Gerador de estratégias de trading por evolução genética, grátis e AGPL-3.0: sorteia, muta e cruza regras, avalia por backtest determinístico, guarda os dados finais para teste cego e passa cada estratégia por um atestado de robustez (walk-forward, Monte Carlo, parâmetros vizinhos, teste contra o acaso, outros mercados). Roda no navegador (Web Workers, sem limite) ou no servidor (pool de threads), com API REST e MCP para agentes de IA, e exporta para Python, Pine, MQL5 e NTSL. -->
<!-- ficha:inicio -->
| | |
|---|---|
| **Stack** | Node 22 sem dependência de npm. O motor (`public/motor/*.js`) é um código só que roda no navegador (Web Workers) e no servidor (`worker_threads`) |
| **Rodar local** | `node src/servidor.mjs 8787` e abrir `http://localhost:8787` (abertura) ou `/app.html` (laboratório) |
| **Testar** | `node --test test/*.test.mjs` |
| **Dados** | `python3 bin/baixar_dados.py` (Binance Vision e B3 COTAHIST, públicos e grátis) |
| **Deploy** | sistema do k3s `fabrica` pelo `sistema_novo.py` (host `alfa.genesisinnovation.io`) |
| **Estado** | v0.1 no ar em https://alfa.genesisinnovation.io (20/11/2026), espelho público AGPL-3.0 em https://github.com/thiagopatzdorf/alfa-aberta; v0.2 (Monte Carlo na GPU por WebGPU, mesma conta da CPU) no código, ainda não publicada; login Google desligado (`LOGIN_GOOGLE`) até o retorno ser cadastrado no cliente OAuth |
<!-- ficha:fim -->

Pedido do dono (20/11/2026): ter um produto equivalente aos geradores de estratégia pagos (que custam de
US$ 1.500 a US$ 2.900), só que grátis, aberto e com API e MCP.

## Escrito do zero (sala limpa)

Nenhuma linha deste diretório vem de código de terceiros, descompilado ou não. O motor foi escrito a partir
de conhecimento público de domínio (backtest, programação genética, walk-forward, Monte Carlo), que não é
protegido por direito autoral (Lei 9.610/98, art. 8º, I). Não usamos nome, marca nem material de nenhum produto
comercial. O trabalho de engenharia reversa que existe em `apps/sqx-clone` **não é fonte deste app** e não
deve ser lido por quem mexe aqui.

## Como funciona

    gerador (sorteia/muta/cruza regras)  ->  avaliador (backtest exato)  ->  banco  ->  atestado de robustez

1. **Estratégia é dado** (`estrategia.js`): condições de entrada (E lógico) sobre indicadores que têm a mesma escala.
   As saídas são stop e alvo em ATR, saída por tempo ou inversão. A venda é o espelho da compra.
2. **Backtest determinístico** (`backtest.js`): as 8 regras estão no cabeçalho do arquivo. Sinal no fechamento,
   execução na abertura seguinte com slippage contra. Se stop e alvo cabem na mesma barra, conta o stop. O gap executa
   na abertura. O resultado sai em % com custo por lado.
3. **Evolução em ilhas** (`gerador.js`): população por ilha, torneio, elitismo, mutação, cruzamento e sangue novo.
   Cada ilha tem semente própria. O resultado depende de semente e número de ilhas, **não de quantos núcleos a
   máquina tem**: navegador e servidor dão o mesmo banco (há teste disso).
4. **Fora da amostra é cego**: só os `fracao_is` iniciais guiam a evolução. O teste
   `dados_fora_da_amostra_nunca_influenciam_a_evolucao` embaralha o preço depois do corte e exige o mesmo banco.
   Ele pegou dois vazamentos reais na primeira versão (faixa de constante e remoção de clones olhavam a série
   inteira).
5. **Atestado** (`robustez.js`): sete testes, cada um com a regra de aprovação escrita no próprio resultado, e
   nota de A a E. Os testes são fora da amostra, walk-forward reotimizado, Monte Carlo das operações, Monte Carlo de
   custos piores e sinais perdidos, parâmetros vizinhos (±20%), contra o acaso (p-valor de entradas sorteadas) e
   outros mercados.
6. **Exportadores** (`exportar.js`): Python (reproduz o motor; o teste de paridade compara operação a operação),
   Pine v6, MQL5 e NTSL (Profit). Os três últimos são gerados de forma determinística, mas ainda não foram
   compilados nas plataformas: cada arquivo diz isso.

## As duas páginas

| endereço | o que é |
|---|---|
| `/` (`index.html`, `abertura.css`, `abertura.js`, `vida.js`) | a abertura: a arte do topo é o motor rodando de verdade num Web Worker (`vida.js`) sobre `BTCUSDT-4h`, semente 42, 4 ilhas de 60 por 10 gerações. Cada pixel é uma estratégia avaliada; ele percorre a própria curva de capital e vive ou morre fora da amostra pela regra do teste "Fora da amostra" do atestado. Os números das seções (quantas morreram, a nota, o código exportado) saem da mesma rodada. Com `prefers-reduced-motion` (ou `?estatico`) a rodada é desenhada parada |
| `/app.html` (`app.js`, `estilo.css` + `marca.css` + `laboratorio.css`) | o laboratório: a ferramenta completa. `/#/conferir/...`, `/#/estrategia/...`, `/#/banco` e `/#/agentes` antigos seguem para cá (`encaminhar.js`). `#/experimento?serie=&populacao=&geracoes=&ilhas=&semente=` preenche o formulário |

Login (`ui/conta.js`): lê `login_provedores` de `/api/eu` e só mostra o botão do provedor configurado (Google com o "G" oficial
e as variantes clara e escura do guia; GitHub com o Invertocat). Logado, o painel mostra o e-mail e copia a chave de API.
A imagem `og.png` foi gerada da própria abertura parada (1200x630).

## Navegador ou servidor (água)

O mesmo motor roda nos dois lugares. A diferença entre um e outro é um número (`src/limites.js`), não outra regra.

| | navegador | servidor |
|---|---|---|
| quem paga a CPU | a pessoa | a Genesis |
| limite | nenhum | anônimo 12 mil backtests por tarefa; com login 200 mil, 3 tarefas simultâneas |
| API e MCP | não | sim (`/api/*`, `/mcp`) |
| velocidade medida (20/11, 1 núcleo) | ~380 backtests/s numa série de 17 mil barras de 4 h; ~1.900/s numa diária de 3 mil | igual por núcleo; o pod tem 2 |

**Onde entra a GPU (v0.2):** a evolução avalia árvores de regras diferentes entre si, e a GPU rende quando a mesma
conta roda em milhares de variações em passo único. Para o gerador, núcleos de CPU em paralelo (Web Workers) seguem
sendo o caminho certo (um notebook de 8 núcleos faz ~3 mil backtests/s). O que foi para a GPU é o Monte Carlo das
operações, na seção abaixo.

## Núcleo em Rust/WASM: o mesmo backtest, mais rápido, com o mesmo número

O laço do backtest (sinais, operações e métricas) roda num núcleo em Rust compilado para WebAssembly, o mesmo
binário de 23 KB no navegador e no servidor. O motor em JS continua sendo o contrato (os exportadores e o Python
seguem ele) e a reserva: sem WebAssembly, com o arquivo fora ou com uma entrada fora do contrato, `backtest` roda
`backtestJS` e o resultado é o mesmo, **bit a bit**.

| peça | arquivo | o que garante |
|---|---|---|
| fonte | `nucleo/src/lib.rs` (sem dependência) | a conta na ordem do JS, o arredondamento do `Math.round` (meio para cima, zero com sinal) e nenhuma soma reordenada |
| binário | `public/motor/nucleo.wasm`, montado por `bin/montar_nucleo.sh` | o carimbo `nucleo/carimbo.json` (sha256 da fonte e do binário); o CI não tem Rust e reprova fonte mudada sem montar |
| ponte | `public/motor/nucleo.js` | copia a série e os indicadores para o WASM (teto de 16 MB por série), recusa o que foge do contrato e devolve o mesmo objeto do JS |
| paridade | `test/nucleo.test.mjs` | 4.200 backtests de estratégias sorteadas em 3 séries, janelas e custos, com `deepStrictEqual` (curva inteira, `-0` diferente de `0`); empates do arredondamento; sinais prontos com o acaso na mesma ordem; evolução e atestado inteiros iguais com o núcleo ligado e desligado |
| navegador | `bin/nucleo_navegador.cjs` | Chromium roda uma ilha no trabalhador da página com o núcleo e com o `.wasm` bloqueado, e exige o banco igual ao do Node |

Os indicadores (médias, Bollinger, RSI...) **não** foram para o Rust: ficam no JS, numa fonte só, e chegam ao núcleo
como cópia do vetor. A CSP do servidor ganhou `'wasm-unsafe-eval'` (só compilar WebAssembly servido daqui; `eval` e
script de fora seguem barrados); sem ela o navegador recusa o núcleo e a página segue no JS.

**Velocidade medida (27/11, `node bin/medir_nucleo.mjs`, 1 núcleo de um Xeon de 2,1 GHz, mediana de 3).** "Antes" é
o motor só em JS do começo do dia; "hoje" tem o núcleo e os três atalhos exatos do JS descritos abaixo.

| | antes | só o núcleo | hoje | ganho total |
|---|---|---|---|---|
| um backtest, 17 mil barras de 4 h | 1.311 µs | 345 µs | 345 µs | 3,8x |
| evolução padrão (3.720 backtests), 17 mil barras | 6,4 s | 3,4 s | 1,5 s | 4,2x |
| evolução padrão, diária de 3 mil barras | 1,1 s | 0,58 s | 0,33 s | 3,4x |
| atestado, 17 mil barras | 657 ms | 230 ms | 250 ms | 2,6x |
| a mesma evolução no trabalhador da página (Chromium local) | 6,2 s | 3,2 s | 1,8 s | 3,5x |

Em produção (27/11, Chromium daqui contra `alfa.genesisinnovation.io`, só com o núcleo): 2,8 s com o núcleo e 5,9 s
com o `.wasm` bloqueado, o mesmo banco nos dois.

**Os três atalhos do JS (27/11), todos com o mesmo resultado bit a bit** (`test/indicadores.test.mjs` compara cada um
com a conta direta que ele substituiu). Com o núcleo no lugar, o perfil da evolução era indicador e gerador:
- **Bollinger**: média e desvio dependem só do período, e o gerador sorteia a largura com duas casas, então quase
  toda banda refazia o desvio inteiro (27% do tempo). Agora os dois ficam guardados por período (`bollingerDaSerie`).
- **Percentis do gerador**: copiar, filtrar e ordenar a série a cada constante sorteada (17%). Agora guardados por
  indicador e corte, com a ordenação nativa de `Float64Array` (`faixaDe`; no zero vale o caminho antigo).
- **Máxima e mínima das N barras anteriores**: fila monotônica, uma passada em vez de varrer N barras por barra (10%).

Depois deles o núcleo é ~37% do tempo da evolução; o resto é espalhado (cópia de vetores para o WASM, CCI,
estocástico, coletor de lixo), sem nenhum item acima de 7%.

**Regras que nasceram de erro (27/11):**
- Vista de `Float64Array` sobre a memória do WASM morre quando a memória cresce, e escrever nela não dá erro: a
  venda sumia do backtest. Os argumentos são juntados numa lista comum e gravados de uma vez, depois de toda cópia.
- Pedir memória ao WASM vetor a vetor fazia a memória crescer centenas de vezes por evolução, e cada crescimento
  custava uma coleta completa do V8 (481 numa evolução; o núcleo ficava **mais lento** que o JS na série diária). A
  ponte pede blocos de 32 vetores.
- No navegador o WASM carrega em segundo plano; a evolução é um laço só e começava antes dele, inteira em JS. O
  trabalhador espera `pronto` antes de atender.
- Três passadas separadas sobre a curva de capital eram dois terços do tempo do núcleo: as somas do `metricas.js`
  são acumuladas no próprio laço, cada uma na ordem do JS.

**Mexeu na regra do backtest?** Mude `backtest.js`/`estrategia.js`/`metricas.js` e a mesma linha em
`nucleo/src/lib.rs`, rode `bin/montar_nucleo.sh` (precisa de `rustup target add wasm32-unknown-unknown`) e commite o
`.wasm` e o carimbo. O teste de paridade reprova se os dois divergirem.

## Monte Carlo na GPU (WebGPU), com o mesmo número da CPU

O atestado promete "não confie, confira": a mesma semente dá o mesmo número em qualquer máquina. Por isso a GPU só
entrou com **paridade bit a bit** com a CPU, e não "quase igual".

| peça | arquivo | o que garante a paridade |
|---|---|---|
| contas inteiras | `public/motor/montecarlo.js` | cada retorno vira inteiro em milionésimos de ponto percentual (`ESCALA` 1e6, cabe em i32 até 2.147% por operação). Soma e drawdown são inteiros: na CPU em `Number` (exato até 2^53; teto de 2^21 operações), na GPU em 64 bits emulados com dois u32. O WGSL só tem f32 e a CPU soma em f64: somar em float daria percentis diferentes na última casa |
| um fluxo de acaso por simulação | `sementeSimulacao(base, s)` = fmix32(base + s·0x9e3779b9) | cada thread da GPU é uma simulação e não pode esperar a anterior; as duas pontas usam o mesmo mulberry32 semeado por simulação |
| sorteio sem float | limiar inteiro `u < ceil(0,1·2^32)` e índice `mulhi(u, n)` | iguais, provadamente, a `chance(0,1)` e `floor(real()·n)` da CPU |
| kernel | `public/motor/gpu.js` (`WGSL` + `emularKernel`, a tradução linha a linha em JS) | `test/gpu.test.mjs` compara o kernel emulado com a CPU em várias sementes, tamanhos e valores no limite do i32, e o atestado inteiro com as simulações "da GPU" com o da CPU (`deepEqual`) |
| a GPU de verdade | `bin/gpu_paridade.cjs` | Chromium com WebGPU roda, no mesmo trabalhador da página, o atestado na GPU e na CPU e o Monte Carlo profundo de 100 mil nos dois, e exige o JSON igual |

**Mudança de número, uma vez só:** a v0.2 trocou o fluxo único de acaso por um fluxo por simulação e a soma em float
por ponto fixo. Os números do teste "Monte Carlo das operações" de um mesmo link de atestado mudam em relação à v0.1
(os outros seis testes não mudam). De agora em diante são iguais na CPU, na GPU e no servidor.

**O que roda onde.** O atestado usa sempre 1.000 sequências (`N_ATESTADO`), na GPU se o navegador tiver WebGPU e na
CPU se não tiver, com o mesmo resultado. O selo do teste mostra "GPU" ou "CPU" e as simulações por segundo. Abaixo do
atestado, o **Monte Carlo profundo** estende a mesma série até 10 mil, 50 mil ou 100 mil sequências, com barra de
progresso (as 1.000 primeiras são as do atestado). O servidor (Node) continua na CPU. Sem `navigator.gpu`, sem
adaptador, com o dispositivo perdido ou com algum retorno que não cabe em i32, o trabalhador usa a CPU sem avisar
erro, porque o número é o mesmo.

**Velocidade medida (21/11, BTCUSDT-4h, 367 operações, `node bin/gpu_paridade.cjs`)**, num container sem placa de
vídeo, com o WebGPU do Chromium sobre o SwiftShader (que emula a GPU na CPU):

| | CPU (1 núcleo, JS) | GPU (SwiftShader) |
|---|---|---|
| atestado, 1.000 sequências | ~96 mil/s (10 ms) | ~19 mil/s (53 ms, quase tudo é abrir o dispositivo e compilar o kernel) |
| profundo, 100 mil sequências | ~163 mil/s (0,6 s) | ~313 mil/s (0,3 s) |

Numa placa de vídeo de verdade o ganho tende a ser muito maior, mas **ainda não foi medido**: rode
`ALFA_GPU_FLAGS="--enable-unsafe-webgpu" node bin/gpu_paridade.cjs` numa máquina com GPU e ponha o número aqui.

**Parâmetros vizinhos na GPU: não.** Esse teste roda o backtest inteiro (indicadores EMA, RSI, ATR, Bollinger, com
divisão e raiz) 150 vezes. Na GPU isso seria f32, e um único cruzamento de média que vira para o outro lado muda uma
operação inteira: não há como garantir o mesmo atestado sem emular f64 no shader, que custaria mais que a CPU.
Fica na CPU, assim como o reteste de custos e o teste contra o acaso, que também chamam o backtest.

## Publicar e ligar o login

- App novo na master: o CD publica `fabrica/alfa-aberta` e troca o digest sozinho.
- Segredo: pacote `alfa-aberta` no Secret Manager (`pacote_segredo.py`, chaves `GOOGLE_CLIENT_ID`/`_SECRET` da Genesis e
  `SESSAO_SEGREDO` do cofre `alfa-aberta`), lido por ExternalSecret.
- Ligar o login: `google-oauth-uri.py https://alfa.genesisinnovation.io/entrar/google/retorno --gravar` na factory-01 e
  tirar `LOGIN_GOOGLE` do `sistema.json` (e do `app.yaml` na `k8s/integracao`). Em 20/11 o Chrome remoto não respondeu ao
  CDP nas duas tentativas.
- Espelho público: copiar esta pasta e `publicar-repo.py <pasta> alfa-aberta --confirmar` (o README do espelho não cita
  caminhos internos).
- Vídeo: `ALFA_URL=https://alfa.genesisinnovation.io node bin/gravar_video.cjs <pasta>`.

## API e MCP

    GET  /api/series                    séries prontas
    POST /api/evoluir   {serie, pedido} -> {tarefa}
    POST /api/atestar   {serie, estrategia, pedido, outras} -> {tarefa}
    GET  /api/tarefas/<id>              estado, progresso, resultado
    POST /api/backtest  {serie, estrategia, pedido}
    POST /api/exportar  {estrategia, formato: python|pine|mql5|ntsl}
    POST /mcp                           JSON-RPC: alfa_series, alfa_evoluir, alfa_atestar, alfa_backtest, alfa_tarefa, alfa_exportar

`serie` é o nome de uma série pronta ou `{csv, nome}` com o CSV da pessoa. A chave de API (`Authorization: Bearer
aa_...`) aparece em `/api/eu` para quem entrou com Google. Ela é derivada do e-mail com HMAC, e trocar
`SESSAO_SEGREDO` revoga todas. No MCP, `alfa_evoluir` e `alfa_atestar` esperam até `esperar_segundos` (padrão 50) e
depois devolvem só o id.

## Dados

| série | fonte | observação |
|---|---|---|
| BTC, ETH, SOL (4 h), BTC (1 d) | data.binance.vision (arquivos públicos) | custo sugerido 0,1% por lado |
| PETR4, VALE3, ITUB4, BBAS3, WEGE3, BOVA11 (1 d) | B3, série histórica COTAHIST | preço sem proventos, com desdobramento detectado e ajustado (registrado em `indice.json`) |

Não há intraday grátis da B3 (mini-índice e mini-dólar): a pessoa envia o próprio CSV. A B3 devolve 403
intermitente para downloads seguidos, por isso `baixar_dados.py` espera e tenta de novo.

## O que não é

Não é recomendação de investimento, nem sinal de compra e venda, e não promete lucro. O atestado reduz o risco de
estratégia decorada, mas não o elimina. O app não executa ordens em corretora.

## Segurança

Raiz só leitura, processo sem root e sem disco. O corpo do pedido tem teto de 12 MB. Caminho de arquivo é normalizado
dentro de `public/`. O nome de série precisa estar na lista ou ser CSV enviado. A CSP não deixa script de fora. Login
só por Google com e-mail verificado (PKCE). A sessão é um cookie HttpOnly assinado.

## Licença e preços

**AGPL-3.0-only ou licença comercial**, desde 01/12/2026 ([LICENCA.md](LICENCA.md)). As versões publicadas até essa data
continuam MIT. Pela AGPL: use, mude e venda, mas quem oferece o Alfa Aberta como serviço pela rede entrega o código-fonte
com as mudanças. Produto fechado, SaaS sem abrir o código ou revenda: licença comercial. Referência: R$ 150/mês
(R$ 290 com a sua marca), suporte R$ 100/mês, suporte com SLA R$ 150/mês, implantação de R$ 1.000 a R$ 5.000.
Contratar: comercial@genesisinnovation.io.
