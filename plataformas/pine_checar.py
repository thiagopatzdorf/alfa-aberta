#!/usr/bin/env python3
"""Checa a sintaxe do Pine exportado: gera estratégias sorteadas (sementes fixas) pelo motor, faz o parse de cada
uma com o pynescript e roda a contraprova (o parser precisa RECUSAR scripts quebrados, senão a checagem não prova
nada). Não substitui rodar no TradingView. Uso: python3 plataformas/pine_checar.py  (precisa de node e pynescript)."""
import json
import pathlib
import subprocess
import sys

from pynescript.ast import parse

APP = pathlib.Path(__file__).resolve().parent.parent
GERAR = """
const { exportar } = await import("./public/motor/exportar.js");
const { sortearEstrategia, PADRAO } = await import("./public/motor/gerador.js");
const { criarAcaso } = await import("./public/motor/acaso.js");
const { lerCsv } = await import("./public/motor/dados.js");
const fs = await import("node:fs");
const s = lerCsv(fs.readFileSync("public/dados/BTCUSDT-1d.csv", "utf8"));
const saida = [];
for (const sem of [1, 2, 3, 7, 11, 42, 99, 2026]) { const A = criarAcaso(sem);
  for (let i = 0; i < 5; i++) saida.push(exportar(sortearEstrategia(A, s, { ...PADRAO, direcao: "livre", max_condicoes: 3 }), "pine").codigo); }
console.log(JSON.stringify(saida));
"""


def main() -> int:
    scripts = json.loads(subprocess.run(["node", "--input-type=module", "-e", GERAR], cwd=APP, check=True,
                                        capture_output=True, text=True).stdout)
    falhas = 0
    for codigo in scripts:
        try:
            parse(codigo)
        except Exception as e:  # noqa: BLE001 -- conta e mostra a 1ª linha do erro do parser
            falhas += 1
            print("falhou:", str(e).splitlines()[0][:160])
    base = scripts[0]
    quebrados = [base.replace("strategy(", "strategy((", 1), base + "\nif close >\n", base + "\nx := := 1\n"]
    aceitos = 0
    for q in quebrados:
        try:
            parse(q)
            aceitos += 1
        except Exception:  # noqa: BLE001
            pass
    print(f"parse: {len(scripts) - falhas}/{len(scripts)} ok; contraprova: {len(quebrados) - aceitos}/{len(quebrados)} recusados")
    return 0 if falhas == 0 and aceitos == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
