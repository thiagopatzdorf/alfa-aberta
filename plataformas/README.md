# O que está provado em cada plataforma (21/11/2026)

| formato | prova | o que falta |
|---|---|---|
| Python | paridade operação a operação com o motor (`test/exportar.test.mjs`) | nada |
| Pine v6 (TradingView) | 40 estratégias sorteadas passam no parser `pynescript` 0.3.0; contraprova: o parser recusa 3 scripts quebrados. As funções usadas foram conferidas na referência oficial v6, lida num navegador de verdade: `strategy.close_all(comment, alert_message, immediately, ...)`, `strategy.opentrades.entry_bar_index`, `strategy.exit(... loss, profit)` em ticks, `na(x)` (só número: a v6 recusa bool, e o código não passa bool), `math.round(number, precision)` (devolve float, empate para cima: igual ao `Math.round` do motor), `math.sign`, `input.*` | rodar no TradingView (não existe compilador público) |
| NTSL (Profit) | todas as funções e ordens conferidas no Manual NTSL oficial da Nelogica, versão 4.7 (PDF em `downloadserver-cdn.nelogica.com.br/content/profit/manual_ntsl/ManualNTSL_EN.pdf`). Duas correções saíram daí: `Round` devolve Integer e estourava com preço × 1.000.000 do mini-índice (agora é `Floor(x + 0.5)`, que devolve Float e é o mesmo arredondamento do motor), e o valor absoluto é `ABS`. O teste `ntsl_nao_usa_round_que_devolve_inteiro_nem_funcao_fora_do_manual_oficial` barra função fora do manual | compilar e rodar num Profit (`teste-profit.md`); confirmar se `CurrentBar` começa em 0 ou 1 |
| MQL5 (MetaTrader 5) | código gerado de forma determinística | compilar com o MetaEditor. O caminho é instalar o MetaTrader 5 no Wine e rodar `metaeditor64.exe /compile`. Rodar o instalador baixado (`mt5setup.exe`) nesta sessão foi barrado pela regra de permissões: precisa de autorização do dono ou de uma máquina Windows |

## Refazer a checagem do Pine

    pip install pynescript==0.3.0
    python3 plataformas/pine_checar.py      # gera 40 estratégias, faz o parse e a contraprova
