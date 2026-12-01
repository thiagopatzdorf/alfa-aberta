# Teste no Profit (5 passos, sem comando)

O arquivo `teste-profit-petr4.ntsl` é a estratégia exportada pelo Alfa Aberta. Ela compra quando a MME(9) cruza a
MME(21) para cima e vende no cruzamento contrário (venda espelhada). A saída é por stop de 2×ATR(14) ou alvo de
4×ATR(14), e não há custo nem slippage.

1. No Profit, abra **Estratégias → Editor de Estratégias → Nova estratégia (Execução)**.
2. Cole o conteúdo de `teste-profit-petr4.ntsl` e clique em **Compilar**. Se der erro, mande o print da linha.
3. Abra um gráfico **diário da PETR4** **sem ajuste de proventos** (o nosso dado é a série histórica da B3 sem
   proventos).
4. Aplique a estratégia e abra o **Backtest** com período de 01/01/2024 até hoje, quantidade 1, sem corretagem e
   sem slippage.
5. Compare com a tabela abaixo. Datas e preços de entrada devem bater; saída por stop ou alvo pode variar alguns
   centavos.

## O que o motor do site dá (PETR4 diário, desde 01/01/2024, sem custo)

20 operações. As 6 primeiras:

| lado | entrada | preço | saída | preço | motivo |
|---|---|---|---|---|---|
| venda | 05/03/2024 | 40,10 | 08/03/2024 | 35,90 | alvo |
| compra | 09/04/2024 | 38,90 | 17/05/2024 | 36,66 | stop |
| compra | 02/07/2024 | 38,83 | 04/07/2024 | 37,16 | stop |
| venda | 29/07/2024 | 37,51 | 05/08/2024 | 34,80 | alvo |
| compra | 16/08/2024 | 38,17 | 18/09/2024 | 36,47 | stop |
| compra | 07/10/2024 | 38,04 | 18/10/2024 | 36,46 | stop |

## Diferenças conhecidas (estão nos avisos do arquivo)

- **Entrada:** no Profit, stop e alvo só valem a partir da barra seguinte à entrada. No site, valem já na barra da
  entrada.
- **Referência do stop:** no Profit, stop e alvo partem do preço executado. No site, partem da abertura.
- **Barra inicial:** se o `CurrentBar` do Profit começar em 1 e não em 0, as médias começam uma barra depois. Isso
  só afeta o começo da série, não 2024.
